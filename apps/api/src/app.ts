import cookie from '@fastify/cookie';
import Fastify from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { z } from 'zod';
import { logSafeRequest } from './lib/logSafeUrl.js';
import { parseSwitch, type Env } from './config/env.js';
import { createDbClient, probeSessionSettings, retrySessionProbe, type Db, type SessionProbe, type SessionSettings } from './db/client.js';
import { setLockTimeoutEnabled } from './lib/locks.js';
import { createErrorReporter, logErrorReportingStatus, type ErrorReporter } from './lib/errorReporting.js';
import { registerAdminAuthRoutes, registerAdminUserRoutes } from './modules/admin/routes.js';
import { sessionCookieSecure } from './lib/sessionCookie.js';
import { registerAdminCatalogRoutes } from './modules/products/adminRoutes.js';
import { registerAdminBoxRoutes } from './modules/boxes/adminRoutes.js';
import { registerAdminOrderRoutes } from './modules/orders/adminRoutes.js';
import { registerShippingRoutes } from './modules/shipping/routes.js';
import { registerSettingsRoutes } from './modules/settings/routes.js';
import { registerBoxRoutes } from './modules/boxes/routes.js';
import { registerOrderRoutes } from './modules/orders/routes.js';
import { registerProductRoutes } from './modules/products/routes.js';
import { registerAdminLocationRoutes } from './modules/locations/adminRoutes.js';
import { registerAdminFinanceRoutes } from './modules/finance/adminRoutes.js';
import { registerAdminSupplyRoutes } from './modules/supply/adminRoutes.js';
import { registerAdminRecipeRoutes } from './modules/recipes/adminRoutes.js';
import { registerAdminReportsRoutes } from './modules/reports/adminRoutes.js';
import { registerStaffAuthRoutes } from './modules/staff/routes.js';
import { registerAccountRoutes } from './modules/accounts/routes.js';
import { registerOtpDeliveryAdapter } from './modules/accounts/lib/delivery.js';
import { createWhatsAppCloudAdapter } from './modules/accounts/lib/whatsappCloud.js';
import { resolveIpSalt } from './modules/accounts/lib/ipHash.js';
import { scheduleOtpRetention } from './modules/accounts/lib/retention.js';
import { registerAdminStaffRoutes } from './modules/staff/adminRoutes.js';
import { registerAdminInventoryRoutes } from './modules/inventory/adminRoutes.js';
import { registerPosRoutes } from './modules/pos/routes.js';
import { registerErrorHandler } from './plugins/error-handler.js';
import { registerOriginGuard } from './plugins/origin-guard.js';
import { parseAllowedOrigins, registerSecurity } from './plugins/security.js';

declare module 'fastify' {
  interface FastifyInstance {
    db: Db;
    sessionSecret: string;
    reportError: ErrorReporter;
    /** NODE_ENV === 'production'. Read by anything whose behaviour must differ on a live server —
        today, whether the CONSOLE one-time-code adapter counts as real delivery (accounts/lib/delivery.ts). */
    isProduction: boolean;
    /** Whether session cookies (admin, staff, account) are `Secure`: lib/sessionCookie.ts, from NODE_ENV at startup only. */
    sessionCookieSecure: boolean;
    /** OTP_SIGN_IN_ENABLED (config/env.ts). Off by default; accounts/lib/delivery.ts's otpDeliveryWorks. */
    otpSignInEnabled: boolean;
    /** Resolves when the boot-time OTP retention pass has finished (tests wait on it). */
    otpRetentionFirstRun: Promise<void>;
    /** The key for hashing requesting IPs (accounts/lib/ipHash.ts). */
    otpIpSalt: string;
    /** Which database session settings the server accepted at boot (db/client.ts). */
    dbSessionProbe: SessionProbe;
  }
}

