import { inPinArea, type Pin } from '@fokak/shared';
import { pinAreaForGovernorate } from '../shipping/service.js';
import type { FastifyBaseLogger } from 'fastify';
import type { Db, Queryable } from '../../db/client.js';
import { AppError } from '../../lib/errors.js';
import { checkRateLimit, refundRateLimit } from '../../lib/rateLimit.js';
import { findOrCreateCustomerForSignIn, getCustomerIdByPhone } from '../customers/service.js';
import { getLatestCheckoutNameForCustomer, listOrderSummariesForCustomer } from '../orders/service.js';
import { getOtpDeliveryAdapter, OtpSendError, type OtpChannel } from './lib/delivery.js';
import {
  generateOtpCode,
  hashOtpCode,
  otpCodeMatches,
  otpExpiryFromNow,
  OTP_MAX_ATTEMPTS,
} from './lib/otp.js';
import {
  generateSessionToken,
  hashSessionToken,
  sessionExpiryFromNow,
  SESSION_SLIDE_AFTER_MS,
  SESSION_TTL_MS,
  type SessionTransport,
} from './lib/session.js';
import {
  clearDefaultAddresses,
  consumeOtpChallenge,
  countOtpChallengesFromIpSince,
  countOtpChallengesGloballySince,
  countOtpChallengesSince,
  deleteOtpChallengeById,
  deleteAddressById,
  extendCustomerSessionExpiry,
  findAccountByCustomerId,
  findActiveCustomerSessionWithAccount,
  findAddressById,
  findAddressesByAccountId,
  findLatestOpenOtpChallenge,
  claimOtpAttempt,
  insertAccount,
  insertAddress,
  insertCustomerSession,
  insertOtpChallenge,
  revokeCustomerSessionByTokenHash,
  updateAccountById,
  updateAddressById,
} from './repository.js';

export type AuthenticatedCustomer = {
  accountId: string;
  customerId: string;
  phone: string;
  displayName: string | null;
  locale: 'en' | 'ar';
};

// --- Abuse limits ---------------------------------------------------------
//
// POST /account/otp/request is the first public, unauthenticated endpoint in
// this system that costs real money per call once an SMS provider is wired
// up (docs/customer-accounts-plan.md §3.2). It gets its limits BEFORE it
// ships, not after the first bill.
//
// Four independent budgets, because each stops a different thing:
//  - per phone   — stops one number being spammed with codes (harassment,
//                  and the bill lands on us either way)
//  - per IP      — stops one machine walking the number space
//  - per device  — because a per-IP limit alone is nearly useless on mobile:
//                  a whole carrier NAT shares one address
//                  (docs/accounts-foundation-plan.md §3.3)
//  - global      — the backstop. If the other three are bypassed by a
//                  botnet, this is what stops the spend, and it is a
//                  deliberate choice to fail sign-in for everyone rather
//                  than keep paying.
const OTP_WINDOW_MS = 15 * 60 * 1000;
const OTP_MAX_PER_PHONE_WINDOW = 3;
const OTP_MAX_PER_IP_WINDOW = 10;
const OTP_MAX_PER_DEVICE_WINDOW = 5;

// The daily caps are counted IN THE DATABASE, not in the in-memory limiter:
// a cap that resets when the process restarts (or that only applies to one
// of several instances) is not a cap.
const OTP_DAY_MS = 24 * 60 * 60 * 1000;
const OTP_MAX_PER_PHONE_DAY = 8;
const OTP_MAX_GLOBAL_DAY = 500;
// One IP's DAILY allowance (owner, 2026-10-09): far below the site-wide 500, so a single source runs out of its own
// budget long before it can use up everyone's. Alongside the 15-minute burst, which stays.
const OTP_MAX_PER_IP_DAY = 25;

const VERIFY_WINDOW_MS = 15 * 60 * 1000;
const VERIFY_MAX_PER_PHONE_WINDOW = 10;
const VERIFY_MAX_PER_IP_WINDOW = 30;

