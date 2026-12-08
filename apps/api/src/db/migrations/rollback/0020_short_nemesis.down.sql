-- ROLLBACK FOR MIGRATION 0020 (maps stage 1: the delivery pin). Hand-written; Drizzle has no "down" migrations, and
-- nothing runs this file automatically. It lives here, beside the migration, and is run BY HAND with psql:
--
--     psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f apps/api/src/db/migrations/rollback/0020_short_nemesis.down.sql
--
-- WHEN: only after deploying back to code that does NOT read the pin columns (the API before PR #6). Code that reads
-- them would fail on every order and address query once they are gone.
--
-- WHAT IT LOSES: every pin saved since 0020 went live (customer_addresses.latitude/longitude and
-- orders.shipping_latitude/shipping_longitude). Take a pg_dump first if any pin has been saved (§7.8).
--
-- REHEARSED 2026-11-30 on a restore of the 2026-11-27 production dump: after 0020 and then this file, `pg_dump
-- --schema-only` is identical to before 0020, and the migrations table is back to 20 rows (docs/open-items.md,
-- "Migration 0020: the rehearsal").
--
-- One transaction: all of it or none of it. The same 5 s lock wait as the migration connection
-- (db/migrationClient.ts), so it cannot queue live orders behind it.
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE "orders" DROP CONSTRAINT "orders_shipping_pin_in_range";
ALTER TABLE "orders" DROP CONSTRAINT "orders_shipping_pin_both_or_neither";
ALTER TABLE "customer_addresses" DROP CONSTRAINT "customer_addresses_pin_in_range";
ALTER TABLE "customer_addresses" DROP CONSTRAINT "customer_addresses_pin_both_or_neither";

ALTER TABLE "orders" DROP COLUMN "shipping_longitude";
ALTER TABLE "orders" DROP COLUMN "shipping_latitude";
ALTER TABLE "customer_addresses" DROP COLUMN "longitude";
ALTER TABLE "customer_addresses" DROP COLUMN "latitude";

-- Forget that 0020 ran, so a later deploy of the pin code applies it again from the start. Matched on the migration
-- file's sha256 (what Drizzle records as "hash"); exactly one row must go.
DO $$
DECLARE removed integer;
BEGIN
  DELETE FROM drizzle.__drizzle_migrations WHERE hash = '6559af1aa5fd2d1bcae8563f92d283edf20c6002130a1f9096bfa9df51382142';
  GET DIAGNOSTICS removed = ROW_COUNT;
  IF removed <> 1 THEN
    RAISE EXCEPTION 'expected to remove exactly one __drizzle_migrations row for 0020, found %', removed;
  END IF;
END
$$;

COMMIT;