export async function buildApp(env: Env, overrides: { sessionSettings?: SessionSettings } = {}) {
  const app = Fastify({
    // ⛔ ONE PROXY HOP — CORRECT ONLY WHILE api.fokak.net IS GREY (DNS only) IN CLOUDFLARE (owner, 2026-10-09).
    //
    // Railway's edge is the only proxy in front of this process: it APPENDS the address it saw to X-Forwarded-For.
    // `1` trusts exactly that one hop, so request.ip is the rightmost entry — the one Railway wrote — and anything the
    // client put to its left is ignored. It was `true` until 2026-10-09, which made request.ip the LEFTMOST entry (the
    // client's own words): a fresh fake address per request walked through EVERY per-IP limit (admin and staff login,
    // payment proof, sign-in code burst/verify/daily cap, quote, order creation, team score) since Phase 6.
    //
    // IF THE ORANGE CLOUD IS EVER TURNED ON FOR api.fokak.net, Cloudflare becomes a SECOND hop and this must become `2`
    // (or read CF-Connecting-IP). Left at `1`, request.ip would be the address of whichever Cloudflare edge forwarded
    // the request, not the visitor's: every per-IP limit would count Cloudflare's machines instead of people — strangers
    // sharing one budget, one person spread across many — so the limits silently stop meaning anything, and the daily
    // cap's IP hash stops identifying anyone. Nothing reports it. docs/open-items.md has the same warning.
    // plugins/__tests__/clientIp.test.ts forges three addresses ahead of the real one against every per-IP limit.
    // In local dev with no proxy and no header, request.ip is the socket address.
    trustProxy: 1,
    // HTTP timeouts (2026-10-05) — generous, a backstop rather than a limit; both were 0 (never).
    // requestTimeout: the whole request must ARRIVE within 30 s (a stalled upload holds nothing forever).
    // connectionTimeout: a socket with no activity for 2 min is closed — far beyond the database's own
    // bounds (5 s lock wait, 15 s statement, 30 s idle transaction; db/client.ts), so it only ever catches
    // a handler stuck on something else.
    requestTimeout: 30_000,
    connectionTimeout: 120_000,
    // Fastify's default request/response serializers never include headers
    // or the body, so the session cookie and login password aren't logged
    // today — this redact list is defense-in-depth against a future change
    // (e.g. a debug log line that dumps `request`) reintroducing that leak.
    logger:
      env.NODE_ENV !== 'test'
        ? {
            redact: {
              paths: [
                'req.headers.cookie',
                'req.headers.authorization',
                'res.headers["set-cookie"]',
                'req.body.password',
                'req.body.pin',
                // The one-time sign-in code is a credential: never logged, anywhere.
                'req.body.code',
              ],
              censor: '[REDACTED]',
            },
            // The request line without its query string (lib/logSafeUrl.ts): a phone number in a query string
            // used to be written here beside the visitor's IP.
            serializers: { req: logSafeRequest },
          }
        : false,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  // In the test environment, every integration test file calls buildApp()
  // in its own beforeAll and vitest runs files concurrently — a small pool
  // per instance keeps the aggregate connection count well under
  // Postgres's max_connections even with many files running at once. See
  // db/client.ts's comment for the full story (a real intermittent-failure
  // root cause this fixes, not a defensive guess).
  // The database timeouts are probed, never assumed (db/client.ts probeSessionSettings): a setting the server
  // refuses is dropped and reported, and the API starts anyway.
  const probe = await probeSessionSettings(env.DATABASE_URL, overrides.sessionSettings);
  setLockTimeoutEnabled(probe.lockTimeout);
  const { db, close, applySession } = createDbClient(env.DATABASE_URL, {
    max: env.NODE_ENV === 'test' ? 3 : env.DB_POOL_MAX,
    session: probe.accepted,
  });
  app.decorate('db', db);
  app.decorate('sessionSecret', env.SESSION_SECRET);
  app.decorate('isProduction', env.NODE_ENV === 'production');
  app.decorate('sessionCookieSecure', sessionCookieSecure(env.NODE_ENV));
  app.decorate('otpSignInEnabled', env.OTP_SIGN_IN_ENABLED);
  const ipSalt = resolveIpSalt(env.OTP_IP_SALT, env.SESSION_SECRET);
  app.decorate('otpIpSalt', ipSalt.salt);
  app.decorate('reportError', createErrorReporter(env.ERROR_REPORTING_DSN));
  // A MISSING SALT never stops the API (guest checkout must not depend on it) — but it is REPORTED, not only logged
  // (owner, 2026-10-09: "otherwise I run on the stand-in key indefinitely and never find out").
  if (!ipSalt.fromEnv) {
    const message =
      'OTP_IP_SALT is not set — requesting IPs are being hashed with a stand-in key derived from SESSION_SECRET. Set OTP_IP_SALT on Railway (openssl rand -hex 32).';
    if (env.NODE_ENV !== 'test') app.log.warn(message);
    app.reportError(new Error(message), { source: 'startup', setting: 'OTP_IP_SALT' });
  }
  app.decorate('dbSessionProbe', probe);
  // LOUD, and not fatal: an error line per dropped setting in the Railway log, and one report to the error channel.
  for (const { setting, reason } of probe.dropped) {
    app.log.error({ setting, reason }, `DATABASE SETTING NOT APPLIED: ${setting} — the API is running WITHOUT it`);
  }
  if (probe.dropped.length > 0) {
    app.reportError(new Error(`Database settings not applied at startup: ${probe.dropped.map((d) => d.setting).join(', ')}`), {
      source: 'startup',
      dropped: probe.dropped,
    });
  } else if (env.NODE_ENV !== 'test') {
    app.log.info({ settings: probe.accepted, lock_timeout: true }, 'Database session settings applied');
  }
  // Said out loud at startup, because "configured" and "silently inert" looked identical from the
  // outside for as long as this has existed. A WARN when unset — it lands in the Railway log.
  if (env.NODE_ENV !== 'test') logErrorReportingStatus(env.ERROR_REPORTING_DSN, app.log);
  // Unreachable at boot: keep probing in the background, and apply the settings once the database answers.
  const stopRetry = probe.unreachable
    ? retrySessionProbe({
        probe: () => probeSessionSettings(env.DATABASE_URL, overrides.sessionSettings),
        onResolved: (later) => {
          applySession(later.accepted);
          setLockTimeoutEnabled(later.lockTimeout);
          app.dbSessionProbe = later;
          app.log.info({ settings: later.accepted, lock_timeout: later.lockTimeout, dropped: later.dropped }, 'Database reachable again — session settings applied');
        },
      })
    : () => {};
  // Retention: code requests (a phone number + an IP hash) are deleted 48 hours after they were made.
  const retention = scheduleOtpRetention(db, app.log, { mode: env.OTP_RETENTION, report: app.reportError });
  app.decorate('otpRetentionFirstRun', retention.firstRun);
  app.addHook('onClose', async () => {
    retention.stop();
    stopRetry();
    await retention.firstRun;
    await close();
  });

  await registerSecurity(app, env.CORS_ORIGIN);
  await registerOriginGuard(app, parseAllowedOrigins(env.CORS_ORIGIN));
  await app.register(cookie);
  await registerErrorHandler(app);

  app.get(
    '/health',
    {
      schema: {
        response: {
          200: z.object({ status: z.literal('ok') }),
        },
      },
    },
    async () => ({ status: 'ok' as const }),
  );

  await registerProductRoutes(app);
  await registerBoxRoutes(app);
  await registerOrderRoutes(app);

  await registerAdminAuthRoutes(app);
  await registerAdminUserRoutes(app);
  await registerAdminCatalogRoutes(app);
  await registerAdminBoxRoutes(app);
  await registerAdminOrderRoutes(app);
  await registerShippingRoutes(app);
  await registerSettingsRoutes(app);
  await registerAdminLocationRoutes(app);
  await registerAdminFinanceRoutes(app);
  await registerAdminSupplyRoutes(app);
  await registerAdminRecipeRoutes(app);
  await registerAdminReportsRoutes(app);
  await registerStaffAuthRoutes(app);
  await registerAdminStaffRoutes(app);
  await registerAdminInventoryRoutes(app);
  await registerPosRoutes(app);
  // OTP delivery. Real adapters are registered ONLY while OTP_SIGN_IN_ENABLED is on; off, CONSOLE is
  // all there is (production then offers no sign-in; development logs the code). With the switch on,
  // env.ts has already refused to start unless WhatsApp is fully configured.
  if (env.OTP_SIGN_IN_ENABLED && env.WHATSAPP_ACCESS_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID && env.WHATSAPP_OTP_TEMPLATE_NAME) {
    registerOtpDeliveryAdapter(
      createWhatsAppCloudAdapter({
        accessToken: env.WHATSAPP_ACCESS_TOKEN,
        phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID,
        templates: {
          en: { name: env.WHATSAPP_OTP_TEMPLATE_NAME, language: env.WHATSAPP_OTP_TEMPLATE_LANGUAGE_EN },
          ar: { name: env.WHATSAPP_OTP_TEMPLATE_NAME_AR ?? env.WHATSAPP_OTP_TEMPLATE_NAME, language: env.WHATSAPP_OTP_TEMPLATE_LANGUAGE_AR },
        },
      }),
    );
  }
  // A switch value nobody recognised: OFF, and said out loud (review #10) — never a crash.
  if (parseSwitch(env.OTP_SIGN_IN_ENABLED_RAW) === null) {
    app.log.warn(
      { value: String(env.OTP_SIGN_IN_ENABLED_RAW) },
      'OTP_SIGN_IN_ENABLED has a value that is not a recognised on/off spelling — treating it as OFF. Use true or false.',
    );
  }
  if (env.NODE_ENV !== 'test') {
    if (env.OTP_SIGN_IN_ENABLED) {
      app.log.info(
        {
          en: `${env.WHATSAPP_OTP_TEMPLATE_NAME} (${env.WHATSAPP_OTP_TEMPLATE_LANGUAGE_EN})`,
          ar: `${env.WHATSAPP_OTP_TEMPLATE_NAME_AR ?? env.WHATSAPP_OTP_TEMPLATE_NAME} (${env.WHATSAPP_OTP_TEMPLATE_LANGUAGE_AR})`,
        },
        'Customer sign-in: ON — codes are sent by WhatsApp, in the customer’s language',
      );
    } else {
      app.log.warn(
        env.NODE_ENV === 'production'
          ? 'Customer sign-in: OFF (OTP_SIGN_IN_ENABLED is not true) — sign-in is hidden; guest checkout is unaffected'
          : 'Customer sign-in: OTP_SIGN_IN_ENABLED is off — development: each code is written to this log, nothing is sent',
      );
    }
  }

  await registerAccountRoutes(app);

  return app;
}