export type RequestOtpInput = {
  phone: string;
  channel: OtpChannel;
  /** The customer's language — picks the WhatsApp template's language. */
  locale: 'en' | 'ar';
  deviceId: string | null;
  /** The raw address — used ONLY for the in-memory 15-minute burst, never stored. */
  ip: string;
  /** The salted hash of `ip` — what is stored and counted for the daily cap. */
  ipHash: string;
  logger: FastifyBaseLogger;
};

// ALWAYS resolves, whether or not this number has an account, and returns
// nothing about it. Anything else — a different status, a different message,
// a different response time bucket — turns this into an oracle for "does
// this person shop here", which is exactly the question a phone number
// should not answer to a stranger.
//
// It also resolves when a limit is hit. A caller learns only that they were
// heard. The 429 case is the one exception and it is unavoidable: an
// attacker can tell they are being throttled, but that leaks nothing about
// any particular number beyond the fact that they asked about it too often.
export async function requestOtp(db: Db, input: RequestOtpInput, secret: string): Promise<void> {
  const { phone, locale, deviceId, ip, ipHash, logger } = input;

  const withinBurst =
    checkRateLimit(`otp-request:phone:${phone}`, OTP_MAX_PER_PHONE_WINDOW, OTP_WINDOW_MS) &&
    checkRateLimit(`otp-request:ip:${ip}`, OTP_MAX_PER_IP_WINDOW, OTP_WINDOW_MS) &&
    (deviceId === null || checkRateLimit(`otp-request:device:${deviceId}`, OTP_MAX_PER_DEVICE_WINDOW, OTP_WINDOW_MS));
  if (!withinBurst) {
    throw new AppError(429, 'RATE_LIMITED', 'Too many code requests. Please try again later.');
  }

  const since = new Date(Date.now() - OTP_DAY_MS);
  const [todayForPhone, todayFromIp, todayGlobal] = await Promise.all([
    countOtpChallengesSince(db, phone, since),
    countOtpChallengesFromIpSince(db, ipHash, since),
    countOtpChallengesGloballySince(db, since),
  ]);
  if (todayForPhone >= OTP_MAX_PER_PHONE_DAY || todayFromIp >= OTP_MAX_PER_IP_DAY) {
    throw new AppError(429, 'RATE_LIMITED', 'Too many code requests. Please try again later.');
  }
  if (todayGlobal >= OTP_MAX_GLOBAL_DAY) {
    // THE CEILING NO LONGER LOCKS OUT REAL CUSTOMERS (owner, 2026-10-09). Hitting it used to refuse everyone for a
    // day — a scripted attack cost money AND blocked every customer. Now a number that has completed a sign-in before
    // (it has an account) still gets through, bounded by its own 8 a day; only numbers with no account are refused.
    // Those get exactly the ordinary throttle answer (owner's choice), so the refusal reads as "too many requests",
    // not "you have no account" — though while the ceiling is hit, a known number getting a code is itself a signal
    // (docs/open-items.md).
    const customerId = await getCustomerIdByPhone(db, phone);
    const known = customerId !== null && (await findAccountByCustomerId(db, customerId)) !== null;
    if (!known) {
      logger.error({ todayGlobal }, 'OTP global daily cap reached — codes refused for numbers without an account');
      throw new AppError(429, 'RATE_LIMITED', 'Too many code requests. Please try again later.');
    }
  }

  const code = generateOtpCode();
  const adapter = getOtpDeliveryAdapter(input.channel);
  const challenge = await insertOtpChallenge(db, {
    phone,
    codeHash: hashOtpCode(phone, code, secret),
    purpose: 'SIGN_IN',
    channel: adapter.channel,
    deviceId,
    ipHash,
    expiresAt: otpExpiryFromNow(),
  });

  // The ONLY place the code leaves this function. It is never returned, and
  // never logged outside the CONSOLE adapter's own deliberate line.
  //
  // A send failure is NEVER swallowed: it is rethrown as OtpSendError, which the route reports and
  // turns into a visible 502. The challenge just written is deleted (nobody received its code) — see the catch.
  try {
    await adapter.send({ phone, code, locale, logger });
  } catch (error) {
    // NOT SENT, SO IT NEVER EXISTED (review #2, 2026-10-07). Left in place, this undelivered challenge became the
    // newest open one and the code the customer actually held stopped working ("wrong code"); every failed send
    // also used up the daily caps, so a WhatsApp outage locked people out with nothing ever sent. The per-phone
    // burst is given back too; the per-IP and per-device bursts still count, so failed sends cannot be used to
    // hammer the provider.
    await deleteOtpChallengeById(db, challenge.id);
    refundRateLimit(`otp-request:phone:${phone}`);
    throw new OtpSendError(adapter.channel, error);
  }
}

