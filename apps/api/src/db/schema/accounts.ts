import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, numeric, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { customers } from './customers.js';
import { orders } from './orders.js';
import { adminUsers } from './admin.js';
import {
  consentChannelEnum,
  consentPurposeEnum,
  customerSessionKindEnum,
  localeEnum,
  loyaltyEntryKindEnum,
  otpChannelEnum,
  otpPurposeEnum,
} from './enums.js';

// Customer accounts foundation (2026-09-25). Build spec:
// docs/accounts-foundation-plan.md; the argument behind it:
// docs/customer-accounts-plan.md.
//
// This is the schema half of the change that revises decision #7. Accounts
// are OPTIONAL: guest checkout is permanent, is never gated and is never
// made the slower path. There are no passwords anywhere in the
// customer-facing system — sign-in is a phone number and a one-time code —
// so the half of #7's rationale that was about not storing customer
// passwords survives intact.

// One account per customers row. The account sits ON TOP OF the existing
// silent CRM row (FOKAK OS Phase A) rather than replacing it: orders keep
// linking by phone exactly as they do today, and an account is a second
// record that points at the same person. That is what makes a guest's past
// orders appear the moment they first sign in, with no backfill and
// without touching a single orders row (decision #8).
export const customerAccounts = pgTable('customer_accounts', {
  id: uuid('id').primaryKey().defaultRandom(),
  customerId: uuid('customer_id')
    .notNull()
    .unique()
    .references(() => customers.id, { onDelete: 'cascade' }),
  // Taken from the most recent order on that phone at first sign-in, if
  // there is one. Nullable because a brand-new account has no order to
  // take it from and we do not ask for a name to sign in.
  displayName: text('display_name'),
  locale: localeEnum('locale').notNull().default('en'),
  // Lets an admin disable an account without deleting history.
  isActive: boolean('is_active').notNull().default(true),
  lastSignedInAt: timestamp('last_signed_in_at', { withTimezone: true }),
  // INERT (docs/accounts-foundation-plan.md §4.2). Birthday capture and
  // birthday discounts are NOT built: nothing writes these two columns and
  // accountsInert.test.ts fails if anything does. They exist so the shape
  // is settled before the owner's partner and legal advice land.
  birthday: text('birthday'),
  birthdaySetAt: timestamp('birthday_set_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// Modelled on admin_sessions/staff_sessions verbatim (decision #9): the
// database stores HMAC-SHA256(token, SESSION_SECRET) and nothing else.
//
// ONE session table, ONE verification path, TWO transports. The website
// carries the token in an HttpOnly cookie; a native app cannot use one and
// carries the same token in `Authorization: Bearer`. `kind` records which
// arrived — it is a label for a future "signed in on…" screen, never a
// permission, and verification does not branch on it.
export const customerSessions = pgTable(
  'customer_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => customerAccounts.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    kind: customerSessionKindEnum('kind').notNull().default('WEB'),
    userAgent: text('user_agent'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    accountIdx: index('customer_sessions_account_idx').on(t.accountId),
  }),
);

// A pending one-time code. The CODE IS HASHED, never stored in the clear
// and never logged — the same treatment a password gets, because a leaked
// challenges table would otherwise be a live set of sign-in credentials.
//
// deviceId exists because the OTP rate limit would otherwise be per-IP
// only, and every customer behind one mobile carrier NAT shares an IP
// (docs/accounts-foundation-plan.md §3.3). It is a client-supplied opaque
// string: it makes abuse more expensive, it is not an identity.
export const otpChallenges = pgTable(
  'otp_challenges',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    phone: text('phone').notNull(),
    codeHash: text('code_hash').notNull(),
    purpose: otpPurposeEnum('purpose').notNull().default('SIGN_IN'),
    channel: otpChannelEnum('channel').notNull().default('CONSOLE'),
    deviceId: text('device_id'),
    // A SALTED HASH of the requesting IP — never the address (owner, 2026-10-09; migration 0017). HMAC-SHA256 keyed by
    // OTP_IP_SALT (env, never committed): the same IP always gives the same value, so it counts the per-IP daily cap
    // exactly as the address would, and no address is stored. Nullable — older rows have none; nothing is backfilled.
    // Rows are deleted after 48 hours (accounts/lib/retention.ts).
    ipHash: text('ip_hash'),
    attemptCount: integer('attempt_count').notNull().default(0),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    phoneIdx: index('otp_challenges_phone_idx').on(t.phone, t.createdAt),
    ipHashIdx: index('otp_challenges_ip_hash_idx').on(t.ipHash, t.createdAt),
  }),
);

