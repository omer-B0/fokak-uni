// In-memory fixed-window rate limiter, keyed by caller-chosen strings (e.g.
// per-IP, per-email, per-order-number) so no single actor can exceed its
// own budget. Used by admin login (Phase 4) and the customer-facing
// payment-proof endpoint (Phase 5). Deliberately simple and process-local —
// Phase 6 revisits rate limiting more broadly (order creation too) and may
// need a shared store if this ever runs multiple instances; out of scope here.
type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

export function checkRateLimit(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const bucket = buckets.get(key);

  if (!bucket || now >= bucket.resetAt) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }

  if (bucket.count >= max) {
    return false;
  }

  bucket.count += 1;
  return true;
}

// Gives back one use of a key's budget — for an attempt that turned out not to count (e.g. a sign-in code that was
// never sent, review #2 2026-10-07). Never below zero; a key with no live bucket is left alone.
export function refundRateLimit(key: string): void {
  const bucket = buckets.get(key);
  if (bucket && bucket.count > 0 && Date.now() < bucket.resetAt) bucket.count -= 1;
}

// Test-only: clears all buckets so test cases don't interfere with each other.
export function resetRateLimits(): void {
  buckets.clear();
}
