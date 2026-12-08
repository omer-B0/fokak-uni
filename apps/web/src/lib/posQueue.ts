import type { CreatePosSaleRequest, CreatePosSaleResponse } from '@fokak/shared';
import { StaffApiError, staffApiPost } from './staffApiClient';

const STORAGE_KEY = 'fokak_pos_pending_sales';
// A sale the server REFUSED on sync. Kept on this device until a staff member deals with it; nothing in this
// module ever deletes an entry (2026-09-29). Before this, a refused sale was dropped from the queue with no record
// and no warning — a real sale, rung up offline and paid for, could simply vanish.
const REFUSED_KEY = 'fokak_pos_refused_sales';
// What each line WAS, for a human reading a refused sale later: the request itself carries only variant ids.
// Kept apart from the request so nothing extra is ever sent to the server.
const LABELS_KEY = 'fokak_pos_sale_labels';

export type SaleLineLabel = { nameEn: string; nameAr: string };

export type RefusedSale = {
  sale: CreatePosSaleRequest;
  refusedAt: string;
  status: number;
  code: string | null;
  message: string | null;
  // Set when a staff member marks it dealt with (with a note). The entry stays; it just stops being counted.
  handled: { at: string; note: string } | null;
};

// A booth device's own local retry queue. Per-viewer only (matches the
// general localStorage guidance — not shared across devices, not read back
// by anyone but this browser), which is exactly right here: each booth
// device queues its own unsynced sales, nothing more.
function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full/unavailable — the sale already rang up client-side;
    // losing the retry-queue entry is the least-bad failure here (a sale
    // must never be blocked by this).
  }
}

const readQueue = () => readJson<CreatePosSaleRequest[]>(STORAGE_KEY, []);
const writeQueue = (queue: CreatePosSaleRequest[]) => writeJson(STORAGE_KEY, queue);
const readRefused = () => readJson<RefusedSale[]>(REFUSED_KEY, []);
const writeRefused = (refused: RefusedSale[]) => writeJson(REFUSED_KEY, refused);

function removeFromQueue(idempotencyKey: string): void {
  writeQueue(readQueue().filter((sale) => sale.idempotencyKey !== idempotencyKey));
}

function forgetLabels(idempotencyKey: string): void {
  const labels = readJson<Record<string, Record<string, SaleLineLabel>>>(LABELS_KEY, {});
  if (!(idempotencyKey in labels)) return;
  delete labels[idempotencyKey];
  writeJson(LABELS_KEY, labels);
}

// Worth trying again later, as opposed to a refusal. No response at all (offline, DNS, a refused preflight), an
// expired staff session (401 — the sale syncs once someone logs back in), a timeout, rate limiting, or the server
// failing: none of these says anything about the sale itself.
export function isTransientFailure(error: unknown): boolean {
  if (!(error instanceof StaffApiError)) return true;
  return error.status === 401 || error.status === 408 || error.status === 429 || error.status >= 500;
}

function errorDetail(error: StaffApiError): { code: string | null; message: string | null } {
  const body = error.body as { error?: { code?: unknown; message?: unknown } } | undefined;
  const code = typeof body?.error?.code === 'string' ? body.error.code : null;
  const message = typeof body?.error?.message === 'string' ? body.error.message : null;
  return { code, message };
}

export function enqueueSale(sale: CreatePosSaleRequest, labels?: Record<string, SaleLineLabel>): void {
  if (labels) {
    const all = readJson<Record<string, Record<string, SaleLineLabel>>>(LABELS_KEY, {});
    all[sale.idempotencyKey] = labels;
    writeJson(LABELS_KEY, all);
  }
  writeQueue([...readQueue().filter((queued) => queued.idempotencyKey !== sale.idempotencyKey), sale]);
}

export function queueLength(): number {
  return readQueue().length;
}

// Queued (not yet synced) sales rung on one till — the close-till page must not close it while any are waiting.
export function queuedSalesForSession(cashSessionId: string): number {
  return readQueue().filter((sale) => sale.cashSessionId === cashSessionId).length;
}

