import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts', 'src/**/*.test.ts'],
    // Test FILES run one at a time. Every integration file shares one real
    // Postgres, and several of them mutate rows that other files' requests
    // read: orders/routes.test.ts temporarily writes store.open=false and
    // checkout.minOrderMinor into `settings`, and payments/registry.test.ts
    // rewrites instapay.handle. Run concurrently, a file creating an order
    // while another has the store "closed" gets a 409 STORE_CLOSED — the
    // long-standing one-random-failure-per-run flake, which surfaced as
    // `expected undefined to be 'UNPAID'` because an error envelope has no
    // paymentStatus. It was misdiagnosed for a while as the in-memory rate
    // limiter, which cannot be involved: vitest isolates module state per
    // test file, so no file can spend another file's bucket.
    //
    // Tests WITHIN a file already run sequentially, so this only removes the
    // cross-file overlap. It trades wall-clock time for determinism, which
    // is the right trade for a suite that gates a deploy.
    fileParallelism: false,
    // Clears the FOKAK OS operational settings keys once for the whole
    // suite (see tests/globalSetup.ts) — avoids a cross-file race between
    // orders/__tests__/routes.test.ts and orders/__tests__/adminRoutes.test.ts,
    // which both create fixture orders priced under the real seeded
    // checkout.minOrderMinor.
    globalSetup: ['./tests/globalSetup.ts'],
  },
});
