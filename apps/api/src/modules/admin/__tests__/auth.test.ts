import type { FastifyInstance } from 'fastify';
import argon2 from 'argon2';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';
import { adminSessions, adminUsers } from '../../../db/schema/index.js';
import { resetRateLimits } from '../../../lib/rateLimit.js';
import { hashSessionToken } from '../lib/session.js';

function extractCookie(setCookieHeader: string | string[] | undefined): string {
  const header = Array.isArray(setCookieHeader) ? setCookieHeader[0] : setCookieHeader;
  if (!header) throw new Error('No Set-Cookie header present');
  return header.split(';')[0] ?? '';
}

describe('admin auth', () => {
  let app: FastifyInstance;
  const suffix = Date.now();
  const email = `admin-test-${suffix}@fokak.com`;
  const password = 'correct-horse-battery-staple';
  let adminId: string;

  beforeAll(async () => {
    const env = loadEnv();
    app = await buildApp(env);

    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    const [admin] = await app.db
      .insert(adminUsers)
      .values({ name: 'Test Admin', email, passwordHash, role: 'STAFF' })
      .returning();
    if (!admin) throw new Error('Failed to insert fixture admin');
    adminId = admin.id;
  });

  afterEach(() => {
    resetRateLimits();
  });

  afterAll(async () => {
    await app.db.delete(adminUsers).where(eq(adminUsers.id, adminId));
    await app.close();
  });

  it('logs in with correct credentials and sets a session cookie with the required flags', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/admin/login',
      payload: { email, password },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ email, role: 'STAFF' });

    const setCookie = response.headers['set-cookie'];
    const cookieStr = Array.isArray(setCookie) ? setCookie[0] : setCookie;
    expect(cookieStr).toBeDefined();
    expect(cookieStr).toMatch(/HttpOnly/i);
    // Secure follows the server's one rule (lib/sessionCookie.ts): off in this TEST server, so local http can hold a
    // session — and ALWAYS on in production, which lib/__tests__/sessionCookie.test.ts pins with a production server.
    expect(/;\s*Secure/i.test(cookieStr ?? "")).toBe(app.sessionCookieSecure);
    expect(app.sessionCookieSecure).toBe(false);
    expect(cookieStr).toMatch(/SameSite=Lax/i);
  });

  it('rejects a wrong password with the generic error, not a password-specific one', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/admin/login',
      payload: { email, password: 'totally-wrong' },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json().error.message).toBe('Invalid email or password');
  });

  it('rejects an unknown email with the exact same generic error', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/admin/login',
      payload: { email: 'no-such-admin@fokak.com', password: 'whatever' },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json().error.message).toBe('Invalid email or password');
  });

  it('runs a dummy password verification for an unknown email, not a short-circuit', async () => {
    const verifySpy = vi.spyOn(argon2, 'verify');

    await app.inject({
      method: 'POST',
      url: '/admin/login',
      payload: { email: 'still-no-such-admin@fokak.com', password: 'whatever' },
    });

    // If the unknown-email path skipped hashing entirely, this would be 0 —
    // the whole point is that it still pays the same argon2 cost as a real
    // wrong-password attempt, so response timing doesn't leak which case it was.
    expect(verifySpy).toHaveBeenCalledTimes(1);
    verifySpy.mockRestore();
  });

  it('rejects a login for a deactivated admin with the same generic error', async () => {
    const deactivatedEmail = `deactivated-${suffix}@fokak.com`;
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    const [deactivated] = await app.db
      .insert(adminUsers)
      .values({ name: 'Deactivated', email: deactivatedEmail, passwordHash, role: 'STAFF', isActive: false })
      .returning();
    if (!deactivated) throw new Error('Failed to insert deactivated admin fixture');

    try {
      const response = await app.inject({
        method: 'POST',
        url: '/admin/login',
        payload: { email: deactivatedEmail, password },
      });

      expect(response.statusCode).toBe(401);
      expect(response.json().error.message).toBe('Invalid email or password');
    } finally {
      await app.db.delete(adminUsers).where(eq(adminUsers.id, deactivated.id));
    }
  });

  it('rate-limits repeated failed attempts for the same email', async () => {
    const attempts = await Promise.all(
      Array.from({ length: 7 }, () =>
        app.inject({
          method: 'POST',
          url: '/admin/login',
          payload: { email, password: 'wrong-every-time' },
        }),
      ),
    );

    const statusCodes = attempts.map((response) => response.statusCode);
    expect(statusCodes).toContain(429);
  });

  it('GET /admin/me requires a session and returns the admin for a valid one', async () => {
    const unauthenticated = await app.inject({ method: 'GET', url: '/admin/me' });
    expect(unauthenticated.statusCode).toBe(401);

    const loginResponse = await app.inject({
      method: 'POST',
      url: '/admin/login',
      payload: { email, password },
    });
    const cookie = extractCookie(loginResponse.headers['set-cookie']);

    const me = await app.inject({ method: 'GET', url: '/admin/me', headers: { cookie } });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({ email, role: 'STAFF' });
  });

  it('logout revokes the session so it can no longer be used', async () => {
    const loginResponse = await app.inject({
      method: 'POST',
      url: '/admin/login',
      payload: { email, password },
    });
    const cookie = extractCookie(loginResponse.headers['set-cookie']);

    const logoutResponse = await app.inject({ method: 'POST', url: '/admin/logout', headers: { cookie } });
    expect(logoutResponse.statusCode).toBe(204);

    const afterLogout = await app.inject({ method: 'GET', url: '/admin/me', headers: { cookie } });
    expect(afterLogout.statusCode).toBe(401);
  });

  it('rejects a session whose expiresAt has passed, even though it was never revoked', async () => {
    const loginResponse = await app.inject({
      method: 'POST',
      url: '/admin/login',
      payload: { email, password },
    });
    const cookie = extractCookie(loginResponse.headers['set-cookie']);
    const token = cookie.split('=')[1]!;

    await app.db
      .update(adminSessions)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(adminSessions.tokenHash, hashSessionToken(token, app.sessionSecret)));

    const response = await app.inject({ method: 'GET', url: '/admin/me', headers: { cookie } });
    expect(response.statusCode).toBe(401);
  });
});
