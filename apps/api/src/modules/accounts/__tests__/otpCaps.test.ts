import type { FastifyInstance } from 'fastify';
import { eq, inArray, like } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';
import { customerAccounts, customers, otpChallenges } from '../../../db/schema/index.js';
import { resetRateLimits } from '../../../lib/rateLimit.js';
import { hashIp } from '../lib/ipHash.js';

// Owner, 2026-10-09. (1) The site-wide 500/day ceiling used to refuse EVERYONE — an attack cost money and locked out
// real customers. Now a number with an account (a completed sign-in) still gets its code; only numbers without one are
// refused, with the ordinary throttle answer. (2) A per-IP DAILY cap (25), counted in the database (migration 0017).
const FIXTURE = 'cap-fixture';
const KNOWN = '01019990095';
const UNKNOWN = '01019990096';

describe('code-request caps', () => {
  let app: FastifyInstance;
  const request = (phone: string, ip: string) =>
    app.inject({ method: 'POST', url: '/account/otp/request', payload: { phone }, remoteAddress: ip });
  const fill = async (count: number, ip: string | null) => {
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);
    const rows = Array.from({ length: count }, (_, i) => ({
      phone: `0109${String(i).padStart(7, '0')}`, codeHash: FIXTURE, purpose: 'SIGN_IN' as const, channel: 'CONSOLE' as const,
      ipHash: ip === null ? null : hashIp(ip, app.otpIpSalt), expiresAt,
    }));
    for (let i = 0; i < rows.length; i += 200) await app.db.insert(otpChallenges).values(rows.slice(i, i + 200));
  };
  const clear = () => app.db.delete(otpChallenges).where(like(otpChallenges.codeHash, `${FIXTURE}%`));

  beforeAll(async () => {
    app = await buildApp(loadEnv());
    const [customer] = await app.db.insert(customers).values({ name: KNOWN, phone: KNOWN }).returning();
    await app.db.insert(customerAccounts).values({ customerId: customer!.id, locale: 'ar' });
  });
  beforeEach(async () => {
    resetRateLimits();
    await clear();
    await app.db.delete(otpChallenges).where(inArray(otpChallenges.phone, [KNOWN, UNKNOWN]));
  });
  afterAll(async () => {
    await clear();
    await app.db.delete(otpChallenges).where(inArray(otpChallenges.phone, [KNOWN, UNKNOWN]));
    const [customer] = await app.db.select().from(customers).where(eq(customers.phone, KNOWN));
    await app.db.delete(customerAccounts).where(eq(customerAccounts.customerId, customer!.id));
    await app.db.delete(customers).where(eq(customers.id, customer!.id));
    await app.close();
  });

  it('one IP runs out of its own 25 a day; another IP is unaffected', async () => {
    await fill(25, '203.0.113.7');
    const blocked = await request(UNKNOWN, '203.0.113.7');
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().error.code).toBe('RATE_LIMITED');
    expect((await request(UNKNOWN, '203.0.113.8')).statusCode).toBe(202);
  });

  it('the 500/day ceiling refuses a number with no account — and still serves a returning customer', async () => {
    await fill(500, null);
    const stranger = await request(UNKNOWN, '198.51.100.1');
    expect(stranger.statusCode).toBe(429);
    // Exactly the ordinary throttle answer (owner's choice): it does not say "no account".
    expect(stranger.json()).toEqual({ error: { code: 'RATE_LIMITED', message: 'Too many code requests. Please try again later.' } });
    expect((await request(KNOWN, '198.51.100.2')).statusCode).toBe(202);
  });
});

// Migration 0017 is ADDITIVE ONLY and stores a HASH (owner, 2026-10-09: "a salted hash, not the address"), as told to the owner before it was written (§7.9): one nullable column, one index,
// no data written. Pinned so nothing else can slip into it.
// Owner, 2026-10-09: "I asked for a SALTED HASH, not the address — same counting, no addresses stored."
describe('the requesting IP is stored only as a salted hash', () => {
  let app: FastifyInstance;
  const PHONE = '01019990097';
  beforeAll(async () => {
    app = await buildApp(loadEnv());
  });
  afterAll(async () => {
    await app.db.delete(otpChallenges).where(eq(otpChallenges.phone, PHONE));
    await app.close();
  });

  it('a real request stores no address — only the HMAC of it under the salt', async () => {
    resetRateLimits();
    const address = '192.0.2.44';
    expect((await app.inject({ method: 'POST', url: '/account/otp/request', payload: { phone: PHONE }, remoteAddress: address })).statusCode).toBe(202);
    const [row] = await app.db.select().from(otpChallenges).where(eq(otpChallenges.phone, PHONE));
    expect(JSON.stringify(row)).not.toContain(address);
    expect(row!.ipHash).toMatch(/^[0-9a-f]{64}$/);
    expect(row!.ipHash).toBe(hashIp(address, app.otpIpSalt));
    expect(hashIp(address, 'another-salt-0123456789')).not.toBe(row!.ipHash); // the salt matters
  });
});

describe('migration 0017', () => {
  it('adds a nullable ip_hash column and its index, and nothing else — no column for a raw address', async () => {
    const { readdirSync, readFileSync } = await import('node:fs');
    const { dirname, join, resolve } = await import('node:path');
    const { fileURLToPath } = await import('node:url');
    const dir = resolve(dirname(fileURLToPath(import.meta.url)), '../../../db/migrations');
    const file = readdirSync(dir).find((name) => name.startsWith('0017_'))!;
    const statements = readFileSync(join(dir, file), 'utf-8').split('--> statement-breakpoint').map((s) => s.trim()).filter(Boolean);
    expect(statements).toEqual([
      'ALTER TABLE "otp_challenges" ADD COLUMN "ip_hash" text;',
      'CREATE INDEX "otp_challenges_ip_hash_idx" ON "otp_challenges" USING btree ("ip_hash","created_at");',
    ]);
  });
});
