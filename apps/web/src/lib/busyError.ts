import { ApiError } from './apiClient';

// THE SERVER WAS BUSY (2026-10-05): the API answers a deadlock or a lock/statement timeout with a retryable
// 503 that says whether anything was saved (apps/api/src/lib/dbErrors.ts). A customer must hear which:
// "nothing was saved, try again" — or, when the API cannot promise that, "check before trying again".
// Returns the i18n key to show, or null for any other failure.
export type BusyMessageKey = 'errors.busyNothingSaved' | 'errors.busyCheckFirst';

// THE ONE MAPPING from a busy code to its message (cloud review #4, 2026-10-09): the storefront's ApiError and the
// account pages' AccountApiError carry the code in different places, so each extracts it and calls this — a new busy
// code or a renamed key is changed here once, never in one surface and missed in the other.
export function busyKeyFromCode(code: string | undefined | null): BusyMessageKey | null {
  if (code === 'BUSY_NOTHING_SAVED') return 'errors.busyNothingSaved';
  if (code === 'BUSY_CHECK_FIRST') return 'errors.busyCheckFirst';
  return null;
}

export function busyMessageKey(error: unknown): BusyMessageKey | null {
  if (!(error instanceof ApiError) || error.status !== 503) return null;
  return busyKeyFromCode((error.body as { error?: { code?: string } } | undefined)?.error?.code);
}
