import { inArray } from 'drizzle-orm';
import { loadEnv } from '../src/config/env.js';
import { createDbClient } from '../src/db/client.js';
import { settings } from '../src/db/schema/index.js';

// Several integration tests (orders/__tests__/routes.test.ts,
// orders/__tests__/adminRoutes.test.ts) create fixture orders priced well
// under FOKAK OS's real seeded checkout.minOrderMinor (EGP 100) and were
// written assuming store.open/checkout.minOrderMinor are absent by
// default — true before FOKAK OS's db:seed run ever populated them, no
// longer true in any database that's had db:seed run since.
//
// Cleared once, globally, for the whole test run — not per test file. Two
// files each doing their own beforeAll-clear/afterAll-restore around the
// same live global settings rows raced (vitest runs test files
// concurrently): one file's afterAll restoring the real values while the
// other was still mid-run silently re-enabled the minimum partway through
// its test run. One clear/restore cycle around the entire suite has no
// such race.
const KEYS_TO_CLEAR = ['store.open', 'store.closedMessageEn', 'store.closedMessageAr', 'checkout.minOrderMinor'];

export default async function setup() {
  const env = loadEnv();
  const { db, close } = createDbClient(env.DATABASE_URL);

  const saved = await db
    .select({ key: settings.key, value: settings.value })
    .from(settings)
    .where(inArray(settings.key, KEYS_TO_CLEAR));
  await db.delete(settings).where(inArray(settings.key, KEYS_TO_CLEAR));
  await close();

  return async () => {
    const { db: teardownDb, close: closeTeardown } = createDbClient(env.DATABASE_URL);
    if (saved.length > 0) {
      await teardownDb.insert(settings).values(saved);
    }
    await closeTeardown();
  };
}
