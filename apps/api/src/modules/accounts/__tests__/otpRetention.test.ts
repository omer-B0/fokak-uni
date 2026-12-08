import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { inArray, lt, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';
import { createDbClient } from '../../../db/client.js';
import { otpChallenges } from '../../../db/schema/index.js';

// Owner, 2026-10-09. Code requests (a phone number + an IP hash) are deleted 48 hours after they were made — but the
// FIRST run is a bulk delete of real production data, so by default it only COUNTS and reports; OTP_RETENTION=delete
// deletes. Both send the first run's number to the error reporter, which here is a real local HTTP receiver.
const OLD = '01019990098';
const RECENT = '01019990099';

describe('the 48-hour retention pass', () => {
  const env = loadEnv();
  const { db, close } = createDbClient(env.DATABASE_URL, { max: 1 });
  let server: Server;
  let dsn: string;
  const received: Array<{ message: string; context: Record<string, unknown> }> = [];
  const hoursAgo = (h: number) => new Date(Date.now() - h * 60 * 60 * 1000);

  beforeAll(async () => {
    server = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        received.push(JSON.parse(body));
        res.writeHead(204).end();
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    dsn = `http://127.0.0.1:${(server.address() as AddressInfo).port}/hook`;
  });
  beforeEach(async () => {
    received.length = 0;
    await db.delete(otpChallenges).where(inArray(otpChallenges.phone, [OLD, RECENT]));
    await db.insert(otpChallenges).values([
      { phone: OLD, codeHash: 'retention', ipHash: 'a'.repeat(64), expiresAt: hoursAgo(49), createdAt: hoursAgo(49) },
      { phone: RECENT, codeHash: 'retention', ipHash: 'b'.repeat(64), expiresAt: hoursAgo(47), createdAt: hoursAgo(47) },
    ]);
  });
  afterAll(async () => {
    await db.delete(otpChallenges).where(inArray(otpChallenges.phone, [OLD, RECENT]));
    await close();
    await new Promise((resolve) => server.close(resolve));
  });

  const boot = async (extra: Record<string, string>) => {
    const app = await buildApp({ ...env, ...loadEnv({ ...process.env, ERROR_REPORTING_DSN: dsn, OTP_IP_SALT: 'x'.repeat(32), ...extra }) });
    await app.otpRetentionFirstRun;
    await new Promise((resolve) => setTimeout(resolve, 150)); // the reporter is fire-and-forget
    await app.close();
  };
  const left = async () =>
    (await db.select({ phone: otpChallenges.phone }).from(otpChallenges).where(inArray(otpChallenges.phone, [OLD, RECENT]))).map((r) => r.phone).sort();
  const olderThan48h = async () =>
    ((await db.select({ n: sql<number>`count(*)::int` }).from(otpChallenges).where(lt(otpChallenges.createdAt, hoursAgo(48)))) as Array<{ n: number }>)[0]!.n;

  it('by DEFAULT only reports what it would delete — and deletes nothing', async () => {
    const expected = await olderThan48h();
    await boot({});
    expect(await left()).toEqual([OLD, RECENT]);
    const report = received.find((r) => r.context?.source === 'otp-retention');
    expect(report?.message).toMatch(new RegExp(`REPORT ONLY — nothing deleted\\): ${expected} sign-in code request`));
    expect(report?.context).toMatchObject({ mode: 'report', wouldDelete: expected });
  });

  it('OTP_RETENTION=delete deletes what is older than 48 hours and reports how many', async () => {
    const expected = await olderThan48h();
    await boot({ OTP_RETENTION: 'delete' });
    expect(await left()).toEqual([RECENT]);
    const report = received.find((r) => r.context?.source === 'otp-retention');
    expect(report?.message).toMatch(new RegExp(`first run: deleted ${expected} sign-in code request`));
  });
});

// Owner, 2026-10-09: a missing OTP_IP_SALT must not take the API down — but must reach the error reporter.
describe('a missing OTP_IP_SALT is reported, not just logged', () => {
  it('reports at boot when unset, and not when set', async () => {
    const received: string[] = [];
    const server = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        received.push(JSON.parse(body).message);
        res.writeHead(204).end();
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const dsn = `http://127.0.0.1:${(server.address() as AddressInfo).port}/hook`;
    try {
      const base = Object.fromEntries(Object.entries(process.env).filter(([key]) => key !== 'OTP_IP_SALT'));
      const unset = await buildApp(loadEnv({ ...base, ERROR_REPORTING_DSN: dsn }));
      expect((await unset.inject({ method: 'GET', url: '/health' })).statusCode).toBe(200); // still serving
      await unset.close();
      await new Promise((resolve) => setTimeout(resolve, 150));
      expect(received.some((m) => /OTP_IP_SALT is not set/.test(m))).toBe(true);

      received.length = 0;
      const set = await buildApp(loadEnv({ ...base, ERROR_REPORTING_DSN: dsn, OTP_IP_SALT: 'y'.repeat(32) }));
      await set.close();
      await new Promise((resolve) => setTimeout(resolve, 150));
      expect(received.some((m) => /OTP_IP_SALT/.test(m))).toBe(false);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
