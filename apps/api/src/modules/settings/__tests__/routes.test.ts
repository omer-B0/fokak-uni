import type { FastifyInstance } from 'fastify';
import argon2 from 'argon2';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';
import { adminUsers, settings } from '../../../db/schema/index.js';
import { LEGAL_PAGE_KEYS, PUBLIC_SETTING_KEYS } from '../service.js';

function extractCookie(setCookieHeader: string | string[] | undefined): string {
  const header = Array.isArray(setCookieHeader) ? setCookieHeader[0] : setCookieHeader;
  if (!header) throw new Error('No Set-Cookie header present');
  return header.split(';')[0] ?? '';
}

describe('admin settings routes', () => {
  let app: FastifyInstance;
  const suffix = Date.now();
  const staffEmail = `settings-staff-test-${suffix}@fokak.com`;
  const ownerEmail = `settings-owner-test-${suffix}@fokak.com`;
  const password = 'yet-another-final-horse';
  const settingKey = `test.setting.${suffix}`;
  let staffId: string;
  let ownerId: string;
  let staffCookie: string;
  let ownerCookie: string;

  beforeAll(async () => {
    const env = loadEnv();
    app = await buildApp(env);

    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    const [staff] = await app.db
      .insert(adminUsers)
      .values({ name: 'Settings Staff', email: staffEmail, passwordHash, role: 'STAFF' })
      .returning();
    const [owner] = await app.db
      .insert(adminUsers)
      .values({ name: 'Settings Owner', email: ownerEmail, passwordHash, role: 'OWNER' })
      .returning();
    if (!staff || !owner) throw new Error('Failed to insert fixture admins');
    staffId = staff.id;
    ownerId = owner.id;

    const staffLogin = await app.inject({
      method: 'POST',
      url: '/admin/login',
      payload: { email: staffEmail, password },
    });
    staffCookie = extractCookie(staffLogin.headers['set-cookie']);

    const ownerLogin = await app.inject({
      method: 'POST',
      url: '/admin/login',
      payload: { email: ownerEmail, password },
    });
    ownerCookie = extractCookie(ownerLogin.headers['set-cookie']);
  });

  afterAll(async () => {
    await app.db.delete(settings).where(eq(settings.key, settingKey));
    await app.db.delete(adminUsers).where(eq(adminUsers.id, staffId));
    await app.db.delete(adminUsers).where(eq(adminUsers.id, ownerId));
    await app.close();
  });

  it('rejects a STAFF admin — settings are OWNER-only', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/admin/settings',
      headers: { cookie: staffCookie },
    });
    expect(response.statusCode).toBe(403);
  });

  it('allows an OWNER admin to upsert, read, and delete a setting', async () => {
    const upserted = await app.inject({
      method: 'PUT',
      url: `/admin/settings/${settingKey}`,
      headers: { cookie: ownerCookie },
      payload: { value: { handle: '@fokak' } },
    });
    expect(upserted.statusCode).toBe(200);
    expect(upserted.json().value).toEqual({ handle: '@fokak' });

    const listed = await app.inject({
      method: 'GET',
      url: '/admin/settings',
      headers: { cookie: ownerCookie },
    });
    expect(listed.json().items.some((item: { key: string }) => item.key === settingKey)).toBe(true);

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/admin/settings/${settingKey}`,
      headers: { cookie: ownerCookie },
    });
    expect(deleted.statusCode).toBe(204);
  });

  // Owner, 2026-10-05: plain values in the form — and a KNOWN key must hold its kind, whoever sends it.
  it('refuses a known key with the wrong kind of value, in plain language, and accepts the right kind', async () => {
    const key = 'planning.operatingHoursPerDay'; // not seeded and read only by the break-even calculator
    const wrong = await app.inject({ method: 'PUT', url: `/admin/settings/${key}`, headers: { cookie: ownerCookie }, payload: { value: 'ten' } });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json().error).toMatchObject({ code: 'INVALID_SETTING_VALUE', message: `${key} must be a number.` });

    const flag = await app.inject({ method: 'PUT', url: '/admin/settings/store.open', headers: { cookie: ownerCookie }, payload: { value: 'yes' } });
    expect(flag.statusCode).toBe(400);
    expect(flag.json().error.message).toMatch(/yes or no/);

    const right = await app.inject({ method: 'PUT', url: `/admin/settings/${key}`, headers: { cookie: ownerCookie }, payload: { value: 7.5 } });
    expect(right.statusCode).toBe(200);
    expect(right.json().value).toBe(7.5);
    await app.inject({ method: 'DELETE', url: `/admin/settings/${key}`, headers: { cookie: ownerCookie } });
  });

  // Owner, 2026-10-09: the Break-Even Calculator's five assumptions save ALL OR NOTHING. They used to be five separate
  // writes, so one refused value left the other four saved.
  describe('PUT /admin/settings (several at once)', () => {
    const KEYS = [
      'planning.fixedOpexMinor',
      'planning.boothRentMinor',
      'planning.operatingDaysPerMonth',
      'planning.operatingHoursPerDay',
      'planning.avgOrderValueMinor',
    ];
    let before: Array<{ key: string; value: unknown; updatedAt: Date }> = [];
    const stored = async () =>
      Object.fromEntries((await app.db.select().from(settings).where(inArray(settings.key, KEYS))).map((row) => [row.key, row.value]));
    const put = (cookie: string, values: Record<string, unknown>) =>
      app.inject({ method: 'PUT', url: '/admin/settings', headers: { cookie }, payload: { values } });

    beforeAll(async () => {
      before = await app.db.select().from(settings).where(inArray(settings.key, KEYS));
      await app.db.delete(settings).where(inArray(settings.key, KEYS));
    });
    afterAll(async () => {
      await app.db.delete(settings).where(inArray(settings.key, KEYS));
      if (before.length) await app.db.insert(settings).values(before);
    });

    it('one refused value saves NOTHING, and the refusal names the key and the reason', async () => {
      const response = await put(ownerCookie, {
        'planning.fixedOpexMinor': 3_000_000,
        'planning.boothRentMinor': 500_000,
        'planning.operatingDaysPerMonth': 26,
        'planning.operatingHoursPerDay': 'ten',
        'planning.avgOrderValueMinor': 4550,
      });
      expect(response.statusCode).toBe(400);
      expect(response.json().error.code).toBe('INVALID_SETTING_VALUE');
      expect(response.json().error.message).toMatch(/^Nothing was saved\. planning\.operatingHoursPerDay must be a number\./);
      expect(await stored()).toEqual({});
    });

    it('all valid: every one is saved', async () => {
      const values = {
        'planning.fixedOpexMinor': 3_000_000,
        'planning.boothRentMinor': 500_000,
        'planning.operatingDaysPerMonth': 26,
        'planning.operatingHoursPerDay': 7.5,
        'planning.avgOrderValueMinor': 4550,
      };
      const response = await put(ownerCookie, values);
      expect(response.statusCode).toBe(200);
      expect(response.json().items).toHaveLength(5);
      expect(await stored()).toEqual(values);
    });

    it('an empty field (null) removes that key — "not set" — and the rest still save', async () => {
      await put(ownerCookie, { 'planning.boothRentMinor': 500_000, 'planning.operatingDaysPerMonth': 26 });
      const response = await put(ownerCookie, { 'planning.boothRentMinor': null, 'planning.operatingDaysPerMonth': 22 });
      expect(response.statusCode).toBe(200);
      const now = await stored();
      expect(now).not.toHaveProperty('planning.boothRentMinor');
      expect(now['planning.operatingDaysPerMonth']).toBe(22);
    });

    it('is owner-only', async () => {
      expect((await put(staffCookie, { 'planning.operatingDaysPerMonth': 20 })).statusCode).toBe(403);
      expect((await stored())['planning.operatingDaysPerMonth']).not.toBe(20);
    });
  });
});

describe('public settings and legal routes', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    const env = loadEnv();
    app = await buildApp(env);
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /settings/public requires no auth and returns sane defaults when unset', async () => {
    const response = await app.inject({ method: 'GET', url: '/settings/public' });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(typeof body.storeOpen).toBe('boolean');
    expect(body).toHaveProperty('storeClosedMessageEn');
    expect(body).toHaveProperty('storeClosedMessageAr');
    expect(body).toHaveProperty('storeHoursEn');
    expect(body).toHaveProperty('storeHoursAr');
    expect(body).toHaveProperty('whatsappNumber');
    expect(body).toHaveProperty('minOrderMinor');
  });

  it('GET /legal/:page requires no auth and returns empty content when unseeded', async () => {
    const response = await app.inject({ method: 'GET', url: '/legal/terms' });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.page).toBe('terms');
    expect(typeof body.contentEn).toBe('string');
    expect(typeof body.contentAr).toBe('string');
  });

  it('GET /legal/:page rejects an unknown page id', async () => {
    const response = await app.inject({ method: 'GET', url: '/legal/not-a-real-page' });
    expect(response.statusCode).toBe(400);
  });
});

// THE PLACEHOLDER RULE (2026-09-28), with the placeholders PRESENT: exactly what the seed writes, and what
// production holds today. A customer-facing setting still holding its stand-in is returned as unset, so the
// storefront omits the line ("Store hours: PLACEHOLDER — …" sat at the top of every checkout).
describe('placeholder settings are never shown to a customer', () => {
  let app: FastifyInstance;
  const SEEDED: Record<string, string> = {
    [PUBLIC_SETTING_KEYS.storeHoursEn]: 'PLACEHOLDER — Daily, 10am – 10pm',
    [PUBLIC_SETTING_KEYS.storeHoursAr]: 'نص مؤقت — يوميًا، من ١٠ صباحًا لـ ١٠ مساءً',
    [PUBLIC_SETTING_KEYS.whatsappNumber]: '+201000000000',
    [PUBLIC_SETTING_KEYS.storeClosedMessageEn]: '   ',
    [LEGAL_PAGE_KEYS.terms.en]: 'PLACEHOLDER — this page has not been reviewed by FOKAK or written by a legal professional yet.',
    [LEGAL_PAGE_KEYS.terms.ar]: 'نص مؤقت — الصفحة دي لسه ما اتراجعتش من فكَّك أو من محامي.',
  };
  let saved: Array<{ key: string; value: unknown }> = [];

  const put = async (values: Record<string, unknown>) => {
    for (const [key, value] of Object.entries(values)) {
      await app.db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } });
    }
  };

  beforeAll(async () => {
    app = await buildApp(loadEnv());
    saved = await app.db.select({ key: settings.key, value: settings.value }).from(settings).where(inArray(settings.key, Object.keys(SEEDED)));
  });

  afterAll(async () => {
    // Put back exactly what was there, and remove what was not.
    await app.db.delete(settings).where(inArray(settings.key, Object.keys(SEEDED)));
    for (const row of saved) await app.db.insert(settings).values(row);
    await app.close();
  });

  it('omits store hours, WhatsApp and an empty closed message while they hold their placeholders', async () => {
    await put(SEEDED);
    const body = (await app.inject({ method: 'GET', url: '/settings/public' })).json();
    expect(body.storeHoursEn).toBeNull();
    expect(body.storeHoursAr).toBeNull();
    expect(body.whatsappNumber).toBeNull();
    expect(body.storeClosedMessageEn).toBe('');
  });

  it('returns no legal copy while it is the placeholder', async () => {
    await put(SEEDED);
    const body = (await app.inject({ method: 'GET', url: '/legal/terms' })).json();
    expect(body.contentEn).toBe('');
    expect(body.contentAr).toBe('');
  });

  it('shows the real values the moment they are set', async () => {
    await put({
      [PUBLIC_SETTING_KEYS.storeHoursEn]: 'Daily, 12pm – 11pm',
      [PUBLIC_SETTING_KEYS.storeHoursAr]: 'يوميًا من ١٢ الظهر لـ ١١ بالليل',
      [PUBLIC_SETTING_KEYS.whatsappNumber]: '+201234567890',
    });
    const body = (await app.inject({ method: 'GET', url: '/settings/public' })).json();
    expect(body.storeHoursEn).toBe('Daily, 12pm – 11pm');
    expect(body.storeHoursAr).toBe('يوميًا من ١٢ الظهر لـ ١١ بالليل');
    expect(body.whatsappNumber).toBe('+201234567890');
  });
});