// Saved delivery details. Deliberately SEPARATE from the address snapshot
// on orders (decision #8): editing a saved address must never alter what a
// past order says was delivered where.
export const customerAddresses = pgTable(
  'customer_addresses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => customerAccounts.id, { onDelete: 'cascade' }),
    label: text('label'),
    addressLine: text('address_line').notNull(),
    governorate: text('governorate').notNull(),
    city: text('city'),
    // The address's map PIN (maps stage 1, 2026-11-28): placed by the customer, optional, both or neither (CHECK below).
    // numeric(7,5)/(8,5): ~1.1 m, finer than a finger on a map. Never from a geocoding API.
    latitude: numeric('latitude', { precision: 7, scale: 5, mode: 'number' }),
    longitude: numeric('longitude', { precision: 8, scale: 5, mode: 'number' }),
    isDefault: boolean('is_default').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    accountIdx: index('customer_addresses_account_idx').on(t.accountId),
    pinBothOrNeither: check('customer_addresses_pin_both_or_neither', sql`(${t.latitude} IS NULL) = (${t.longitude} IS NULL)`),
    pinInRange: check(
      'customer_addresses_pin_in_range',
      sql`${t.latitude} IS NULL OR (${t.latitude} BETWEEN -90 AND 90 AND ${t.longitude} BETWEEN -180 AND 180)`,
    ),
  }),
);

// --- INERT TABLES (docs/accounts-foundation-plan.md §1 and §4.2) ---
//
// These two are created, migrated, and touched by NOTHING: no service
// reads or writes them, no route exposes them, no UI mentions them, and
// modules/accounts/__tests__/accountsInert.test.ts asserts they are still
// empty after an order is placed and after an account is created. That
// test is the difference between inert and forgotten — the same way
// products.details* is pinned as ship-empty.
//
// Do not "just add a column read" here. Points issuing/redemption and any
// marketing or notification sending are NOT approved work: they wait on
// the owner's partner and on legal advice (docs/customer-accounts-plan.md
// §10). If you are implementing either, that is a new phase with its own
// approval, and this comment comes off deliberately.

// Append-only. A balance is a SUM over this table, never a cached column —
// the rule inventory_movements already follows, for the same reason: a
// cached balance and its ledger drift, and then neither can be trusted.
export const loyaltyEntries = pgTable(
  'loyalty_entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => customerAccounts.id, { onDelete: 'cascade' }),
    // Signed: EARN is positive, REDEEM/EXPIRE negative. Not minor units —
    // points are points, and deliberately not money (decision #1 is about
    // money and is untouched here).
    points: integer('points').notNull(),
    kind: loyaltyEntryKindEnum('kind').notNull(),
    orderId: uuid('order_id').references(() => orders.id, { onDelete: 'set null' }),
    reason: text('reason'),
    adminUserId: uuid('admin_user_id').references(() => adminUsers.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    accountIdx: index('loyalty_entries_account_idx').on(t.accountId),
  }),
);

// Append-only, and append-only is the point: a consent record that has
// been overwritten cannot be evidenced later. Withdrawal is a withdrawnAt
// on the row that granted it, plus a new row if it is granted again —
// never a delete, never a flag flipped back.
export const consentRecords = pgTable(
  'consent_records',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => customerAccounts.id, { onDelete: 'cascade' }),
    purpose: consentPurposeEnum('purpose').notNull(),
    channel: consentChannelEnum('channel').notNull(),
    // Which wording they actually agreed to. Consent to a sentence nobody
    // kept a copy of is not evidence of anything.
    wordingVersion: text('wording_version').notNull(),
    grantedAt: timestamp('granted_at', { withTimezone: true }),
    withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    accountIdx: index('consent_records_account_idx').on(t.accountId),
  }),
);
