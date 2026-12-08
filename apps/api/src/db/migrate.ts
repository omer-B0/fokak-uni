import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { loadEnv } from '../config/env.js';
import { createMigrationClient } from './migrationClient.js';

// Resolved relative to this file's own location, not process.cwd() — this
// file lives at src/db/migrate.ts in dev (run via tsx) and dist/db/migrate.js
// once built (run via `node` in production, e.g. Railway's deploy start
// command). Both are two directories below the apps/api package root, so
// walking up two levels always lands on apps/api regardless of which one is
// running or what the working directory happens to be — unlike a cwd-relative
// path, which only worked because `npm run db:migrate` always happened to be
// invoked from apps/api.
const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const migrationsFolder = path.join(packageRoot, 'src/db/migrations');

async function main() {
  const env = loadEnv();
  // Notices raised by a migration (0011's data repair reports every change it makes this way) go to the log, so a
  // deploy's log is the record of what a data migration actually did.
  // lock_timeout 5s, and nothing else — why, and why not statement_timeout: db/migrationClient.ts.
  const migrationClient = createMigrationClient(env.DATABASE_URL, (notice) => console.log(`[migration] ${notice.message}`));
  const db = drizzle(migrationClient);

  console.log('Running migrations...');
  await migrate(db, { migrationsFolder });
  console.log('Migrations complete.');

  await migrationClient.end();
}

main().catch((error: unknown) => {
  console.error('Migration failed:', error);
  process.exit(1);
});
