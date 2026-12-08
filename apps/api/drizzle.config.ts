import { config as loadDotenv } from 'dotenv';
import { defineConfig } from 'drizzle-kit';
import path from 'node:path';

// Kept independent of src/config/env.ts: drizzle-kit's config loader only
// transpiles this file (as CJS, so import.meta isn't available), it doesn't
// bundle transitive local TS imports. Assumes cwd is apps/api, true both for
// `npm run db:generate --workspace apps/api` and running this file directly
// from apps/api.
loadDotenv({ path: path.resolve(process.cwd(), '../../.env') });

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error('DATABASE_URL must be set to run drizzle-kit');
}

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema/index.ts',
  out: './src/db/migrations',
  dbCredentials: {
    url: databaseUrl,
  },
  strict: true,
  verbose: true,
});
