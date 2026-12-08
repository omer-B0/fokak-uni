import type { FastifyInstance } from 'fastify';
import argon2 from 'argon2';
import { eq } from 'drizzle-orm';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../app.js';
import { loadEnv } from '../../config/env.js';
import { adminUsers } from '../../db/schema/index.js';
import { sessionCookieSecure } from '../sessionCookie.js';

// THE SESSION COOKIE IS SECURE IN PRODUCTION — ALWAYS (owner, 2026-12-01: "this is auth code: the test is the point,
// not the change"). The flag became conditional so local HTTP development can hold a session; these tests make sure
// that relaxation can never reach production, and can never be steered by a request.

describe('sessionCookieSecure — the one rule', () => {
  it('is TRUE in production', () => {
    expect(sessionCookieSecure('production')).toBe(true);
  });
  it('is false only for explicit development and test', () => {
    expect(sessionCookieSecure('development')).toBe(false);
    expect(sessionCookieSecure('test')).toBe(false);
  });
  it('fails safe: any other value is Secure', () => {
    for (const value of ['', 'prod', 'staging', 'Production', undefined]) {
      expect(sessionCookieSecure(value as never), String(value)).toBe(true);
    }
  });
});

describe('a real sign-in: the Set-Cookie header the browser receives', () => {
  const suffix = Date.now();
  const email = `cookie-secure-${suffix}@fokak.com`;
  const password = 'cookie-secure-correct-horse';
  let adminId: string;
  const apps: FastifyInstance[] = [];

  async function appFor(nodeEnv: 'production' | 'development') {
    // A real server built from real configuration with only NODE_ENV changed — the cookie flag comes from nowhere else.
    const app = await buildApp({ ...loadEnv(), NODE_ENV: nodeEnv });
    apps.push(app);
    return app;
  }
  const signIn = (app: FastifyInstance, headers: Record<string, string> = {}) =>
    app.inject({ method: 'POST', url: '/admin/login', headers, payload: { email, password } });
  const sessionCookie = (header: string | string[] | undefined) => [header ?? []].flat().find((c) => c.startsWith('fokak_admin_session=') || /session/i.test(c.split('=')[0]!)) ?? '';

  beforeAll(async () => {
    const app = await appFor('development');
    const [admin] = await app.db.insert(adminUsers).values({ name: 'Cookie Test', email, passwordHash: await argon2.hash(password, { type: argon2.argon2id }), role: 'STAFF' }).returning();
    adminId = admin!.id;
  });
  afterAll(async () => {
    await apps[0]!.db.delete(adminUsers).where(eq(adminUsers.id, adminId));
    for (const app of apps) await app.close();
  });

  it('PRODUCTION: the session cookie is Secure (and HttpOnly, SameSite=Lax), on sign-in and on sign-out', async () => {
    const app = await appFor('production');
    const response = await signIn(app);
    expect(response.statusCode).toBe(200);
    const cookie = sessionCookie(response.headers['set-cookie']);
    expect(cookie).not.toBe('');
    expect(cookie).toMatch(/;\s*Secure/i);
    expect(cookie).toMatch(/;\s*HttpOnly/i);
    expect(cookie).toMatch(/;\s*SameSite=Lax/i);
    const token = cookie.split(';')[0]!;
    const out = await app.inject({ method: 'POST', url: '/admin/logout', headers: { cookie: token } });
    expect(sessionCookie(out.headers['set-cookie'])).toMatch(/;\s*Secure/i);
  });

  it('PRODUCTION: nothing in the request can switch Secure off (plain-http hints, a LAN host, a localhost origin)', async () => {
    const app = await appFor('production');
    const response = await signIn(app, { 'x-forwarded-proto': 'http', host: '192.168.1.16:3000', origin: 'http://localhost:5173' });
    expect(sessionCookie(response.headers['set-cookie'])).toMatch(/;\s*Secure/i);
  });

  it('DEVELOPMENT: the cookie is not Secure, so local http (the LAN address) can hold a session', async () => {
    const app = await appFor('development');
    const cookie = sessionCookie((await signIn(app)).headers['set-cookie']);
    expect(cookie).not.toBe('');
    expect(cookie).not.toMatch(/;\s*Secure/i);
    expect(cookie).toMatch(/;\s*HttpOnly/i);
  });
});

describe('no session cookie can bypass the rule', () => {
  it('every setCookie/clearCookie in the API source takes `secure` from server.sessionCookieSecure — never a literal', () => {
    const src = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) {
          if (name !== '__tests__') walk(path);
        } else if (path.endsWith('.ts')) files.push(path);
      }
    };
    walk(src);
    const calls = files.flatMap((file) => {
      const text = readFileSync(file, 'utf-8');
      return [...text.matchAll(/reply\.(setCookie|clearCookie)\(([\s\S]*?)\);/g)].map((m) => ({ file: file.slice(src.length + 1), call: m[0] }));
    });
    // Admin, booth staff and customer account: sign-in and sign-out each.
    expect(calls.length).toBeGreaterThanOrEqual(6);
    for (const { file, call } of calls) {
      expect(call, file).toMatch(/secure:\s*request\.server\.sessionCookieSecure/);
    }
    for (const file of files) {
      expect(readFileSync(file, 'utf-8'), file).not.toMatch(/secure:\s*(true|false)\b/);
    }
  });
});
