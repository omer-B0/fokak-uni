import type { FastifyInstance } from 'fastify';
import argon2 from 'argon2';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';
import { adminUsers, shippingZones } from '../../../db/schema/index.js';

function extractCookie(setCookieHeader: string | string[] | undefined): string {
  const header = Array.isArray(setCookieHeader) ? setCookieHeader[0] : setCookieHeader;
  if (!header) throw new Error('No Set-Cookie header present');
  return header.split(';')[0] ?? '';
}

describe('admin shipping-zones routes', () => {
  let app: FastifyInstance;
  const suffix = Date.now();
  const adminEmail = `admin-shipping-test-${suffix}@fokak.com`;
  const adminPassword = 'one-more-correct-horse';
  const zoneNameEn = `Admin CRUD Zone ${suffix}`;
  let adminId: string;
  let cookie: string;
  const staffEmail = `staff-shipping-test-${suffix}@fokak.com`;
  let staffCookie: string;
  let zoneId: string;

  beforeAll(async () => {
    const env = loadEnv();
    app = await buildApp(env);

    const passwordHash = await argon2.hash(adminPassword, { type: argon2.argon2id });
    const [admin] = await app.db
      .insert(adminUsers)
      .values({ name: 'Shipping Test Admin', email: adminEmail, passwordHash, role: 'OWNER' })
      .returning();
    if (!admin) throw new Error('Failed to insert fixture admin');
    adminId = admin.id;

    const loginResponse = await app.inject({
      method: 'POST',
      url: '/admin/login',
      payload: { email: adminEmail, password: adminPassword },
    });
    cookie = extractCookie(loginResponse.headers['set-cookie']);

    await app.db.insert(adminUsers).values({ name: 'Shipping Test Staff', email: staffEmail, passwordHash, role: 'STAFF' });
    const staffLogin = await app.inject({ method: 'POST', url: '/admin/login', payload: { email: staffEmail, password: adminPassword } });
    staffCookie = extractCookie(staffLogin.headers['set-cookie']);
  });

  afterAll(async () => {
    await app.db.delete(shippingZones).where(eq(shippingZones.nameEn, zoneNameEn));
    await app.db.delete(adminUsers).where(eq(adminUsers.id, adminId));
    await app.db.delete(adminUsers).where(eq(adminUsers.email, staffEmail));
    await app.close();
  });

  it('rejects unauthenticated access', async () => {
    const response = await app.inject({ method: 'GET', url: '/admin/shipping-zones' });
    expect(response.statusCode).toBe(401);
  });

  // OWNER ONLY (owner, 2026-12-06): anything that changes what a customer is charged is owner-only. A zone sets the
  // delivery fee; its pin areas decide where a customer can drop a pin. STAFF is refused on every action.
  describe('STAFF is refused (403) and nothing changes', () => {
    const staff = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object) =>
      app.inject({ method, url, headers: { cookie: staffCookie }, ...(payload ? { payload } : {}) });
    const anyZone = async () => (await app.inject({ method: 'GET', url: '/admin/shipping-zones', headers: { cookie } })).json().items[0];

    it('cannot list the zones', async () => {
      expect((await staff('GET', '/admin/shipping-zones')).statusCode).toBe(403);
    });
    it('cannot create a zone', async () => {
      const response = await staff('POST', '/admin/shipping-zones', { nameEn: `${zoneNameEn} staff`, nameAr: 'منطقة', governorates: ['Staffland'], feeMinor: 1000 });
      expect(response.statusCode).toBe(403);
      expect(await app.db.select().from(shippingZones).where(eq(shippingZones.nameEn, `${zoneNameEn} staff`))).toHaveLength(0);
    });
    it('cannot change a fee', async () => {
      const zone = await anyZone();
      expect((await staff('PATCH', `/admin/shipping-zones/${zone.id}`, { feeMinor: 1 })).statusCode).toBe(403);
      expect((await anyZone()).feeMinor).toBe(zone.feeMinor);
    });
    it('cannot change the pin areas', async () => {
      const zone = await anyZone();
      expect((await staff('PATCH', `/admin/shipping-zones/${zone.id}`, { pinAreas: null })).statusCode).toBe(403);
      expect((await anyZone()).pinAreas).toEqual(zone.pinAreas);
    });
    it('cannot delete a zone', async () => {
      const zone = await anyZone();
      expect((await staff('DELETE', `/admin/shipping-zones/${zone.id}`)).statusCode).toBe(403);
      expect((await anyZone()).id).toBe(zone.id);
    });
  });

  it('creates, updates, and deletes a shipping zone', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/admin/shipping-zones',
      headers: { cookie },
      payload: { nameEn: zoneNameEn, nameAr: 'منطقة اختبار', governorates: ['Testland'], feeMinor: 1000 },
    });
    expect(created.statusCode).toBe(201);
    zoneId = created.json().id;

    const updated = await app.inject({
      method: 'PATCH',
      url: `/admin/shipping-zones/${zoneId}`,
      headers: { cookie },
      payload: { feeMinor: 1500 },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().feeMinor).toBe(1500);

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/admin/shipping-zones/${zoneId}`,
      headers: { cookie },
    });
    expect(deleted.statusCode).toBe(204);
  });

  it('GET /shipping-zones (public) lists an active zone without auth or fee/threshold fields', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/admin/shipping-zones',
      headers: { cookie },
      payload: {
        nameEn: `Public Zone ${suffix}`,
        nameAr: 'منطقة عامة',
        governorates: [`Publicland-${suffix}`],
        feeMinor: 2000,
      },
    });
    const publicZoneId = created.json().id;

    try {
      const response = await app.inject({ method: 'GET', url: '/shipping-zones' });
      expect(response.statusCode).toBe(200);
      const zone = response.json().items.find((item: { id: string }) => item.id === publicZoneId);
      expect(zone).toMatchObject({ governorates: [`Publicland-${suffix}`] });
      expect(zone).not.toHaveProperty('feeMinor');
    } finally {
      await app.db.delete(shippingZones).where(eq(shippingZones.id, publicZoneId));
    }
  });

  // THE PIN BOXES (owner, 2026-12-01: "make the admin field hard to get wrong"): the API refuses, whatever the page sends,
  // a box outside Egypt, one with west ≥ east or south ≥ north, one over 2 degrees, extra fields, and a box for a
  // governorate the zone does not deliver to. A good box is stored and shown back; null clears.
  describe('pin areas (migration 0021)', () => {
    let id: string;
    const patch = (pinAreas: unknown) =>
      app.inject({ method: 'PATCH', url: `/admin/shipping-zones/${id}`, headers: { cookie }, payload: { pinAreas } });
    const GOOD = { west: 31.15, south: 29.8, east: 31.85, north: 30.2 };

    beforeAll(async () => {
      const created = await app.inject({
        method: 'POST',
        url: '/admin/shipping-zones',
        headers: { cookie },
        payload: { nameEn: `Pin Box Zone ${suffix}`, nameAr: 'منطقة', governorates: ['Cairo-test', 'Giza-test'], feeMinor: 1000, isActive: false },
      });
      id = created.json().id;
    });
    afterAll(async () => {
      await app.db.delete(shippingZones).where(eq(shippingZones.id, id));
    });

    it('stores a good box per governorate, shows it back, and null clears them', async () => {
      const saved = await patch({ 'Cairo-test': GOOD });
      expect(saved.statusCode, saved.body).toBe(200);
      expect(saved.json().pinAreas).toEqual({ 'Cairo-test': GOOD });
      const cleared = await patch(null);
      expect(cleared.statusCode).toBe(200);
      expect(cleared.json().pinAreas).toBeNull();
    });

    it.each([
      ['west and east swapped', { ...GOOD, west: 31.85, east: 31.15 }],
      ['south and north swapped', { ...GOOD, south: 30.2, north: 29.8 }],
      ['latitude and longitude swapped', { west: 29.8, south: 31.15, east: 30.2, north: 31.85 }],
      ['a longitude outside Egypt', { ...GOOD, east: 38.1 }],
      ['a latitude outside Egypt', { ...GOOD, north: 33.5 }],
      ['wider than 2 degrees', { ...GOOD, west: 29.5 }],
      ['a missing edge', { west: 31.15, south: 29.8, east: 31.85 }],
      ['an extra field', { ...GOOD, zoom: 11 }],
      ['a number as text', { ...GOOD, east: '31.85' }],
    ])('refuses a box with %s — and stores nothing', async (_, box) => {
      const response = await patch({ 'Cairo-test': box });
      expect(response.statusCode, response.body).toBe(400);
      const [row] = await app.db.select().from(shippingZones).where(eq(shippingZones.id, id));
      expect(row!.pinAreas).toBeNull();
    });

    it('refuses a box for a governorate the zone does not deliver to (a typo in the name)', async () => {
      const response = await patch({ 'Ciaro-test': GOOD });
      expect(response.statusCode).toBe(400);
      expect(response.json().error.code).toBe('PIN_AREA_UNKNOWN_GOVERNORATE');
    });
  });
});