export type VerifyOtpInput = {
  phone: string;
  code: string;
  ip: string;
  userAgent: string | null;
  kind: SessionTransport;
};

export async function verifyOtp(
  db: Db,
  input: VerifyOtpInput,
  secret: string,
  locale: 'en' | 'ar',
): Promise<{ customer: AuthenticatedCustomer; token: string; expiresAt: Date }> {
  const { phone, code, ip } = input;

  if (
    !checkRateLimit(`otp-verify:phone:${phone}`, VERIFY_MAX_PER_PHONE_WINDOW, VERIFY_WINDOW_MS) ||
    !checkRateLimit(`otp-verify:ip:${ip}`, VERIFY_MAX_PER_IP_WINDOW, VERIFY_WINDOW_MS)
  ) {
    throw new AppError(429, 'RATE_LIMITED', 'Too many attempts. Please try again later.');
  }

  const challenge = await findLatestOpenOtpChallenge(db, phone);
  // One message for "no code outstanding", "expired" and "wrong code": the
  // difference between them is not something a guesser gets to learn.
  if (!challenge) {
    throw new AppError(401, 'OTP_INVALID', 'That code is not valid. Request a new one.');
  }
  // The attempt is TAKEN before the code is compared — one conditional UPDATE (review #6) — so the 5-try limit holds
  // even for guesses sent in parallel. Outside the transaction below on purpose: a counted attempt must stay counted.
  const claim = await claimOtpAttempt(db, challenge.id, OTP_MAX_ATTEMPTS);
  if (claim === 'SPENT') {
    // Spent a moment ago — by this same person's other submission (a double tap). Not "too many attempts".
    throw new AppError(401, 'OTP_INVALID', 'That code is not valid. Request a new one.');
  }
  if (claim === 'EXHAUSTED') {
    throw new AppError(429, 'OTP_TOO_MANY_ATTEMPTS', 'Too many attempts. Request a new code.');
  }
  if (!otpCodeMatches(phone, code, secret, challenge.codeHash)) {
    throw new AppError(401, 'OTP_INVALID', 'That code is not valid. Request a new one.');
  }

  // EVERYTHING A SUCCESSFUL SIGN-IN WRITES IS ONE TRANSACTION (owner, 2026-10-06): spending the code, the customers
  // row, the account, the session and the account update land together or not at all. They used to be separate
  // writes, so a failure part-way left a spent code with no session (the customer had to ask for a new one), or an
  // account with no session. The wrong-code branch above is deliberately NOT inside it: it counts the attempt and
  // then throws, and a rollback would un-count it — quietly lifting the 5-attempt limit.
  const outcome = await db.transaction(async (tx) => {
    if (!(await consumeOtpChallenge(tx, challenge.id))) {
      // Someone else spent this code a moment ago (the same correct code submitted twice at once).
      throw new AppError(401, 'OTP_INVALID', 'That code is not valid. Request a new one.');
    }

    const customerId = await findOrCreateCustomerForSignIn(tx, phone);
    let account = await findAccountByCustomerId(tx, customerId);
    if (!account) {
      // First sign-in. The account is created ON TOP OF the existing customers
      // row, so every past guest order on this phone is already attached and
      // shows up immediately — no backfill, and not one orders row is touched
      // (decision #8).
      const displayName = await getLatestCheckoutNameForCustomer(tx, customerId);
      account = await insertAccount(tx, { customerId, displayName, locale });
    }
    // A DISABLED ACCOUNT: refused AFTER this transaction commits, not inside it (review #9, 2026-10-07). Thrown
    // here, the rollback un-spent the code it had just used, so the same code could be replayed again and again
    // until it expired. Returning instead lets the commit keep it spent.
    if (!account.isActive) return { disabled: true as const };

    const token = generateSessionToken();
    const expiresAt = sessionExpiryFromNow();
    await insertCustomerSession(tx, {
      accountId: account.id,
      tokenHash: hashSessionToken(token, secret),
      kind: input.kind,
      userAgent: input.userAgent,
      expiresAt,
    });
    await updateAccountById(tx, account.id, { lastSignedInAt: new Date(), locale });

    return {
      disabled: false as const,
      customer: {
        accountId: account.id,
        customerId,
        phone,
        displayName: account.displayName,
        locale,
      },
      token,
      expiresAt,
    };
  });
  if (outcome.disabled) {
    throw new AppError(403, 'ACCOUNT_DISABLED', 'This account is not available. Please contact us.');
  }
  const { disabled: _disabled, ...signedIn } = outcome;
  return signedIn;
}

