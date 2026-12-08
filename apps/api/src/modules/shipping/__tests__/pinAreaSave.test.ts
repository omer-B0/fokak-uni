import type { FastifyInstance } from 'fastify';
import argon2 from 'argon2';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';
import { adminUsers, shippingZones } from '../../../db/schema/index.js';
import { resetRateLimits } from '../../../lib/rateLimit.js';

// ONE GOVERNORATE'S BOX PER SAVE (owner, 2026-12-08). Production lost Cairo's box when Giza's was saved on the same zone
// before Cairo's save had finished: the editor sent the WHOLE map from its own copy. Now each save sends one governorate
// and the server changes that key alone, in one UPDATE — so saves on one zone, however close together, all survive.
// Without the built-in Giza box there is no safety net: a lost box silently switches pin capture off for a governorate.

describe('PATCH /admin/shipping-zones/:id/pin-area', () => {
  let app: FastifyInstance;
  const suffix = Date.now();
  const email = `pin-area-save-${suffix}@fokak.com`;
  const staffEmail = `pin-area-save-staff-${suffix}@fokak.com`;
  const password = 'pin-area-save-correct-horse';
  const GOVERNORATES = Array.from({ length: 10 }, (_, i) => `PinTestGov${i}-${suffix}`);
  const box = (i: number) => ({ west: 30 + i * 0.1, south: 29.5, east: 30.05 + i * 0.1, north: 29.6 });
  let cookie: string;
  let staffCookie: string;
  let staffId: string;
  let zoneId: string;
  let adminId: string;

  const save = (governorate: string, area: unknown) => {
    resetRateLimits();
    return app.inject({ method: 'PATCH', url: `/admin/shipping-zones/${zoneId}/pin-area`, headers: { cookie }, payload: { governorate, area } });
  };
  const stored = async () => (await app.db.select().from(shippingZones).where(eq(shippingZones.id, zoneId)))[0]!.pinAreas;

  beforeAll(async () => {
    app = await buildApp(loadEnv());
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    const [admin] = await app.db.insert(adminUsers).values({ name: 'Pin Area Save', email, passwordHash, role: 'OWNER' }).returning();
    adminId = admin!.id;
    const login = await app.inject({ method: 'POST', url: '/admin/login', payload: { email, password } });
    cookie = String(login.headers['set-cookie']).split(';')[0]!;
    const [staff] = await app.db.insert(adminUsers).values({ name: 'Pin Area Save Staff', email: staffEmail, passwordHash, role: 'STAFF' }).returning();
    staffId = staff!.id;
    const staffLogin = await app.inject({ method: 'POST', url: '/admin/login', payload: { email: staffEmail, password } });
    staffCookie = String(staffLogin.headers['set-cookie']).split(';')[0]!;
    const [zone] = await app.db
      .insert(shippingZones)
      .values({ nameEn: `Pin test ${suffix}`, nameAr: 'اختبار', governorates: GOVERNORATES, feeMinor: 1000, isActive: false })
      .returning();
    zoneId = zone!.id;
  });

  afterAll(async () => {
    await app.db.delete(shippingZones).where(eq(shippingZones.id, zoneId));
    await app.db.delete(adminUsers).where(eq(adminUsers.id, adminId));
    await app.db.delete(adminUsers).where(eq(adminUsers.id, staffId));
    await app.close();
  });

  it('ten governorates saved AT ONCE on one zone: every box is kept (5 rounds)', async () => {
    for (let round = 0; round < 5; round += 1) {
      await app.db.update(shippingZones).set({ pinAreas: null }).where(eq(shippingZones.id, zoneId));
      const responses = await Promise.all(GOVERNORATES.map((g, i) => save(g, box(i))));
      expect(responses.map((r) => r.statusCode)).toEqual(GOVERNORATES.map(() => 200));
      const areas = (await stored()) as Record<string, unknown>;
      expect(Object.keys(areas).sort(), `round ${round}`).toEqual([...GOVERNORATES].sort());
      GOVERNORATES.forEach((g, i) => expect(areas[g]).toEqual(box(i)));
    }
  });

  it('the OLD way (read the map, write it all back) loses boxes under the same load — what happened to Cairo', async () => {
    await app.db.update(shippingZones).set({ pinAreas: null }).where(eq(shippingZones.id, zoneId));
    const zoneUrl = `/admin/shipping-zones/${zoneId}`;
    const responses = await Promise.all(
      GOVERNORATES.map(async (g, i) => {
        const current = ((await app.inject({ method: 'GET', url: '/admin/shipping-zones', headers: { cookie } })).json().items as { id: string; pinAreas: Record<string, unknown> | null }[])
          .find((zone) => zone.id === zoneId)!.pinAreas;
        resetRateLimits();
        return app.inject({ method: 'PATCH', url: zoneUrl, headers: { cookie }, payload: { pinAreas: { ...(current ?? {}), [g]: box(i) } } });
      }),
    );
    expect(responses.every((r) => r.statusCode === 200)).toBe(true);
    expect(Object.keys((await stored()) ?? {}).length).toBeLessThan(GOVERNORATES.length);
  });

  it('clearing one governorate removes only that one; clearing the last leaves NULL', async () => {
    await app.db.update(shippingZones).set({ pinAreas: null }).where(eq(shippingZones.id, zoneId));
    await save(GOVERNORATES[0]!, box(0));
    await save(GOVERNORATES[1]!, box(1));
    const cleared = await save(GOVERNORATES[0]!, null);
    expect(cleared.statusCode).toBe(200);
    expect(cleared.json().pinAreas).toEqual({ [GOVERNORATES[1]!]: box(1) });
    await save(GOVERNORATES[1]!, null);
    expect(await stored()).toBeNull();
  });

  it('a governorate typed in another case replaces the existing box, stored under the zone\'s own spelling', async () => {
    await app.db.update(shippingZones).set({ pinAreas: { [GOVERNORATES[2]!.toUpperCase()]: box(2) } }).where(eq(shippingZones.id, zoneId));
    const response = await save(`  ${GOVERNORATES[2]!.toLowerCase()} `, box(3));
    expect(response.statusCode).toBe(200);
    expect(await stored()).toEqual({ [GOVERNORATES[2]!]: box(3) });
  });

  it('refuses a governorate the zone does not deliver, a bad box, extra fields, and an unknown zone — nothing changed', async () => {
    await app.db.update(shippingZones).set({ pinAreas: { [GOVERNORATES[0]!]: box(0) } }).where(eq(shippingZones.id, zoneId));
    const unknown = await save('Atlantis', box(1));
    expect([unknown.statusCode, unknown.json().error.code]).toEqual([400, 'PIN_AREA_UNKNOWN_GOVERNORATE']);
    expect((await save(GOVERNORATES[1]!, { west: 31.5, south: 29.5, east: 31.1, north: 29.6 })).statusCode, 'west > east').toBe(400);
    expect((await save(GOVERNORATES[1]!, { west: 2, south: 48, east: 3, north: 49 })).statusCode, 'outside Egypt').toBe(400);
    resetRateLimits();
    const extra = await app.inject({ method: 'PATCH', url: `/admin/shipping-zones/${zoneId}/pin-area`, headers: { cookie }, payload: { governorate: GOVERNORATES[1], area: box(1), pinAreas: {} } });
    expect(extra.statusCode).toBe(400);
    resetRateLimits();
    const missing = await app.inject({ method: 'PATCH', url: '/admin/shipping-zones/00000000-0000-4000-8000-000000000000/pin-area', headers: { cookie }, payload: { governorate: 'Cairo', area: box(1) } });
    expect([missing.statusCode, missing.json().error.code]).toEqual([404, 'SHIPPING_ZONE_NOT_FOUND']);
    expect(await stored()).toEqual({ [GOVERNORATES[0]!]: box(0) });
  });

  it('needs an admin session', async () => {
    resetRateLimits();
    const response = await app.inject({ method: 'PATCH', url: `/admin/shipping-zones/${zoneId}/pin-area`, payload: { governorate: GOVERNORATES[0], area: box(0) } });
    expect(response.statusCode).toBe(401);
  });

  it('is OWNER only: a STAFF admin gets 403 and the box does not change (save or clear)', async () => {
    await app.db.update(shippingZones).set({ pinAreas: { [GOVERNORATES[0]!]: box(0) } }).where(eq(shippingZones.id, zoneId));
    for (const area of [box(5), null]) {
      resetRateLimits();
      const response = await app.inject({ method: 'PATCH', url: `/admin/shipping-zones/${zoneId}/pin-area`, headers: { cookie: staffCookie }, payload: { governorate: GOVERNORATES[0], area } });
      expect(response.statusCode).toBe(403);
    }
    expect(await stored()).toEqual({ [GOVERNORATES[0]!]: box(0) });
  });
});
