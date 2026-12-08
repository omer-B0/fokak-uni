import { AdminApiError } from './adminApiError';

// Admin API errors are the standard {"error":{"code","message","details"}}
// envelope (apps/api/src/plugins/error-handler.ts). A Zod validation failure
// (e.g. the "reason required to reject" refine) carries the useful message
// on details[0], not on the generic top-level message — prefer the specific
// one when it's there. Consolidated here from four near-identical copies
// that had drifted slightly (OrderDetailPage, SalesNewPage, RecipeDetailPage,
// InventoryPage) during the admin-panel consistency pass.
export function extractErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof AdminApiError && err.body && typeof err.body === 'object') {
    const body = err.body as { error?: { message?: string; details?: Array<{ message?: string }> } };
    return body.error?.details?.[0]?.message ?? body.error?.message ?? fallback;
  }
  return fallback;
}

// Plain language for the refusals that used to LOOK like success.
//
// The bug this exists for: the admin image-URL pass in September 2026 appeared to go through and
// production kept the old values. A write from a hostname that is not in the API's CORS_ORIGIN is
// refused — 403 FORBIDDEN_ORIGIN if it reaches the server, or, more often, a browser CORS failure
// where `fetch` itself rejects and there is no response to read at all. Neither said anything an
// admin could act on, and the field went on showing the value they had typed.
//
// So: name the cause, and say what to do about it. "Update failed." is not a fix.
export function describeAdminError(err: unknown, fallback: string): string {
  if (err instanceof AdminApiError) {
    const body = err.body as { error?: { code?: string; message?: string; details?: Array<{ message?: string }> } } | undefined;
    const code = body?.error?.code;
    // Deleting a product that has orders, stock or costing behind it (the page checks first; this is the race).
    if (code === 'PRODUCT_HAS_HISTORY') {
      return "This product has history (orders, stock or costing), so it can't be deleted. Archive it instead. Nothing was deleted.";
    }
    // A STAFF account refused an OWNER-only action (settings) — the account, not the address, is the reason
    // (2026-10-09: this used to be described as the origin problem below).
    if (code === 'FORBIDDEN') return "This needs the owner's account — yours is not allowed to do it. Nothing was saved.";
    if (code === 'FORBIDDEN_ORIGIN' || err.status === 403) {
      return 'The API refused this save because of where this page is being served from. Open the admin at https://fokak.net/admin and try again — nothing was saved.';
    }
    if (err.status === 401) return 'Your session has expired. Sign in again — nothing was saved.';
    if (err.status === 409) return body?.error?.message ?? 'That conflicts with the current state. Nothing was saved.';
    // THE SERVER WAS BUSY (2026-10-05): a deadlock or a lock/statement timeout. Retryable, and the API says
    // whether anything was saved — it only claims "nothing" when the work was one transaction that rolled
    // back. An admin who clicked "Verify payment" must know whether the money was recorded before clicking
    // again.
    if (code === 'BUSY_NOTHING_SAVED') return 'The server was busy. NOTHING WAS SAVED — try again in a moment.';
    if (code === 'BUSY_CHECK_FIRST') {
      return 'The server was busy and this may not have finished. Reload the page and check what was saved before trying again.';
    }
    // Any other server failure. "Nothing was saved" used to be said for every 500 — not true for a handler that
    // makes separate writes outside a transaction. Now only when the API says so.
    if (err.status >= 500) {
      const details = (body?.error as { details?: { nothingSaved?: boolean } } | undefined)?.details;
      return details?.nothingSaved
        ? 'The server failed while saving. Nothing was saved — try again in a moment.'
        : 'The server failed while saving, and part of it may have been saved. Reload the page and check before trying again.';
    }
    return body?.error?.details?.[0]?.message ?? body?.error?.message ?? fallback;
  }
  // `fetch` itself rejected: offline, DNS, or — the case that started this — a CORS preflight the
  // browser refused, where there is no response to inspect. This is the most silent failure of all,
  // because every per-page `catch` treats it like any other error.
  if (err instanceof TypeError) {
    // Not "nothing was saved": that holds when the request never left (a refused preflight, offline), not when
    // the connection dropped after the server had already saved it.
    return 'Could not reach the API — check the connection, or whether this page is allowed to talk to it. The save may not have gone through: reload the page and check before trying again.';
  }
  return fallback;
}
