import { and, desc, eq, gt, isNull, lt, sql } from 'drizzle-orm';
import type { Queryable } from '../../db/client.js';
import {
  customerAccounts,
  customerAddresses,
  customerSessions,
  customers,
  otpChallenges,
} from '../../db/schema/index.js';

// --- accounts ---

export async function findAccountByCustomerId(db: Queryable, customerId: string) {
  const [row] = await db
    .select()
    .from(customerAccounts)
    .where(eq(customerAccounts.customerId, customerId))
    .limit(1);
  return row ?? null;
}

export async function insertAccount(db: Queryable, values: typeof customerAccounts.$inferInsert) {
  const [row] = await db.insert(customerAccounts).values(values).returning();
  if (!row) throw new Error('Failed to insert customer account');
  return row;
}

export async function updateAccountById(
  db: Queryable,
  id: string,
  values: Partial<typeof customerAccounts.$inferInsert>,
) {
  const [row] = await db
    .update(customerAccounts)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(customerAccounts.id, id))
    .returning();
  return row ?? null;
}

// --- sessions ---

export async function insertCustomerSession(db: Queryable, values: typeof customerSessions.$inferInsert) {
  const [row] = await db.insert(customerSessions).values(values).returning();
  if (!row) throw new Error('Failed to insert customer session');
  return row;
}

