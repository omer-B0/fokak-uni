import { config as loadDotenv } from 'dotenv';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { z } from 'zod';

// Workspace scripts (`npm run x --workspace apps/api`) run with cwd set to
// apps/api, but the .env file lives at the monorepo root per the project's design notes — so
// dotenv is pointed at it explicitly rather than relying on cwd discovery.
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
loadDotenv({ path: path.join(repoRoot, '.env') });

// .env.example's placeholder — safe for local dev, never acceptable in
// production (the project's design notes §8 Phase 6).
const PLACEHOLDER_SESSION_SECRET = 'change-me-in-every-environment';

// An optional credential. A blank line copied from .env.example (`WHATSAPP_ACCESS_TOKEN=`) means "not
// set", not "set to nothing" — without this, copying the example file made the API refuse to start.
const optionalValue = z.preprocess((value) => (value === '' ? undefined : value), z.string().min(1).optional());
const blankIsUnset = (value: unknown) => (value === '' ? undefined : value);

const SWITCH_ON = new Set(['true', '1', 'yes', 'on']);
const SWITCH_OFF = new Set(['false', '0', 'no', 'off', '']);
/** true / false for a recognised spelling (or unset), null for anything else. */
export function parseSwitch(value: unknown): boolean | null {
  if (value === undefined || value === null) return false;
  if (typeof value === 'boolean') return value;
  const word = String(value).trim().toLowerCase();
  if (SWITCH_ON.has(word)) return true;
  if (SWITCH_OFF.has(word)) return false;
  return null;
}

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3000),
    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
    // The API's database connection pool (2026-09-28; it was the postgres.js default of 10). 20 because Railway's
    // Postgres limit is NOT in this repo: assuming the stock max_connections of 100 (~3 reserved for superusers),
    // 20 leaves room for psql / `railway connect`, a pg_dump, the migrator on deploy, and a second instance or a
    // staging API at the same size, while clearing the load plan's peak (~25–50 req/s of millisecond queries)
    // without a checkout burst queueing for a connection. Capped at 80 so a typo cannot exhaust the server.
    // Raise it only after reading the real limit (`SHOW max_connections;`).
    DB_POOL_MAX: z.coerce.number().int().min(1).max(80).default(20),
    SESSION_SECRET: z.string().min(16, 'SESSION_SECRET must be at least 16 characters'),
    CORS_ORIGIN: z.string().min(1).default('http://localhost:5173'),
    // Optional. Unset (the default everywhere until deliberately configured)
    // means error reporting is a no-op — see lib/errorReporting.ts. When
    // set, it's a plain URL error payloads are POSTed to, not a vendor SDK
    // config value, so any HTTP-reachable ingest endpoint works.
    ERROR_REPORTING_DSN: z.string().url().optional(),

    // --- Customer sign-in (one-time code) ---
    //
    // OTP_SIGN_IN_ENABLED is THE switch, OFF by default (owner, 2026-10-05). Off: in production no
    // sign-in is offered at all and POST /account/otp/request answers 503; in development the code goes
    // to the server log. ON: WhatsApp must be fully configured below or the server REFUSES TO START —
    // never discovered at the first customer's sign-in. Guest checkout reads none of this.
    // Read FORGIVINGLY (review #10, 2026-10-07): it used to accept only the exact strings 'true'/'false', so TRUE, 1 or
    // yes on Railway crashed the API at boot — guest checkout included — over the optional sign-in switch. Accepted,
    // any case, surrounding spaces ignored: ON = true, 1, yes, on; OFF = false, 0, no, off, empty/unset. Anything
    // else is OFF (the safe state) and is named in a boot warning (OTP_SIGN_IN_ENABLED_UNRECOGNIZED, app.ts).
    OTP_SIGN_IN_ENABLED: z.unknown().transform((value) => parseSwitch(value) === true),
    OTP_SIGN_IN_ENABLED_RAW: z.unknown().optional(),
    // Meta WhatsApp Cloud API, called directly (accounts/lib/whatsappCloud.ts). The token is a SECRET:
    // set it on Railway only, never in a committed file. The phone-number id is the SENDER number's id
    // in Meta's WhatsApp Manager — a different number from the customer-support WhatsApp.
    // The salt for hashing requesting IPs before they are stored (owner, 2026-10-09: "salted hash, salt from env, never
    // committed"). A long random value, e.g. `openssl rand -hex 32`, set on Railway only. Unset: the API still starts
    // and derives a stand-in from SESSION_SECRET, with a boot warning to set the real one.
    OTP_IP_SALT: z.preprocess(blankIsUnset, z.string().min(16, 'OTP_IP_SALT must be at least 16 characters').optional()),
    // What the 48-hour retention pass does (owner, 2026-10-09). `report` (the DEFAULT): count the code requests older than
    // 48 hours, send that number to the error reporter, delete NOTHING — so the size of the first, bulk delete is seen
    // before it happens (and after a verified backup). `delete`: delete them, reporting the first run's count. Anything
    // else is `report`.
    OTP_RETENTION: z.preprocess(
      (value) => (typeof value === 'string' ? value.trim().toLowerCase() : value),
      z.enum(['report', 'delete']).catch('report'),
    ),
    WHATSAPP_ACCESS_TOKEN: optionalValue,
    WHATSAPP_PHONE_NUMBER_ID: optionalValue,
    // The APPROVED authentication-category template's name, and its language code exactly as approved.
    WHATSAPP_OTP_TEMPLATE_NAME: optionalValue,
    // ONE TEMPLATE PER LANGUAGE, picked by the customer's language (2026-10-05). On WhatsApp an Arabic version
    // is normally the SAME template name with an Arabic translation, so the name is shared and only the
    // language code differs. If the Arabic one was approved under its own name, set
    // WHATSAPP_OTP_TEMPLATE_NAME_AR. Each language code must match Meta's approval exactly ('en' vs 'en_US').
    WHATSAPP_OTP_TEMPLATE_NAME_AR: optionalValue,
    WHATSAPP_OTP_TEMPLATE_LANGUAGE_EN: z.preprocess(blankIsUnset, z.string().min(2).default('en')),
    WHATSAPP_OTP_TEMPLATE_LANGUAGE_AR: z.preprocess(blankIsUnset, z.string().min(2).default('ar')),

  })
  .superRefine((data, ctx) => {
    if (data.OTP_SIGN_IN_ENABLED) {
      const missing = (
        [
          ['WHATSAPP_ACCESS_TOKEN', data.WHATSAPP_ACCESS_TOKEN],
          ['WHATSAPP_PHONE_NUMBER_ID', data.WHATSAPP_PHONE_NUMBER_ID],
          ['WHATSAPP_OTP_TEMPLATE_NAME', data.WHATSAPP_OTP_TEMPLATE_NAME],
        ] as const
      )
        .filter(([, value]) => !value)
        .map(([name]) => name);
      if (missing.length > 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['OTP_SIGN_IN_ENABLED'],
          message:
            `OTP_SIGN_IN_ENABLED is true but WhatsApp is not configured — missing ${missing.join(', ')}. ` +
            'Set them, or set OTP_SIGN_IN_ENABLED=false (customer sign-in hidden; guest checkout unaffected). ' +
            'Refusing to start rather than fail at the first customer sign-in.',
        });
      }
    }
    if (data.NODE_ENV === 'production' && data.SESSION_SECRET === PLACEHOLDER_SESSION_SECRET) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['SESSION_SECRET'],
        message:
          'SESSION_SECRET is still the .env.example placeholder value. Generate a real value ' +
          '(e.g. `openssl rand -hex 32`) before running in production.',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  // The raw switch value travels alongside the parsed one so the app can warn about a spelling it did not recognise.
  const result = envSchema.safeParse({ ...source, OTP_SIGN_IN_ENABLED_RAW: source.OTP_SIGN_IN_ENABLED });
  if (!result.success) {
    // One line per problem, naming the variable — this is read in a Railway crash log.
    const lines = result.error.issues.map((issue) => `  - ${issue.path.join('.') || '(env)'}: ${issue.message}`);
    throw new Error(`Invalid environment configuration — the server will not start:\n${lines.join('\n')}`);
  }
  return result.data;
}
