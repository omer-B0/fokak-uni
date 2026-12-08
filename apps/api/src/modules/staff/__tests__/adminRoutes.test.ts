import type { FastifyInstance } from 'fastify';
import argon2 from 'argon2';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';
import { adminUsers, staffUsers } from '../../../db/schema/index.js';

function extractCookie(setCookieHeader: string | string[] | undefined): string {
  const header = Array.isArray(setCookieHeader) ? setCookieHeader[0] : setCookieHeader;
  if (!header) throw new Error('No Set-Cookie header present');
  return header.split(';')[0] ?? '';
}

describe('FOKAK OS Phase D — staff auth, structurally separate from admin auth', () => {
  let app: FastifyInstance;
  const suffix = Date.now();
  const adminEmail = `admin-staff-test-${suffix}@fokak.com`;
  const adminPassword = 'staff-test-correct-horse';
  let adminId: string;
  let adminCookie: string;
  let staffUserId: string;

  beforeAll(async () => {
    const env = loadEnv();
    app = await buildApp(env);

    const passwordHash = await argon2.hash(adminPassword, { type: argon2.argon2id });
    const [admin] = await app.db
      .insert(adminUsers)
      .values({ name: 'Staff Test Admin', email: adminEmail, passwordHash, role: 'STAFF' })
      .returning();
    if (!admin) throw new Error('Failed to insert fixture admin');
    adminId = admin.id;

    const loginResponse = await app.inject({
      method: 'POST',
      url: '/admin/login',
      payload: { email: adminEmail, password: adminPassword },
    });
    adminCookie = extractCookie(loginResponse.headers['set-cookie']);
  });

  afterAll(async () => {
    if (staffUserId) await app.db.delete(staffUsers).where(eq(staffUsers.id, staffUserId));
    await app.db.delete(adminUsers).where(eq(adminUsers.id, adminId));
    await app.close();
  });

  it('rejects admin-only staff management without an admin session', async () => {
    const response = await app.inject({ method: 'GET', url: '/admin/staff' });
    expect(response.statusCode).toBe(401);
  });

  it('an admin creates a staff account with a PIN', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/admin/staff',
      headers: { cookie: adminCookie },
      payload: { name: `Test Staff ${suffix}`, phone: '01098765450', pin: '4321' },
    });
    expect(created.statusCode).toBe(201);
    staffUserId = created.json().id;
    expect(created.json().isActive).toBe(true);
  });

  it('the public roster lists the new active staff member by name only', async () => {
    const roster = await app.inject({ method: 'GET', url: '/staff/roster' });
    expect(roster.statusCode).toBe(200);
    const entry = roster.json().items.find((item: { id: string }) => item.id === staffUserId);
    expect(entry).toBeDefined();
    expect(entry.name).toBe(`Test Staff ${suffix}`);
    expect(entry.phone).toBeUndefined(); // roster is name+id only, never phone
  });

  it('rejects a wrong PIN with a generic error', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/staff/login',
      payload: { staffUserId, pin: '0000' },
    });
    expect(response.statusCode).toBe(401);
  });

  it('logs in with the correct PIN, sets a session cookie, and GET /staff/me works', async () => {
    const login = await app.inject({
      method: 'POST',
      url: '/staff/login',
      payload: { staffUserId, pin: '4321' },
    });
    expect(login.statusCode).toBe(200);
    expect(login.json().role).toBe('BOOTH_STAFF');
    const staffCookie = extractCookie(login.headers['set-cookie']);
    expect(staffCookie).toMatch(/^fokak_staff_session=/);

    const me = await app.inject({ method: 'GET', url: '/staff/me', headers: { cookie: staffCookie } });
    expect(me.statusCode).toBe(200);
    expect(me.json().id).toBe(staffUserId);

    // Structural separation, the whole point of a separate staff_sessions
    // table (FOKAK OS architecture proposal §4): a staff cookie must never
    // grant access to a real admin route, and an admin cookie must never
    // satisfy requireStaff.
    const staffTriesAdminRoute = await app.inject({
      method: 'GET',
      url: '/admin/orders',
      headers: { cookie: staffCookie },
    });
    expect(staffTriesAdminRoute.statusCode).toBe(401);

    const adminTriesStaffRoute = await app.inject({
      method: 'GET',
      url: '/staff/me',
      headers: { cookie: adminCookie },
    });
    expect(adminTriesStaffRoute.statusCode).toBe(401);

    const logout = await app.inject({ method: 'POST', url: '/staff/logout', headers: { cookie: staffCookie } });
    expect(logout.statusCode).toBe(204);

    const meAfterLogout = await app.inject({ method: 'GET', url: '/staff/me', headers: { cookie: staffCookie } });
    expect(meAfterLogout.statusCode).toBe(401);
  });

  it('deactivating a staff account blocks future logins', async () => {
    const deactivated = await app.inject({
      method: 'PATCH',
      url: `/admin/staff/${staffUserId}`,
      headers: { cookie: adminCookie },
      payload: { isActive: false },
    });
    expect(deactivated.statusCode).toBe(200);
    expect(deactivated.json().isActive).toBe(false);

    const login = await app.inject({
      method: 'POST',
      url: '/staff/login',
      payload: { staffUserId, pin: '4321' },
    });
    expect(login.statusCode).toBe(401);
  });
});
