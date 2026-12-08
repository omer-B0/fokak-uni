// Discord rejects a `content` over 2000 characters with a 400, which the
// fire-and-forget `.catch` below would swallow — the same silent failure the
// `content`/`text` fields exist to avoid, just triggered by a long error message
// instead of a missing field. The full message and stack still travel untruncated
// in their own fields; only the human-readable summary is capped.
const WEBHOOK_SUMMARY_MAX_CHARS = 1900;

function summarise(message: string): string {
  const summary = `FOKAK API error: ${message}`;
  return summary.length > WEBHOOK_SUMMARY_MAX_CHARS ? `${summary.slice(0, WEBHOOK_SUMMARY_MAX_CHARS - 1)}…` : summary;
}

export type ErrorReporter = (error: unknown, context?: Record<string, unknown>) => void;

// Scaffolding for a real error-monitoring provider, not a provider itself —
// no paid dependency. `createErrorReporter` is the one place that decides
// what happens to an uncaught error; every call site (plugins/error-handler.ts,
// main.ts) just calls the returned function and never branches on whether a
// DSN is configured.
//
// With no DSN, the returned reporter is a true no-op (inert) — this is the
// state of every environment until ERROR_REPORTING_DSN is deliberately set
// (see .env.example). With a DSN, it POSTs a generic JSON payload to it —
// works with a self-hosted sink, a Slack/Discord incoming webhook, or any
// Sentry-compatible ingest URL, without pulling in a vendor SDK. To drop in
// a real SDK later (e.g. @sentry/node): call `Sentry.init({ dsn })` once
// where `createErrorReporter` is invoked (app.ts), and replace the `fetch`
// call below with `Sentry.captureException(error, { extra: context })` —
// every call site elsewhere is unaffected.
/**
 * A DELIVERY FAILURE IS NOT ALLOWED TO BE SILENT.
 *
 * The `.catch(() => {})` below used to be the whole story, and a non-2xx answer never reached it at
 * all — `fetch` resolves on a 400. So a Discord webhook refusing the payload, a revoked URL, or a
 * typo'd DSN all looked exactly like working monitoring. That is worse than no monitoring: it is
 * monitoring you believe in.
 *
 * It still never throws and never delays a response — reporting a bug must not become a bug. It is
 * LOUD instead: `console.error` with a distinctive prefix, so it is impossible to miss in a
 * development terminal and still lands in the Railway log in production.
 */
function reportDeliveryFailure(dsn: string, detail: string): void {
  const host = (() => {
    try {
      return new URL(dsn).host;
    } catch {
      return 'the configured DSN';
    }
  })();
  // Never the DSN itself: it is a secret webhook URL, and this line goes to a log aggregator.
  console.error(`[fokak] ERROR REPORTING FAILED — nothing was delivered to ${host}: ${detail}`);
}

export function createErrorReporter(dsn: string | undefined): ErrorReporter {
  if (!dsn) {
    return () => {};
  }

  return (error, context = {}) => {
    const message = error instanceof Error ? error.message : String(error);
    const stack = error instanceof Error ? error.stack : undefined;

    // `content` and `text` are here so a plain Discord or Slack incoming
    // webhook works as a DSN with no extra setup. Both refuse a payload
    // that carries only arbitrary fields — Discord requires `content` (or
    // `embeds`), Slack requires `text` — and would answer 400 to the
    // structured-only payload this used to send, which the fire-and-forget
    // `.catch` below would then swallow silently. The result would have
    // been a monitoring setup that looked configured and reported nothing,
    // which is worse than none at all.
    //
    // Every other field is kept alongside them, so a self-hosted sink or a
    // real SDK still gets the structured version.
    const summary = summarise(message);
    const payload = {
      content: summary,
      text: summary,
      message,
      stack,
      context,
      service: 'fokak-api',
      timestamp: new Date().toISOString(),
    };

    // Fire-and-forget: reporting a bug must never itself throw, delay a
    // response, or crash the process — that would be worse than not
    // reporting at all.
    fetch(dsn, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    })
      .then((response) => {
        // A 400 from a webhook that refused the payload resolves here, not in `.catch` — which is
        // exactly how "configured but reporting nothing" used to look like success.
        if (!response.ok) reportDeliveryFailure(dsn, `the endpoint answered HTTP ${response.status}`);
      })
      .catch((cause) => reportDeliveryFailure(dsn, cause instanceof Error ? cause.message : String(cause)));
  };
}

/**
 * One line at startup saying whether uncaught errors go anywhere. Unset is the state every
 * environment has been in since the scaffolding was written, and nothing said so — the only way to
 * find out was to read the source. A WARN, because "a production crash pages nobody" is a warning.
 */
export function logErrorReportingStatus(dsn: string | undefined, log: { info: (msg: string) => void; warn: (msg: string) => void }): void {
  if (dsn) {
    let host = 'the configured DSN';
    try {
      host = new URL(dsn).host;
    } catch {
      /* the env schema already validated it is a URL; this is belt and braces */
    }
    log.info(`Error reporting: ON — uncaught errors POST to ${host}`);
  } else {
    log.warn('Error reporting: OFF — ERROR_REPORTING_DSN is not set, so an uncaught error pages nobody. Set it on Railway (see docs/monitoring-options.md).');
  }
}
