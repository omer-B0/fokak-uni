-- ROLLBACK FOR MIGRATION 0021 (a delivery-pin box per governorate, owner 2026-12-01). Hand-written; Drizzle has no
-- "down" migrations and nothing runs this automatically. Run BY HAND with psql:
--
--     psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f apps/api/src/db/migrations/rollback/0021_cool_vindicator.down.sql
--
-- WHEN: only after deploying back to code that does not read shipping_zones.pin_areas (the API before 0021).
-- WHAT IT LOSES: every box entered in Admin → Shipping zones. Take a pg_dump first if any has been entered (§7.8).
--
-- One transaction, all or nothing, with the migration connection's 5 s lock wait.
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE "shipping_zones" DROP COLUMN "pin_areas";

-- Forget that 0021 ran, so a later deploy applies it again. Matched on the migration file's sha256 (Drizzle's "hash").
DO $$
DECLARE removed integer;
BEGIN
  DELETE FROM drizzle.__drizzle_migrations WHERE hash = 'f6a5e1e777ccf1e1a4062d643dda846b692af02e8e46ca7a3dcfa9bdc2bb9db1';
  GET DIAGNOSTICS removed = ROW_COUNT;
  IF removed <> 1 THEN
    RAISE EXCEPTION 'expected to remove exactly one __drizzle_migrations row for 0021, found %', removed;
  END IF;
END
$$;

COMMIT;
