// Frontend counterpart to apps/api/src/lib/errorReporting.ts — same shape,
// same reasoning: a single place uncaught errors flow through, inert with
// no DSN configured, a generic JSON POST (no vendor SDK) once one is. See
// that file's header comment for how to swap in a real SDK later (e.g.
// @sentry/react) without touching any call site below.
// `content` (Discord) and `text` (Slack) exist so a plain incoming webhook works as
// a DSN with no extra setup — both reject a payload without their own field, and
// the fire-and-forget `.catch` below swallows the 400, which would leave monitoring
// that looks configured and reports nothing. Mirrors apps/api/src/lib/
// errorReporting.ts; see its comments. The summary is capped under Discord's
// 2000-character `content` limit for the same reason; `message` and `stack`
// still carry the full text.
const WEBHOOK_SUMMARY_MAX_CHARS = 1900;

function summarise(message: string): string {
  const summary = `FOKAK web error: ${message}`;
  return summary.length > WEBHOOK_SUMMARY_MAX_CHARS ? `${summary.slice(0, WEBHOOK_SUMMARY_MAX_CHARS - 1)}…` : summary;
}

/**
 * A DELIVERY FAILURE IS NOT ALLOWED TO BE SILENT. The `.catch(() => {})` below used to be the whole
 * story, and a non-2xx answer never reached it at all — `fetch` resolves on a 400. A refused payload,
 * a revoked webhook or a typo'd DSN all looked exactly like working monitoring, which is worse than
 * none: it is monitoring you believe in. Loud, never thrown — reporting a bug must not become a bug.
 */
function reportDeliveryFailure(dsn: string, detail: string): void {
  let host = 'the configured DSN';
  try {
    host = new URL(dsn).host;
  } catch {
    /* a malformed DSN is itself the failure being reported */
  }
  // Never the DSN itself — it is a secret webhook URL, and this goes to a browser console.
  console.error(`[fokak] ERROR REPORTING FAILED — nothing was delivered to ${host}: ${detail}`);
}

// NO FRAGMENT AND NO TRACKING CODE LEAVES IN A REPORT (owner, 2026-10-25). A guest's tracking link carries the order's
// lookup token after '#' precisely so that no server ever sees it — and this reporter used to send `location.href`,
// fragment included, to a third-party webhook. So the page address goes as origin + path only (no query either, the
// API's rule since 2026-10-25), and the WHOLE serialized body is then scrubbed, because a fragment or a pasted code can
// also arrive inside a message, a stack or a caller's `context`: every '#…' run is cut, and every run shaped like a
// lookup token (22 base64url characters, LOOKUP_TOKEN_REGEX) is removed. The cost is the odd CSS selector or
// 22-character name in a report. `errorReportingNoFragment.test.ts` fails if either can get through.
const FRAGMENT = /#[^\s"'<>\\]+/g;
const TOKEN_SHAPED = /(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{22}(?![A-Za-z0-9_-])/g;

export function scrubReport(serialized: string): string {
  return serialized.replace(FRAGMENT, '#[removed]').replace(TOKEN_SHAPED, '[removed]');
}

export function reportError(error: unknown, context: Record<string, unknown> = {}): void {
  const dsn = import.meta.env.VITE_ERROR_REPORTING_DSN;
  if (!dsn) return;

  const message = error instanceof Error ? error.message : String(error);
  const summary = summarise(message);
  const payload = {
    content: summary,
    text: summary,
    message,
    stack: error instanceof Error ? error.stack : undefined,
    context,
    service: 'fokak-web',
    url: `${window.location.origin}${window.location.pathname}`,
    timestamp: new Date().toISOString(),
  };

  // keepalive lets the request survive the page unloading (e.g. an error
  // during navigation away) — best-effort either way, never blocks the UI.
  fetch(dsn, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: scrubReport(JSON.stringify(payload)),
    keepalive: true,
  })
    .then((response) => {
      // A 400 from a webhook that refused the payload resolves HERE, not in `.catch` — which is
      // exactly how "configured but reporting nothing" used to look like success.
      if (!response.ok) reportDeliveryFailure(dsn, `the endpoint answered HTTP ${response.status}`);
    })
    .catch((cause) => reportDeliveryFailure(dsn, cause instanceof Error ? cause.message : String(cause)));
}

/**
 * Says, in the browser console, that uncaught errors go nowhere.
 *
 * Only in a DEVELOPMENT build: in production the same fact is said where someone would actually see
 * it — the Cloudflare build log, via the notice vite.config.ts prints when VITE_ERROR_REPORTING_DSN
 * is missing from a production build. Shouting at every visitor's console would not reach the owner.
 */
export function warnIfErrorReportingUnconfigured(): void {
  if (!import.meta.env.DEV) return;
  if (import.meta.env.VITE_ERROR_REPORTING_DSN) return;
  console.warn(
    '[fokak] Error reporting is OFF — VITE_ERROR_REPORTING_DSN is not set, so a crash in the browser pages nobody. ' +
      'It is a BUILD-TIME value: set it where the site is built (Cloudflare Pages) and rebuild. See docs/monitoring-options.md.',
  );
}

// Catches errors React's own render-time error boundary can't: uncaught
// synchronous errors outside React's render (event handlers, timers) and
// unhandled promise rejections. Call once at startup (main.tsx).
export function installGlobalErrorReporting(): void {
  window.addEventListener('error', (event) => {
    reportError(event.error ?? event.message, { source: 'window.onerror' });
  });
  window.addEventListener('unhandledrejection', (event) => {
    reportError(event.reason, { source: 'unhandledrejection' });
  });
}
