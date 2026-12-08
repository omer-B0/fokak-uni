import { boolean, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { staffRoleEnum } from './enums.js';

// FOKAK OS Phase D. Deliberately a SEPARATE identity table from
// admin_users, not an extended admin_role — see the FOKAK OS architecture
// proposal §4 for the full reasoning. `requireAdmin` today means "any
// active admin_users row"; if booth staff lived in that same table, keeping
// them out of admin-only routes would depend on every admin route
// remembering to explicitly exclude BOOTH_STAFF (one missed check, in ~30+
// admin routes or a new one added later, becomes a booth device that can
// reach real admin functionality). Splitting the tables makes that
// structurally impossible instead of policy-dependent: a staff_sessions
// token can never resolve to an AuthenticatedAdmin, because
// verifyStaffSessionToken queries a different table entirely. Doubles as
// the first cut of spec's future "Employee" entity.
export const staffUsers = pgTable('staff_users', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  phone: text('phone'),
  // argon2id over a 4-6 digit PIN — same hashing choice as admin passwords
  // (decision #9's argon2id), just a much shorter secret. PIN-based rather
  // than email+password: a shared booth device favors quick entry over a
  // full login form, and a staff roster + PIN is the common POS pattern.
  pinHash: text('pin_hash').notNull(),
  role: staffRoleEnum('role').notNull().default('BOOTH_STAFF'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// Structurally identical to admin_sessions (same crypto primitives, now
// shared via lib/session.ts) but a genuinely separate table — a booth
// device's session can never be, or become, an admin_sessions row.
export const staffSessions = pgTable('staff_sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  staffUserId: uuid('staff_user_id')
    .notNull()
    .references(() => staffUsers.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