// One verification path for both transports (accounts/lib/session.ts): the
// caller has already decided where the token came from, and this does not
// care.
export async function verifyCustomerSessionToken(
  db: Queryable,
  token: string,
  secret: string,
): Promise<AuthenticatedCustomer | null> {
  const row = await findActiveCustomerSessionWithAccount(db, hashSessionToken(token, secret));
  if (!row) return null;

  // Sliding expiry, with a floor so this is not an UPDATE per request.
  const remaining = row.session.expiresAt.getTime() - Date.now();
  if (SESSION_TTL_MS - remaining > SESSION_SLIDE_AFTER_MS) {
    await extendCustomerSessionExpiry(db, row.session.id, sessionExpiryFromNow());
  }

  return {
    accountId: row.account.id,
    customerId: row.account.customerId,
    phone: row.customer.phone ?? '',
    displayName: row.account.displayName,
    locale: row.account.locale,
  };
}

export async function signOutCustomer(db: Queryable, token: string, secret: string): Promise<void> {
  await revokeCustomerSessionByTokenHash(db, hashSessionToken(token, secret));
}

// --- Read side ------------------------------------------------------------

function serializeAddress(row: Awaited<ReturnType<typeof insertAddress>>) {
  return {
    id: row.id,
    label: row.label,
    addressLine: row.addressLine,
    governorate: row.governorate,
    city: row.city,
    pin: row.latitude !== null && row.longitude !== null ? { latitude: Number(row.latitude), longitude: Number(row.longitude) } : null,
    isDefault: row.isDefault,
  };
}

export async function getAccountOverview(db: Db, customer: AuthenticatedCustomer) {
  const addresses = await findAddressesByAccountId(db, customer.accountId);
  return {
    accountId: customer.accountId,
    phone: customer.phone,
    displayName: customer.displayName,
    locale: customer.locale,
    // An honest empty, not a fabricated default: a new account genuinely
    // has no saved address and the page says so.
    defaultAddress: addresses.find((row) => row.isDefault) ? serializeAddress(addresses.find((row) => row.isDefault)!) : null,
    addressCount: addresses.length,
  };
}

export async function listAccountOrders(db: Db, customer: AuthenticatedCustomer) {
  return listOrderSummariesForCustomer(db, customer.customerId);
}

export async function listAccountAddresses(db: Db, customer: AuthenticatedCustomer) {
  const rows = await findAddressesByAccountId(db, customer.accountId);
  return rows.map(serializeAddress);
}

