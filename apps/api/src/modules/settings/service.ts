import { realSettingOrNull, settingValueProblem } from '@fokak/shared';
import { INSTAPAY_HANDLE_SETTING_KEY } from '../payments/adapters/instapayManual.js';
import { otpDeliveryWorks } from '../accounts/lib/delivery.js';
import type { LegalPage, LegalPageId, PublicSettings } from '@fokak/shared';
import type { Db, Queryable } from '../../db/client.js';
import { AppError } from '../../lib/errors.js';
import { deleteSettingByKey, findAllSettings, findSettingByKey, upsertSetting } from './repository.js';

// The settings keys backing GET /settings/public — the whitelist of what's
// safe to expose without admin auth. Exported so db/seed.ts seeds the exact
// same key strings this module reads, rather than two hand-maintained
// copies drifting apart. See the project's design notes §5's "Settings keys" table for what
// each one means.
export const PUBLIC_SETTING_KEYS = {
  storeOpen: 'store.open',
  storeClosedMessageEn: 'store.closedMessageEn',
  storeClosedMessageAr: 'store.closedMessageAr',
  storeHoursEn: 'store.hoursEn',
  storeHoursAr: 'store.hoursAr',
  whatsappNumber: 'contact.whatsapp',
  minOrderMinor: 'checkout.minOrderMinor',
} as const;

// `satisfies` (not `: Record<...>`) so property access below stays a plain
// literal-object lookup, not an index-signature one — with
// noUncheckedIndexedAccess on, a Record<K, V>-typed value would make every
// `.terms`/`[page]` access come back possibly-undefined even though the
// key set is exhaustively known at compile time.
export const LEGAL_PAGE_KEYS = {
  terms: { en: 'legal.terms.en', ar: 'legal.terms.ar' },
  refund: { en: 'legal.refund.en', ar: 'legal.refund.ar' },
  privacy: { en: 'legal.privacy.en', ar: 'legal.privacy.ar' },
  delivery: { en: 'legal.delivery.en', ar: 'legal.delivery.ar' },
} satisfies Record<LegalPageId, { en: string; ar: string }>;

function asBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function asInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) ? value : null;
}

async function readSettingsByKey(db: Queryable): Promise<Map<string, unknown>> {
  const rows = await findAllSettings(db);
  return new Map(rows.map((row) => [row.key, row.value]));
}

/** The subset order creation gates on. Its own function because an order must not depend on the
    public VIEW MODEL — `getPublicSettings` has since grown a field (`accountsAvailable`) that is not
    a settings row at all and that checkout has no business reading. */
export type StoreGate = Pick<PublicSettings, 'storeOpen' | 'storeClosedMessageEn' | 'storeClosedMessageAr' | 'minOrderMinor'>;

// Every customer-facing TEXT goes through realSettingOrNull: a value still holding its seeded placeholder
// ("PLACEHOLDER — …", "نص مؤقت — …", the dummy +201000000000) is returned as unset, so the storefront omits
// the line rather than showing it (packages/shared/src/lib/placeholders.ts).
function buildStoreGate(byKey: Map<string, unknown>): StoreGate {
  return {
    storeOpen: asBoolean(byKey.get(PUBLIC_SETTING_KEYS.storeOpen), true),
    storeClosedMessageEn: realSettingOrNull(byKey.get(PUBLIC_SETTING_KEYS.storeClosedMessageEn)) ?? '',
    storeClosedMessageAr: realSettingOrNull(byKey.get(PUBLIC_SETTING_KEYS.storeClosedMessageAr)) ?? '',
    minOrderMinor: asInt(byKey.get(PUBLIC_SETTING_KEYS.minOrderMinor)),
  };
}

export async function getStoreGate(db: Queryable): Promise<StoreGate> {
  return buildStoreGate(await readSettingsByKey(db));
}

