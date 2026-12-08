import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';
import { settings } from '../../../db/schema/index.js';
import { getPaymentProvider } from '../registry.js';
import { INSTAPAY_HANDLE_SETTING_KEY } from '../adapters/instapayManual.js';

describe('payment providers', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    const env = loadEnv();
    app = await buildApp(env);
  });

  afterAll(async () => {
    await app.close();
  });

  it('COD initiates to CONFIRMED/UNPAID with no instructions, no DB access needed', async () => {
    const provider = getPaymentProvider('COD');
    const result = await provider.initiate(app.db, { orderNumber: 'FOKAK-000001', totalMinor: 1000 });

    expect(result).toEqual({
      initialOrderStatus: 'CONFIRMED',
      initialPaymentStatus: 'UNPAID',
      instructions: null,
    });
  });

  it('INSTAPAY_MANUAL initiates to PENDING_PAYMENT/UNPAID and returns the handle from settings', async () => {
    await app.db
      .insert(settings)
      .values({ key: INSTAPAY_HANDLE_SETTING_KEY, value: '@test-handle' })
      .onConflictDoUpdate({ target: settings.key, set: { value: '@test-handle' } });

    try {
      const provider = getPaymentProvider('INSTAPAY_MANUAL');
      const result = await provider.initiate(app.db, { orderNumber: 'FOKAK-000002', totalMinor: 4500 });

      expect(result).toEqual({
        initialOrderStatus: 'PENDING_PAYMENT',
        initialPaymentStatus: 'UNPAID',
        instructions: { handle: '@test-handle', amountMinor: 4500, reference: 'FOKAK-000002' },
      });
    } finally {
      await app.db.delete(settings).where(eq(settings.key, INSTAPAY_HANDLE_SETTING_KEY));
    }
  });

  it('INSTAPAY_MANUAL throws a clear error when the handle setting is missing, never a hardcoded fallback', async () => {
    await app.db.delete(settings).where(eq(settings.key, INSTAPAY_HANDLE_SETTING_KEY));

    try {
      const provider = getPaymentProvider('INSTAPAY_MANUAL');
      await expect(
        provider.initiate(app.db, { orderNumber: 'FOKAK-000003', totalMinor: 1000 }),
      ).rejects.toThrow('InstaPay handle is not configured');
    } finally {
      // This is a single shared global settings row (no per-test namespace
      // available) — leaving it deleted would break any other test file
      // creating an INSTAPAY_MANUAL order concurrently against the same
      // live database, so restore it rather than leaving the suite's shared
      // state worse than this test found it.
      await app.db
        .insert(settings)
        .values({ key: INSTAPAY_HANDLE_SETTING_KEY, value: '@test-handle' })
        .onConflictDoUpdate({ target: settings.key, set: { value: '@test-handle' } });
    }
  });
});