export type AddressInput = {
  label: string | null;
  addressLine: string;
  governorate: string;
  city: string | null;
  isDefault: boolean;
  /** The map pin the customer dropped — optional, only where that governorate has a pin box (lib/location.ts). */
  pin: Pin | null;
};

/** A pin is stored only inside the box of the address's own governorate (pinAreaForGovernorate — the rule checkout
 *  uses too); a governorate with no box stores none. */
async function pinColumns(db: Queryable, pin: Pin | null, governorate: string) {
  if (!pin) return { latitude: null, longitude: null };
  const area = await pinAreaForGovernorate(db, governorate);
  if (!area) throw new AppError(400, 'PIN_NOT_OFFERED', `A map pin is not offered for ${governorate}`);
  if (!inPinArea(pin, area)) throw new AppError(400, 'PIN_OUTSIDE_AREA', `The pin is outside ${governorate}`);
  return { latitude: pin.latitude, longitude: pin.longitude };
}

export async function createAccountAddress(db: Db, customer: AuthenticatedCustomer, input: AddressInput) {
  return db.transaction(async (tx) => {
    const existing = await findAddressesByAccountId(tx, customer.accountId);
    // The first saved address is the default whether or not they said so —
    // otherwise checkout has a saved address it will not prefill.
    const isDefault = input.isDefault || existing.length === 0;
    if (isDefault) await clearDefaultAddresses(tx, customer.accountId);
    const { pin, ...fields } = input;
    const row = await insertAddress(tx, { ...fields, ...(await pinColumns(tx, pin, fields.governorate)), accountId: customer.accountId, isDefault });
    return serializeAddress(row);
  });
}

// Ownership is checked against the SESSION's account, never against an id
// in the request body. An address id is a uuid, but "unguessable" is not
// authorisation.
async function requireOwnAddress(db: Queryable, customer: AuthenticatedCustomer, id: string) {
  const row = await findAddressById(db, id);
  if (!row || row.accountId !== customer.accountId) {
    throw new AppError(404, 'ADDRESS_NOT_FOUND', 'Address not found');
  }
  return row;
}

export async function updateAccountAddress(
  db: Db,
  customer: AuthenticatedCustomer,
  id: string,
  input: Partial<AddressInput>,
) {
  const existing = await requireOwnAddress(db, customer, id);
  const { pin, ...fields } = input;
  // The pin follows the governorate the address will have AFTER this update: a pin outside that governorate's box is
  // refused, and moving an address so that its old pin no longer fits clears it (a Giza point on a Cairo address is wrong).
  const governorate = fields.governorate ?? existing.governorate;
  let pinChange: { latitude: number | null; longitude: number | null } | Record<string, never> = {};
  if (pin !== undefined) {
    pinChange = await pinColumns(db, pin, governorate);
  } else if (existing.latitude !== null && existing.longitude !== null) {
    const area = await pinAreaForGovernorate(db, governorate);
    const kept = { latitude: Number(existing.latitude), longitude: Number(existing.longitude) };
    if (!area || !inPinArea(kept, area)) pinChange = { latitude: null, longitude: null };
  }
  return db.transaction(async (tx) => {
    if (fields.isDefault === true) await clearDefaultAddresses(tx, customer.accountId, id);
    const row = await updateAddressById(tx, id, { ...fields, ...pinChange });
    if (!row) throw new AppError(404, 'ADDRESS_NOT_FOUND', 'Address not found');
    return serializeAddress(row);
  });
}

export async function deleteAccountAddress(db: Db, customer: AuthenticatedCustomer, id: string) {
  const row = await requireOwnAddress(db, customer, id);
  await db.transaction(async (tx) => {
    await deleteAddressById(tx, id);
    if (row.isDefault) {
      // Promote the next one, so an account with saved addresses always has
      // a default for checkout to prefill.
      const remaining = await findAddressesByAccountId(tx, customer.accountId);
      const next = remaining[0];
      if (next) await updateAddressById(tx, next.id, { isDefault: true });
    }
  });
}