// Unauthenticated — every value here is safe (and intended) to be public.
// Missing keys fall back to sane defaults (store open, no minimum, no
// hours/contact shown) rather than erroring, so an unseeded environment
// degrades gracefully instead of breaking the storefront.
export async function getPublicSettings(
  db: Queryable,
  isProduction: boolean,
  otpSignInEnabled: boolean,
): Promise<PublicSettings> {
  const byKey = await readSettingsByKey(db);
  return {
    ...buildStoreGate(byKey),
    storeHoursEn: realSettingOrNull(byKey.get(PUBLIC_SETTING_KEYS.storeHoursEn)),
    storeHoursAr: realSettingOrNull(byKey.get(PUBLIC_SETTING_KEYS.storeHoursAr)),
    whatsappNumber: realSettingOrNull(byKey.get(PUBLIC_SETTING_KEYS.whatsappNumber)),
    instapayAvailable: realSettingOrNull(byKey.get(INSTAPAY_HANDLE_SETTING_KEY)) !== null,
    // Not a settings row: it is derived from which OTP delivery adapter is registered, so there is
    // nothing for an admin to forget to flip. The same predicate guards POST /account/otp/request.
    accountsAvailable: otpDeliveryWorks(isProduction, otpSignInEnabled),
  };
}

// Unauthenticated. Missing content (nothing seeded/edited yet) returns
// empty strings rather than 404 — a legal page always exists conceptually,
// it just might not have real copy yet.
export async function getLegalPage(db: Queryable, page: LegalPageId): Promise<LegalPage> {
  const keys = LEGAL_PAGE_KEYS[page];
  const [enRow, arRow] = await Promise.all([findSettingByKey(db, keys.en), findSettingByKey(db, keys.ar)]);
  return {
    page,
    // The seeded "PLACEHOLDER — not reviewed" text reads as no copy at all (the pages are unrouted, but the
    // endpoint is public).
    contentEn: realSettingOrNull(enRow?.value) ?? '',
    contentAr: realSettingOrNull(arRow?.value) ?? '',
  };
}

function serialize(row: { key: string; value: unknown; updatedAt: Date }) {
  return { ...row, updatedAt: row.updatedAt.toISOString() };
}

export async function listSettings(db: Queryable) {
  const rows = await findAllSettings(db);
  return rows.map(serialize);
}

export async function getSetting(db: Queryable, key: string) {
  const row = await findSettingByKey(db, key);
  if (!row) throw new AppError(404, 'SETTING_NOT_FOUND', 'Setting not found');
  return serialize(row);
}

export async function upsertSettingAdmin(db: Queryable, key: string, value: unknown) {
  // A known key must hold its kind (text, yes/no, number) — the same table the admin form parses with.
  const problem = settingValueProblem(key, value);
  if (problem) throw new AppError(400, 'INVALID_SETTING_VALUE', problem);
  const row = await upsertSetting(db, key, value);
  return serialize(row);
}

// SEVERAL SETTINGS, ALL OR NOTHING (owner, 2026-10-09). The Break-Even Calculator saves five assumptions together; it
// used to send five separate writes at once, so one refused value left the other four saved — a half-updated plan.
// Every value is checked first (each refusal named, in plain words); only if all pass are they written, in ONE
// transaction. A null value means "not set" and REMOVES that key (the column cannot hold NULL; a missing row is how
// every reader already spells "not set" — found in the browser 2026-10-09, when an empty calculator field 500'd).
export async function upsertSettingsAdmin(db: Db, values: Record<string, unknown>) {
  const problems = Object.entries(values)
    .map(([key, value]) => settingValueProblem(key, value))
    .filter((problem): problem is string => problem !== null);
  if (problems.length > 0) {
    throw new AppError(400, 'INVALID_SETTING_VALUE', `Nothing was saved. ${problems.join(' ')}`, problems.map((message) => ({ message })));
  }
  const rows = await db.transaction(async (tx) => {
    const saved = [];
    for (const [key, value] of Object.entries(values)) {
      if (value === null) await deleteSettingByKey(tx, key);
      else saved.push(await upsertSetting(tx, key, value));
    }
    return saved;
  });
  return rows.map(serialize);
}

export async function deleteSettingAdmin(db: Queryable, key: string) {
  const deleted = await deleteSettingByKey(db, key);
  if (!deleted) throw new AppError(404, 'SETTING_NOT_FOUND', 'Setting not found');
}
