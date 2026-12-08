import type { FastifyInstance } from 'fastify';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';
import { customerAddresses, otpChallenges, shippingZones } from '../../../db/schema/index.js';
import { resetRateLimits } from '../../../lib/rateLimit.js';
import { registerOtpDeliveryAdapter, unregisterOtpDeliveryAdapter, type OtpDeliveryAdapter } from '../lib/delivery.js';

// MAPS STAGE 1 (owner, 2026-11-28): a saved address can carry the customer's map PIN. Optional, inside the stored box of
// the address's governorate (none is built in — owner, 2026-12-08; this file saves Giza's box for its run), rounded to
// what is stored — and an address moved away from Giza loses its pin rather than keeping a Giza
// point on a Cairo address.

const sent: { phone: string; code: string }[] = [];
const recorder: OtpDeliveryAdapter = {
  channel: 'CONSOLE',
  async send({ phone, code }) {
    sent.push({ phone, code });
  },
};
const PHONE = '01019990091'; // used by no other test file
const GIZA_BOX = { west: 30.55, south: 29.55, east: 31.55, north: 30.4 };
const zoneWithCairo = sql`${shippingZones.governorates} @> '["Cairo"]'::jsonb`;

describe('the map pin on a saved address', () => {
  let app: FastifyInstance;
  let previous: OtpDeliveryAdapter | null;
  let cookie: string;
  let accountId: string;
  let zoneId: string;
  let originalBoxes: unknown;

  const call = (method: 'POST' | 'PATCH' | 'GET', url: string, payload?: Record<string, unknown>) =>
    app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });

  beforeAll(async () => {
    app = await buildApp(loadEnv());
    previous = registerOtpDeliveryAdapter(recorder);
    resetRateLimits();
    // The daily caps are counted in the database (8 a day per phone), so this file's own leftover code requests would
    // fail it from the ninth run of a day — as routes.test.ts does, clear them first and last.
    await app.db.delete(otpChallenges).where(eq(otpChallenges.phone, PHONE));
    await app.inject({ method: 'POST', url: '/account/otp/request', payload: { phone: PHONE } });
    const code = [...sent].reverse().find((entry) => entry.phone === PHONE)!.code;
    const verified = await app.inject({ method: 'POST', url: '/account/otp/verify', payload: { phone: PHONE, code } });
    cookie = String(verified.headers['set-cookie']).split(';')[0]!;
    accountId = verified.json().accountId;
    await app.db.delete(customerAddresses).where(eq(customerAddresses.accountId, accountId));
    const [zone] = await app.db.select().from(shippingZones).where(zoneWithCairo);
    zoneId = zone!.id;
    originalBoxes = zone!.pinAreas;
    await app.db.update(shippingZones).set({ pinAreas: { Giza: GIZA_BOX } }).where(eq(shippingZones.id, zoneId));
  });

  afterAll(async () => {
    await app.db.update(shippingZones).set({ pinAreas: originalBoxes as never }).where(eq(shippingZones.id, zoneId));
    await app.db.delete(customerAddresses).where(eq(customerAddresses.accountId, accountId));
    await app.db.delete(otpChallenges).where(eq(otpChallenges.phone, PHONE));
    if (previous) registerOtpDeliveryAdapter(previous);
    else unregisterOtpDeliveryAdapter('CONSOLE');
    await app.close();
  });

  it('saves a Giza address with a pin (rounded), and without one (null) — both complete', async () => {
    const pinned = await call('POST', '/account/addresses', { addressLine: 'Near the pharmacy', governorate: 'Giza', pin: { latitude: 30.0131234, longitude: 31.2089876 } });
    expect(pinned.statusCode).toBe(201);
    expect(pinned.json().pin).toEqual({ latitude: 30.01312, longitude: 31.20899 });
    const plain = await call('POST', '/account/addresses', { addressLine: 'Office', governorate: 'Giza' });
    expect(plain.statusCode).toBe(201);
    expect(plain.json().pin).toBeNull();
    const me = await call('GET', '/account/me');
    expect(me.json().defaultAddress.pin, 'the default address carries its pin to checkout').toEqual({ latitude: 30.01312, longitude: 31.20899 });
  });

  it('moves a pin, removes it with null, and refuses one outside the service area', async () => {
    const created = await call('POST', '/account/addresses', { addressLine: 'Moving', governorate: 'Giza' });
    const id = created.json().id;
    expect((await call('PATCH', `/account/addresses/${id}`, { pin: { latitude: 30.05, longitude: 31.2 } })).json().pin).toEqual({ latitude: 30.05, longitude: 31.2 });
    expect((await call('PATCH', `/account/addresses/${id}`, { pin: null })).json().pin).toBeNull();
    expect((await call('PATCH', `/account/addresses/${id}`, { pin: { latitude: 31.2, longitude: 30.05 } })).statusCode).toBe(400);
  });

  it('with no box for it: refuses a pin on another governorate, and clears the pin when an address leaves Giza', async () => {
    // The state this needs is SET here, not inherited from the shared database (see the gate investigation).
    const [zone] = await app.db.select().from(shippingZones).where(sql`${shippingZones.governorates} @> '["Cairo"]'::jsonb`);
    await app.db.update(shippingZones).set({ pinAreas: { Giza: GIZA_BOX } }).where(eq(shippingZones.id, zone!.id));
    try {
      const refused = await call('POST', '/account/addresses', { addressLine: 'Cairo flat', governorate: 'Cairo', pin: { latitude: 30.05, longitude: 31.2 } });
      expect(refused.statusCode).toBe(400);
      expect(refused.json().error.code).toBe('PIN_NOT_OFFERED');
      const created = await call('POST', '/account/addresses', { addressLine: 'Was Giza', governorate: 'Giza', pin: { latitude: 30.05, longitude: 31.2 } });
      const moved = await call('PATCH', `/account/addresses/${created.json().id}`, { governorate: 'Cairo' });
      expect(moved.statusCode).toBe(200);
      expect(moved.json().pin, 'a Giza point must not stay on a Cairo address').toBeNull();
      const [row] = await app.db.select().from(customerAddresses).where(eq(customerAddresses.id, created.json().id));
      expect([row!.latitude, row!.longitude]).toEqual([null, null]);
    } finally {
      await app.db.update(shippingZones).set({ pinAreas: zone!.pinAreas }).where(eq(shippingZones.id, zone!.id));
    }
  });

  it('with a Cairo box saved (migration 0021): a Cairo pin inside it is kept, one outside is refused', async () => {
    const [zone] = await app.db.select().from(shippingZones).where(sql`${shippingZones.governorates} @> '["Cairo"]'::jsonb`);
    const original = zone!.pinAreas;
    await app.db.update(shippingZones).set({ pinAreas: { Cairo: { west: 31.15, south: 29.8, east: 31.85, north: 30.2 } } }).where(eq(shippingZones.id, zone!.id));
    try {
      const shorouk = await call('POST', '/account/addresses', { addressLine: 'Shorouk', governorate: 'Cairo', pin: { latitude: 30.13, longitude: 31.62 } });
      expect(shorouk.statusCode, shorouk.body).toBe(201);
      expect(shorouk.json().pin).toEqual({ latitude: 30.13, longitude: 31.62 });
      const october = await call('POST', '/account/addresses', { addressLine: 'Not Cairo', governorate: 'Cairo', pin: { latitude: 29.94, longitude: 30.93 } });
      expect(october.statusCode).toBe(400);
      expect(october.json().error.code).toBe('PIN_OUTSIDE_AREA');
    } finally {
      await app.db.update(shippingZones).set({ pinAreas: original }).where(eq(shippingZones.id, zone!.id));
    }
  });
});