export function saleLineLabels(idempotencyKey: string): Record<string, SaleLineLabel> {
  return readJson<Record<string, Record<string, SaleLineLabel>>>(LABELS_KEY, {})[idempotencyKey] ?? {};
}

export function listRefusedSales(): RefusedSale[] {
  return readRefused();
}

export function unhandledRefusedCount(): number {
  return readRefused().filter((entry) => entry.handled === null).length;
}

// Tries to record one sale right away. Returns the server's response on
// success. On a TRANSIENT failure (no response, an expired session, a
// server error — see isTransientFailure) it queues the sale and returns null
// instead of throwing, so ringing up a sale can never be blocked by
// connectivity. A real refusal (any other 4xx — an unknown variant, a closed
// till) is NOT queued and IS re-thrown: the staff member is standing there
// with the cart still on screen and needs to see it now.
export async function ringSale(
  sale: CreatePosSaleRequest,
  labels?: Record<string, SaleLineLabel>,
): Promise<CreatePosSaleResponse | null> {
  try {
    return await staffApiPost<CreatePosSaleResponse>('/pos/sales', sale);
  } catch (error) {
    if (!isTransientFailure(error)) throw error;
    enqueueSale(sale, labels);
    return null;
  }
}

// Drains the local queue against the server. Each sale is independently
// idempotent (idempotencyKey), so a partial drain that stops at the first
// transient failure is safe — the next trigger (reconnect event, the
// periodic timer, the next sale rung) picks up where this left off.
//
// A REFUSED sale is moved to the refused store — written there BEFORE it
// leaves the queue, so there is no moment at which it exists in neither —
// and the drain carries on: one bad sale must not hold up the rest.
export async function syncQueuedSales(): Promise<{ synced: number; remaining: number; refused: number }> {
  const queue = readQueue();
  let synced = 0;
  let refused = 0;
  for (const sale of queue) {
    try {
      await staffApiPost('/pos/sales', sale);
      removeFromQueue(sale.idempotencyKey);
      forgetLabels(sale.idempotencyKey);
      synced += 1;
    } catch (error) {
      if (isTransientFailure(error)) break; // still offline / signed out / server down — leave the rest queued
      const { code, message } = errorDetail(error as StaffApiError);
      writeRefused([
        ...readRefused().filter((entry) => entry.sale.idempotencyKey !== sale.idempotencyKey),
        { sale, refusedAt: new Date().toISOString(), status: (error as StaffApiError).status, code, message, handled: null },
      ]);
      removeFromQueue(sale.idempotencyKey);
      refused += 1;
    }
  }
  return { synced, remaining: readQueue().length, refused };
}

// Sends a refused sale back into the queue, unchanged or — when its till was closed before it synced — attached to
// the till that is open now. The idempotency key is kept: the server never created an order for it, and keeping it
// means a sync that races a retry still records the sale at most once. The time it was rung (`soldAt`) is kept too.
export function retryRefusedSale(idempotencyKey: string, overrides?: { cashSessionId?: string }): void {
  const entry = readRefused().find((candidate) => candidate.sale.idempotencyKey === idempotencyKey);
  if (!entry) return;
  const sale = overrides?.cashSessionId ? { ...entry.sale, cashSessionId: overrides.cashSessionId } : entry.sale;
  // Into the queue first, then out of the refused store: never neither.
  writeQueue([...readQueue().filter((queued) => queued.idempotencyKey !== idempotencyKey), sale]);
  writeRefused(readRefused().filter((candidate) => candidate.sale.idempotencyKey !== idempotencyKey));
}

// A staff member has dealt with a refused sale some other way (entered it by hand in the admin, confirmed it was
// never paid…). The entry is KEPT, with who-knows-why in the note; it only stops being counted as outstanding.
export function markRefusedSaleHandled(idempotencyKey: string, note: string): void {
  const trimmed = note.trim();
  if (!trimmed) throw new Error('A note is required to mark a refused sale handled');
  writeRefused(
    readRefused().map((entry) =>
      entry.sale.idempotencyKey === idempotencyKey
        ? { ...entry, handled: { at: new Date().toISOString(), note: trimmed } }
        : entry,
    ),
  );
}
