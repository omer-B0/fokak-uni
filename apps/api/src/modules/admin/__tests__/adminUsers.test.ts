import type { FastifyInstance } from 'fastify';
import argon2 from 'argon2';
import { and, eq, inArray, isNull, like, ne } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';
import { adminSessions, adminUsers, expenseCategories, expenses } from '../../../db/schema/index.js';
import { resetRateLimits } from '../../../lib/rateLimit.js';
import { setAdminUserActiveAdmin } from '../service.js';

// ADMIN → USERS (owner, 2026-11-06): OWNER only; the password is hashed the way login verifies it; deactivating signs
// the admin out; an owner never deactivates themselves; the last active owner is never deactivated.

function extractCookie(setCookieHeader: string | string[] | undefined): string {
  const header = Array.isArray(setCookieHeader) ? setCookieHeader[0] : setCookieHeader;
  if (!header) throw new Error('No Set-Cookie header present');
  return header.split(';')[0] ?? '';
}

describe('admin users (OWNER only)', () => {
  let app: FastifyInstance;
  const suffix = Date.now();
  const tag = `admin-users-test-${suffix}`;
  const ownerEmail = `${tag}-owner@fokak.com`;
  const staffEmail = `${tag}-staff@fokak.com`;
  const password = 'correct-horse-battery-staple';
  let ownerId: string;
  let ownerCookie: string;
  let staffCookie: string;
  let categoryId: string;

  const login = async (email: string, pw = password) => {
    const res = await app.inject({ method: 'POST', url: '/admin/login', payload: { email, password: pw } });
    return { status: res.statusCode, cookie: res.statusCode === 200 ? extractCookie(res.headers['set-cookie']) : '' };
  };
  const as = (cookie: string, method: 'GET' | 'POST' | 'PATCH' | 'PUT', url: string, payload?: object) =>
    app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
  const mine = () => app.db.select().from(adminUsers).where(like(adminUsers.email, `${tag}%`));

  beforeAll(async () => {
    app = await buildApp(loadEnv());
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    const [owner] = await app.db
      .insert(adminUsers)
      .values({ name: 'Test Owner', email: ownerEmail, passwordHash, role: 'OWNER' })
      .returning();
    ownerId = owner!.id;
    await app.db.insert(adminUsers).values({ name: 'Test Staff', email: staffEmail, passwordHash, role: 'STAFF' });
    ownerCookie = (await login(ownerEmail)).cookie;
    staffCookie = (await login(staffEmail)).cookie;
    const [category] = await app.db.insert(expenseCategories).values({ name: `${tag} category` }).returning();
    categoryId = category!.id;
  });

  afterEach(() => {
    resetRateLimits();
  });

  afterAll(async () => {
    const ids = (await mine()).map((row) => row.id);
    if (ids.length > 0) await app.db.delete(expenses).where(inArray(expenses.recordedByAdminId, ids));
    await app.db.delete(expenseCategories).where(eq(expenseCategories.id, categoryId));
    await app.db.delete(adminUsers).where(like(adminUsers.email, `${tag}%`));
    await app.close();
  });

  it('refuses a STAFF session on all three routes, and writes nothing', async () => {
    const before = (await mine()).length;
    const [staffRow] = await app.db.select().from(adminUsers).where(eq(adminUsers.email, staffEmail));
    const list = await as(staffCookie, 'GET', '/admin/users');
    const create = await as(staffCookie, 'POST', '/admin/users', {
      name: 'Sneaky',
      email: `${tag}-sneaky@fokak.com`,
      password,
      role: 'OWNER',
    });
    const patch = await as(staffCookie, 'PATCH', `/admin/users/${ownerId}`, { isActive: false });
    for (const res of [list, create, patch]) {
      expect(res.statusCode).toBe(403);
      expect(res.json().error.code).toBe('FORBIDDEN');
    }
    expect(await mine()).toHaveLength(before);
    const [ownerRow] = await app.db.select().from(adminUsers).where(eq(adminUsers.id, ownerId));
    expect(ownerRow!.isActive).toBe(true);
    expect(staffRow!.isActive).toBe(true);
  });

  it('refuses a signed-out caller on all three routes', async () => {
    const results = await Promise.all([
      app.inject({ method: 'GET', url: '/admin/users' }),
      app.inject({
        method: 'POST',
        url: '/admin/users',
        payload: { name: 'Nobody', email: `${tag}-nobody@fokak.com`, password, role: 'OWNER' },
      }),
      app.inject({ method: 'PATCH', url: `/admin/users/${ownerId}`, payload: { isActive: false } }),
    ]);
    expect(results.map((r) => r.statusCode)).toEqual([401, 401, 401]);
  });

  it('lists admins without any password hash', async () => {
    const res = await as(ownerCookie, 'GET', '/admin/users');
    expect(res.statusCode).toBe(200);
    expect(res.body).not.toMatch(/argon2|passwordHash|password_hash/);
    const row = res.json().items.find((u: { email: string }) => u.email === staffEmail);
    expect(Object.keys(row).sort()).toEqual(['createdAt', 'email', 'id', 'isActive', 'name', 'role']);
    expect(row).toMatchObject({ name: 'Test Staff', role: 'STAFF', isActive: true });
  });

  it('a created STAFF admin can sign in and record an expense, and is refused on the settings routes', async () => {
    const email = `${tag}-New.Staff@FOKAK.com`;
    const created = await as(ownerCookie, 'POST', '/admin/users', { name: 'New Staff', email: `  ${email} `, password, role: 'STAFF' });
    expect(created.statusCode).toBe(201);
    // Stored the way login looks it up, so it signs in however it is typed.
    expect(created.json()).toMatchObject({ name: 'New Staff', email: email.toLowerCase(), role: 'STAFF', isActive: true });
    const [stored] = await app.db.select().from(adminUsers).where(eq(adminUsers.id, created.json().id));
    expect(stored!.passwordHash).toMatch(/^\$argon2id\$/);
    expect(stored!.passwordHash).not.toContain(password);

    const signedIn = await login(email);
    expect(signedIn.status).toBe(200);

    const expense = await as(signedIn.cookie, 'POST', '/admin/finance/expenses', {
      date: '2026-11-01',
      description: 'Bought by a created staff admin',
      categoryId,
      amountMinor: 39285,
      paymentMethod: 'CASH',
    });
    expect(expense.statusCode).toBe(201);
    expect(expense.json()).toMatchObject({ amountMinor: 39285, recordedByAdminId: created.json().id });

    const settings = [
      await as(signedIn.cookie, 'GET', '/admin/settings'),
      await as(signedIn.cookie, 'PUT', '/admin/settings', { values: { 'store.open': true } }),
      await as(signedIn.cookie, 'GET', '/admin/settings/store.open'),
      await as(signedIn.cookie, 'PUT', '/admin/settings/store.open', { value: true }),
      await app.inject({ method: 'DELETE', url: '/admin/settings/store.open', headers: { cookie: signedIn.cookie } }),
    ];
    for (const res of settings) {
      expect(res.statusCode).toBe(403);
      expect(res.json().error.code).toBe('FORBIDDEN');
    }
  });

  it('refuses a duplicate email, in any case, and creates nothing', async () => {
    const before = (await mine()).length;
    const res = await as(ownerCookie, 'POST', '/admin/users', {
      name: 'Twin',
      email: staffEmail.toUpperCase(),
      password,
      role: 'STAFF',
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('ADMIN_EMAIL_TAKEN');
    expect(res.json().error.message).toBe('An admin with this email already exists.');
    expect(await mine()).toHaveLength(before);
  });

  it('two creates with the same email at once: one is created, the others are 409, never a 500', async () => {
    const payload = { name: 'Twin', email: `${tag}-twin@fokak.com`, password, role: 'STAFF' };
    const results = await Promise.all([1, 2, 3].map(() => as(ownerCookie, 'POST', '/admin/users', payload)));
    expect(results.map((r) => r.statusCode).sort()).toEqual([201, 409, 409]);
  });

  it('refuses a password shorter than 12 characters, and an unknown role', async () => {
    const short = await as(ownerCookie, 'POST', '/admin/users', {
      name: 'Short',
      email: `${tag}-short@fokak.com`,
      password: 'elevenchars',
      role: 'STAFF',
    });
    expect(short.statusCode).toBe(400);
    expect(JSON.stringify(short.json())).toMatch(/at least 12 characters/);
    const badRole = await as(ownerCookie, 'POST', '/admin/users', {
      name: 'Boss',
      email: `${tag}-boss@fokak.com`,
      password,
      role: 'SUPERUSER',
    });
    expect(badRole.statusCode).toBe(400);
    expect((await mine()).some((u) => u.email.includes('-short@') || u.email.includes('-boss@'))).toBe(false);
  });

  it('PATCH changes only isActive: a role in the body is refused', async () => {
    const [staffRow] = await app.db.select().from(adminUsers).where(eq(adminUsers.email, staffEmail));
    const res = await as(ownerCookie, 'PATCH', `/admin/users/${staffRow!.id}`, { isActive: true, role: 'OWNER' });
    expect(res.statusCode).toBe(400);
    const [after] = await app.db.select().from(adminUsers).where(eq(adminUsers.id, staffRow!.id));
    expect(after!.role).toBe('STAFF');
  });

  it('an OWNER cannot deactivate themselves', async () => {
    const res = await as(ownerCookie, 'PATCH', `/admin/users/${ownerId}`, { isActive: false });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('CANNOT_DEACTIVATE_SELF');
    const [row] = await app.db.select().from(adminUsers).where(eq(adminUsers.id, ownerId));
    expect(row!.isActive).toBe(true);
    expect((await as(ownerCookie, 'GET', '/admin/users')).statusCode).toBe(200);
  });

  it('deactivating revokes every session of that admin, and they cannot sign in again until reactivated', async () => {
    const created = await as(ownerCookie, 'POST', '/admin/users', {
      name: 'Leaving',
      email: `${tag}-leaving@fokak.com`,
      password,
      role: 'STAFF',
    });
    const id = created.json().id as string;
    const first = await login(`${tag}-leaving@fokak.com`);
    const second = await login(`${tag}-leaving@fokak.com`);
    expect((await as(first.cookie, 'GET', '/admin/me')).statusCode).toBe(200);

    const res = await as(ownerCookie, 'PATCH', `/admin/users/${id}`, { isActive: false });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ id, isActive: false });

    const open = await app.db
      .select()
      .from(adminSessions)
      .where(and(eq(adminSessions.adminUserId, id), isNull(adminSessions.revokedAt)));
    expect(open).toHaveLength(0);
    const all = await app.db.select().from(adminSessions).where(eq(adminSessions.adminUserId, id));
    expect(all).toHaveLength(2);
    for (const cookie of [first.cookie, second.cookie]) {
      expect((await as(cookie, 'GET', '/admin/me')).statusCode).toBe(401);
    }
    expect((await login(`${tag}-leaving@fokak.com`)).status).toBe(401);

    // Reactivated: signs in afresh; the revoked sessions stay revoked.
    expect((await as(ownerCookie, 'PATCH', `/admin/users/${id}`, { isActive: true })).statusCode).toBe(200);
    expect((await as(first.cookie, 'GET', '/admin/me')).statusCode).toBe(401);
    expect((await login(`${tag}-leaving@fokak.com`)).status).toBe(200);
  });

  it('an OWNER can deactivate another OWNER while one active owner remains', async () => {
    const created = await as(ownerCookie, 'POST', '/admin/users', {
      name: 'Second Owner',
      email: `${tag}-owner2@fokak.com`,
      password,
      role: 'OWNER',
    });
    const res = await as(ownerCookie, 'PATCH', `/admin/users/${created.json().id}`, { isActive: false });
    expect(res.statusCode).toBe(200);
    expect(res.json().isActive).toBe(false);
  });

  it('the last active OWNER cannot be deactivated', async () => {
    // Over HTTP the acting owner is always an active owner, so the target is never the last one unless it is the actor
    // (refused above). The rule still stands on its own, against a stale session or a future caller: here every other
    // owner is made inactive inside a transaction that is rolled back, and a STAFF actor asks.
    const [staffRow] = await app.db.select().from(adminUsers).where(eq(adminUsers.email, staffEmail));
    const ROLLBACK = new Error('rollback');
    let refusal: unknown = null;
    let otherOwnersInside = -1;
    await app.db
      .transaction(async (tx) => {
        await tx
          .update(adminUsers)
          .set({ isActive: false })
          .where(and(eq(adminUsers.role, 'OWNER'), ne(adminUsers.id, ownerId)));
        otherOwnersInside = (
          await tx.select().from(adminUsers).where(and(eq(adminUsers.role, 'OWNER'), eq(adminUsers.isActive, true)))
        ).length;
        try {
          await setAdminUserActiveAdmin(tx as never, staffRow!.id, ownerId, false);
        } catch (error) {
          refusal = error;
        }
        throw ROLLBACK;
      })
      .catch((error: unknown) => {
        if (error !== ROLLBACK) throw error;
      });
    expect(otherOwnersInside).toBe(1);
    expect(refusal).toMatchObject({ statusCode: 409, code: 'LAST_ACTIVE_OWNER' });
    const [row] = await app.db.select().from(adminUsers).where(eq(adminUsers.id, ownerId));
    expect(row!.isActive).toBe(true);
  });
});
