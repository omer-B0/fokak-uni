import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { inArray, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';
import {
  consentRecords,
  customerAccounts,
  customers,
  loyaltyEntries,
  otpChallenges,
} from '../../../db/schema/index.js';
import { consoleOtpAdapter, registerOtpDeliveryAdapter, type OtpDeliveryAdapter } from '../lib/delivery.js';

// THE INERT TABLES (docs/accounts-foundation-plan.md §1 and §4.2).
//
// loyalty_entries, consent_records and customer_accounts.birthday* exist so
// the shape is settled. Points issuing/redemption, birthday capture or
// discounts, and any marketing or notification sending are NOT approved
// work — they wait on the owner's partner and on legal advice.
//
// This file is the difference between "inert" and "forgotten". If you are
// implementing any of those features, these tests are supposed to fail, and
// failing them is a decision with an owner's name on it — not a red build
// to route around.

const sent: { phone: string; code: string }[] = [];
const recorder: OtpDeliveryAdapter = {
  channel: 'CONSOLE',
  async send({ phone, code }) {
    sent.push({ phone, code });
  },
};

const PHONE = '01019990009';

describe('the inert tables stay empty', () => {
  let app: FastifyInstance;
  let previousAdapter: OtpDeliveryAdapter | null;

  beforeAll(async () => {
    app = await buildApp(loadEnv());
    previousAdapter = registerOtpDeliveryAdapter(recorder);
  });

  afterAll(async () => {
    registerOtpDeliveryAdapter(previousAdapter ?? consoleOtpAdapter);
    const rows = await app.db.select({ id: customers.id }).from(customers).where(inArray(customers.phone, [PHONE]));
    const ids = rows.map((row) => row.id);
    if (ids.length > 0) {
      await app.db.delete(customerAccounts).where(inArray(customerAccounts.customerId, ids));
      await app.db.delete(customers).where(inArray(customers.id, ids));
    }
    await app.db.delete(otpChallenges).where(inArray(otpChallenges.phone, [PHONE]));
    await app.close();
  });

  it('creating an account writes no loyalty entry, no consent record and no birthday', async () => {
    const before = {
      loyalty: (await app.db.select({ n: sql<number>`count(*)::int` }).from(loyaltyEntries))[0]!.n,
      consent: (await app.db.select({ n: sql<number>`count(*)::int` }).from(consentRecords))[0]!.n,
    };

    await app.inject({ method: 'POST', url: '/account/otp/request', payload: { phone: PHONE } });
    const code = [...sent].reverse().find((entry) => entry.phone === PHONE)!.code;
    const verified = await app.inject({ method: 'POST', url: '/account/otp/verify', payload: { phone: PHONE, code } });
    expect(verified.statusCode).toBe(200);

    const after = {
      loyalty: (await app.db.select({ n: sql<number>`count(*)::int` }).from(loyaltyEntries))[0]!.n,
      consent: (await app.db.select({ n: sql<number>`count(*)::int` }).from(consentRecords))[0]!.n,
    };
    expect(after).toEqual(before);

    const [account] = await app.db
      .select()
      .from(customerAccounts)
      .where(sql`${customerAccounts.id} = ${verified.json().accountId}`);
    expect(account!.birthday).toBeNull();
    expect(account!.birthdaySetAt).toBeNull();
  });

  it('the whole database holds no loyalty entry and no consent record at all', async () => {
    // Not scoped to this test's own account on purpose: if ANY code path in
    // the system has started writing these, the work is no longer inert and
    // this must say so.
    const [loyalty] = await app.db.select({ n: sql<number>`count(*)::int` }).from(loyaltyEntries);
    const [consent] = await app.db.select({ n: sql<number>`count(*)::int` }).from(consentRecords);
    expect(loyalty!.n, 'loyalty_entries is inert: points are not approved work').toBe(0);
    expect(consent!.n, 'consent_records is inert: marketing and notifications are not approved work').toBe(0);
  });
});

describe('nothing in the source touches the inert tables', () => {
  // Relative to this file, not to process.cwd(): the suite is run from the
  // repo root as well as from apps/api.
  const srcRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

  function sourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) return name === 'migrations' ? [] : sourceFiles(full);
      return full.endsWith('.ts') ? [full] : [];
    });
  }

  // Where the tables are ALLOWED to be named: the schema that defines them,
  // the barrel that exports it, and this test.
  const ALLOWED = ['db/schema/accounts.ts', 'db/schema/enums.ts', 'db/schema/index.ts', 'modules/accounts/__tests__/inert.test.ts'];

  it.each([
    ['loyaltyEntries', /\bloyaltyEntries\b/],
    ['consentRecords', /\bconsentRecords\b/],
    ['birthday', /\bbirthday(SetAt)?\b/],
  ])('%s is named nowhere but the schema', (_name, pattern) => {
    const offenders = sourceFiles(srcRoot)
      .filter((file) => pattern.test(readFileSync(file, 'utf-8')))
      .map((file) => file.slice(srcRoot.length + 1))
      .filter((file) => !ALLOWED.includes(file));
    expect(offenders).toEqual([]);
  });

  it('the migration only CREATEs: it inserts nothing and alters no existing row', () => {
    const migrations = join(srcRoot, 'db/migrations');
    const file = readdirSync(migrations)
      .filter((name) => name.endsWith('.sql'))
      .find((name) => /CREATE TABLE "customer_accounts"/.test(readFileSync(join(migrations, name), 'utf-8')));
    expect(file, 'the customer-accounts migration should exist').toBeDefined();
    const sqlText = readFileSync(join(migrations, file!), 'utf-8');
    expect(sqlText).toMatch(/CREATE TABLE "loyalty_entries"/);
    expect(sqlText).toMatch(/CREATE TABLE "consent_records"/);
    // Every statement creates something new. No UPDATE, no INSERT, no DROP,
    // and no ALTER except the ADD CONSTRAINTs on the tables just created —
    // which is what makes this safe to run against production without the
    // rehearsal the project's design notes §7.8 demands of a data-changing migration.
    expect(sqlText).not.toMatch(/\b(INSERT\s+INTO|UPDATE\s+"|DELETE\s+FROM|DROP\s+|TRUNCATE)\b/i);
    for (const statement of sqlText.split('--> statement-breakpoint')) {
      const trimmed = statement.trim();
      if (!trimmed) continue;
      expect(trimmed, trimmed.slice(0, 80)).toMatch(/^(CREATE TYPE|CREATE TABLE|CREATE INDEX|ALTER TABLE "(consent_records|customer_accounts|customer_addresses|customer_sessions|loyalty_entries|otp_challenges)" ADD CONSTRAINT)/);
    }
  });
});