// One query, one transport-agnostic answer: a token is valid if the session
// exists, has not expired, has not been revoked, and its account is active.
// The cookie and bearer paths both land here (accounts/lib/session.ts).
export async function findActiveCustomerSessionWithAccount(db: Queryable, tokenHash: string) {
  const [row] = await db
    .select({ session: customerSessions, account: customerAccounts, customer: customers })
    .from(customerSessions)
    .innerJoin(customerAccounts, eq(customerSessions.accountId, customerAccounts.id))
    .innerJoin(customers, eq(customerAccounts.customerId, customers.id))
    .where(
      and(
        eq(customerSessions.tokenHash, tokenHash),
        isNull(customerSessions.revokedAt),
        gt(customerSessions.expiresAt, new Date()),
        eq(customerAccounts.isActive, true),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function revokeCustomerSessionByTokenHash(db: Queryable, tokenHash: string) {
  await db
    .update(customerSessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(customerSessions.tokenHash, tokenHash), isNull(customerSessions.revokedAt)));
}

export async function extendCustomerSessionExpiry(db: Queryable, id: string, expiresAt: Date) {
  await db.update(customerSessions).set({ expiresAt }).where(eq(customerSessions.id, id));
}

// --- OTP challenges ---

export async function insertOtpChallenge(db: Queryable, values: typeof otpChallenges.$inferInsert) {
  const [row] = await db.insert(otpChallenges).values(values).returning();
  if (!row) throw new Error('Failed to insert OTP challenge');
  return row;
}

// RETENTION (owner, 2026-10-09): a challenge row — a phone number and the salted hash of an IP — is needed for at most
// 24 hours of counting (the per-phone, per-IP and site-wide daily caps), so it is deleted at 48. Returns how many.
export async function countOtpChallengesOlderThan(db: Queryable, cutoff: Date): Promise<number> {
  const [row] = await db.select({ count: sql<number>`count(*)::int` }).from(otpChallenges).where(lt(otpChallenges.createdAt, cutoff));
  return row?.count ?? 0;
}

export async function deleteOtpChallengesOlderThan(db: Queryable, cutoff: Date): Promise<number> {
  const rows = await db.delete(otpChallenges).where(lt(otpChallenges.createdAt, cutoff)).returning({ id: otpChallenges.id });
  return rows.length;
}

// A challenge whose code was never delivered (review #2): removed so it is not "the newest open challenge" — which
// would make the code the customer DOES hold stop working — and does not count toward the daily caps.
export async function deleteOtpChallengeById(db: Queryable, id: string): Promise<void> {
  await db.delete(otpChallenges).where(eq(otpChallenges.id, id));
}

// The newest unconsumed, unexpired challenge for this phone. Requesting a
// new code does not invalidate the old one in the database; this ordering
// is what makes the newest the one that works, which is what a customer who
// tapped "resend" expects.
export async function findLatestOpenOtpChallenge(db: Queryable, phone: string) {
  const [row] = await db
    .select()
    .from(otpChallenges)
    .where(
      and(
        eq(otpChallenges.phone, phone),
        isNull(otpChallenges.consumedAt),
        gt(otpChallenges.expiresAt, new Date()),
      ),
    )
    .orderBy(desc(otpChallenges.createdAt))
    .limit(1);
  return row ?? null;
}

// TAKES ONE ATTEMPT, OR REFUSES (review #6, 2026-10-07): one conditional UPDATE, so the database itself enforces the
// limit however many guesses arrive at once. The old read-then-increment let parallel guesses all read attemptCount
// 0 and all be compared — up to 10 per code (the per-phone verify limit) instead of `max`.
//
// WHY IT WAS REFUSED (review, 2026-10-09): 'SPENT' when the code was used in the meantime — the same correct code
// submitted twice, the first finishing before the second got here — so the caller answers "not valid", not "too many
// attempts". Read only after a refusal; the limit itself is still the one UPDATE above.
export type OtpAttemptClaim = 'CLAIMED' | 'SPENT' | 'EXHAUSTED';
export async function claimOtpAttempt(db: Queryable, id: string, max: number): Promise<OtpAttemptClaim> {
  const rows = await db
    .update(otpChallenges)
    .set({ attemptCount: sql`${otpChallenges.attemptCount} + 1` })
    .where(and(eq(otpChallenges.id, id), lt(otpChallenges.attemptCount, max), isNull(otpChallenges.consumedAt)))
    .returning({ id: otpChallenges.id });
  if (rows.length > 0) return 'CLAIMED';
  const [row] = await db.select({ consumedAt: otpChallenges.consumedAt }).from(otpChallenges).where(eq(otpChallenges.id, id));
  return row?.consumedAt ? 'SPENT' : 'EXHAUSTED';
}


// Spends the code ONLY if it is still unspent, and says whether it did (2026-10-06). It used to update
// unconditionally, so two sign-ins with the same correct code at the same moment both succeeded — two sessions from
// one single-use code. With the condition, the second finds nothing to spend and is refused.
export async function consumeOtpChallenge(db: Queryable, id: string): Promise<boolean> {
  const rows = await db
    .update(otpChallenges)
    .set({ consumedAt: new Date() })
    .where(and(eq(otpChallenges.id, id), isNull(otpChallenges.consumedAt)))
    .returning({ id: otpChallenges.id });
  return rows.length > 0;
}

// Backs the hard daily cap per number. Counted from the table rather than
// the in-memory limiter because a cap that resets when the process restarts
// is not a cap — and this is the endpoint that costs real money per call.
export async function countOtpChallengesSince(db: Queryable, phone: string, since: Date) {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(otpChallenges)
    .where(and(eq(otpChallenges.phone, phone), gt(otpChallenges.createdAt, since)));
  return row?.count ?? 0;
}

// Codes requested from one IP since `since` — the per-IP DAILY cap (migration 0017), counted by the IP's salted hash
// (never the address). In the database, so a deploy or restart never resets it.
export async function countOtpChallengesFromIpSince(db: Queryable, ipHash: string, since: Date) {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(otpChallenges)
    .where(and(eq(otpChallenges.ipHash, ipHash), gt(otpChallenges.createdAt, since)));
  return row?.count ?? 0;
}

export async function countOtpChallengesGloballySince(db: Queryable, since: Date) {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(otpChallenges)
    .where(gt(otpChallenges.createdAt, since));
  return row?.count ?? 0;
}

// --- saved addresses ---

export async function findAddressesByAccountId(db: Queryable, accountId: string) {
  return db
    .select()
    .from(customerAddresses)
    .where(eq(customerAddresses.accountId, accountId))
    .orderBy(desc(customerAddresses.isDefault), desc(customerAddresses.createdAt));
}

export async function findAddressById(db: Queryable, id: string) {
  const [row] = await db.select().from(customerAddresses).where(eq(customerAddresses.id, id)).limit(1);
  return row ?? null;
}

export async function insertAddress(db: Queryable, values: typeof customerAddresses.$inferInsert) {
  const [row] = await db.insert(customerAddresses).values(values).returning();
  if (!row) throw new Error('Failed to insert customer address');
  return row;
}

export async function updateAddressById(
  db: Queryable,
  id: string,
  values: Partial<typeof customerAddresses.$inferInsert>,
) {
  const [row] = await db
    .update(customerAddresses)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(customerAddresses.id, id))
    .returning();
  return row ?? null;
}

export async function deleteAddressById(db: Queryable, id: string) {
  await db.delete(customerAddresses).where(eq(customerAddresses.id, id));
}

// Exactly one default per account. Called inside the same transaction as
// the insert/update that sets one.
export async function clearDefaultAddresses(db: Queryable, accountId: string, exceptId?: string) {
  await db
    .update(customerAddresses)
    .set({ isDefault: false, updatedAt: new Date() })
    .where(
      exceptId
        ? and(eq(customerAddresses.accountId, accountId), sql`${customerAddresses.id} <> ${exceptId}`)
        : eq(customerAddresses.accountId, accountId),
    );
}
