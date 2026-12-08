import type { FastifyInstance } from 'fastify';
import argon2 from 'argon2';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../../app.js';
import { loadEnv } from '../../config/env.js';
import { adminUsers, fundingEntries } from '../../db/schema/index.js';
import { parseAllowedOrigins } from '../security.js';

const FOREIGN = 'https://evil.example';
const funding = { date: '2026-01-01', amountMinor: 1, source: 'origin-guard-test', fundingType: 'OTHER' };

describe('origin guard on cookie-authenticated routes', () => {
  let app: FastifyInstance;
  let cookie: string;
  let adminId: string;
  let allowedOrigin: string;
  const suffix = Date.now();
  const email = `origin-guard-${suffix}@fokak.com`;
  const password = 'origin-guard-correct-horse';

  const fundingRows = () => app.db.select().from(fundingEntries).where(eq(fundingEntries.recordedByAdminId, adminId));

  beforeAll(async () => {
    const env = loadEnv();
    allowedOrigin = parseAllowedOrigins(env.CORS_ORIGIN)[0]!;
    app = await buildApp(env);
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    const [admin] = await app.db.insert(adminUsers).values({ name: 'Origin Guard', email, passwordHash, role: 'STAFF' }).returning();
    adminId = admin!.id;
    const login = await app.inject({ method: 'POST', url: '/admin/login', payload: { email, password } });
    cookie = (login.headers['set-cookie'] as string).split(';')[0]!;
  });

  afterAll(async () => {
    await app.db.delete(fundingEntries).where(eq(fundingEntries.recordedByAdminId, adminId));
    await app.db.delete(adminUsers).where(eq(adminUsers.id, adminId));
    await app.close();
  });

  const write = (origin?: string) =>
    app.inject({
      method: 'POST',
      url: '/admin/finance/funding',
      headers: { cookie, ...(origin === undefined ? {} : { origin }) },
      payload: funding,
    });

  it('refuses a write from a foreign Origin, even with a valid session, and writes nothing', async () => {
    const response = await write(FOREIGN);
    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe('FORBIDDEN_ORIGIN');
    expect(await fundingRows()).toHaveLength(0);
  });

  it('refuses `Origin: null` (present but not listed)', async () => {
    expect((await write('null')).statusCode).toBe(403);
    expect(await fundingRows()).toHaveLength(0);
  });

  it('lets an allowed Origin through, whatever its letter case', async () => {
    expect((await write(allowedOrigin)).statusCode).toBe(201);
    expect((await write(allowedOrigin.toUpperCase())).statusCode).toBe(201);
  });

  it('lets a request with no Origin through (non-browser clients, integrations, the test suite)', async () => {
    expect((await write()).statusCode).toBe(201);
  });

  it('covers the logins, the POS and body-less writes such as logout, not only JSON writes', async () => {
    const adminLogin = await app.inject({ method: 'POST', url: '/admin/login', headers: { origin: FOREIGN }, payload: { email, password } });
    expect(adminLogin.statusCode).toBe(403);
    const staffLogin = await app.inject({ method: 'POST', url: '/staff/login', headers: { origin: FOREIGN }, payload: { staffUserId: '00000000-0000-0000-0000-000000000000', pin: '1234' } });
    expect(staffLogin.statusCode).toBe(403);
    const sale = await app.inject({ method: 'POST', url: '/pos/sales', headers: { origin: FOREIGN }, payload: {} });
    expect(sale.statusCode).toBe(403);

    const logout = await app.inject({ method: 'POST', url: '/admin/logout', headers: { cookie, origin: FOREIGN } });
    expect(logout.statusCode).toBe(403);
    // The session survived: the hostile logout did nothing.
    expect((await app.inject({ method: 'GET', url: '/admin/me', headers: { cookie } })).statusCode).toBe(200);
  });

  it('does not touch safe methods or the public routes', async () => {
    const read = await app.inject({ method: 'GET', url: '/admin/me', headers: { cookie, origin: FOREIGN } });
    expect(read.statusCode).toBe(200);
    // Reaches validation (400) rather than being refused (403).
    const quote = await app.inject({ method: 'POST', url: '/checkout/quote', headers: { origin: FOREIGN }, payload: {} });
    expect(quote.statusCode).toBe(400);
    const order = await app.inject({ method: 'POST', url: '/orders', headers: { origin: FOREIGN }, payload: {} });
    expect(order.statusCode).toBe(400);
  });
});

describe('client errors are 4xx, not reported 500s', () => {
  let app: FastifyInstance;
  beforeAll(async () => {
    app = await buildApp(loadEnv());
    // Registered before the first request (a started instance refuses new routes).
    app.get('/__boom', async () => {
      throw new Error('boom');
    });
  });
  afterAll(async () => {
    await app.close();
  });

  const cases: Array<[string, Record<string, string>, string, number, string]> = [
    ['a form body', { 'content-type': 'application/x-www-form-urlencoded' }, 'a=1', 415, 'UNSUPPORTED_MEDIA_TYPE'],
    ['a multipart body', { 'content-type': 'multipart/form-data; boundary=x' }, '--x--', 415, 'UNSUPPORTED_MEDIA_TYPE'],
    ['a body with no content type', {}, 'hello', 415, 'UNSUPPORTED_MEDIA_TYPE'],
    ['malformed JSON', { 'content-type': 'application/json' }, '{bad', 400, 'BAD_REQUEST'],
    ['an empty JSON body', { 'content-type': 'application/json' }, '', 400, 'BAD_REQUEST'],
    ['an oversized body', { 'content-type': 'application/json' }, JSON.stringify({ x: 'a'.repeat(2_000_000) }), 413, 'PAYLOAD_TOO_LARGE'],
  ];

  it.each(cases)('%s → 4xx and nothing is sent to error reporting', async (_label, headers, payload, status, code) => {
    const report = vi.spyOn(app, 'reportError');
    const response = await app.inject({ method: 'POST', url: '/checkout/quote', headers, payload });
    expect(response.statusCode).toBe(status);
    expect(response.json().error.code).toBe(code);
    expect(report).not.toHaveBeenCalled();
    report.mockRestore();
  });

  it('still reports a genuine server fault', async () => {
    // A route that throws an unexpected error must remain a 500 and must still be reported.
    const report = vi.spyOn(app, 'reportError');
    const response = await app.inject({ method: 'GET', url: '/__boom' });
    expect(response.statusCode).toBe(500);
    expect(report).toHaveBeenCalledTimes(1);
    report.mockRestore();
  });
});
