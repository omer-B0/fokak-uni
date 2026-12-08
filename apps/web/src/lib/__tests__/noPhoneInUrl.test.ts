import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Owner, 2026-10-25: A PHONE NUMBER NEVER TRAVELS IN A URL. The storefront used to put the customer's phone in the
// query string of /orders/lookup and /orders/team-score/personal, and the API's request log writes the URL beside the
// visitor's IP. Every source file is read; a request path or page link that builds a phone into its URL fails.
const src = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : files(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

describe('no phone number in any URL the storefront builds', () => {
  const sources = files(src).map((path) => ({ path: path.slice(src.length + 1), text: readFileSync(path, 'utf-8') }));

  it('reads the real source, so this cannot pass against nothing', () => {
    expect(sources.length).toBeGreaterThan(50);
    expect(sources.some((s) => s.path.endsWith('OrderLookupPage.tsx'))).toBe(true);
  });

  it('no string builds a phone into a query string or a path', () => {
    const offenders: string[] = [];
    for (const { path, text } of sources) {
      // A query parameter named phone, or a phone value interpolated into a string that starts like a URL path.
      for (const m of text.matchAll(/['"`]\/[^'"`\n]*([?&]phone=|\$\{[^}]*phone[^}]*\})[^'"`\n]*['"`]/gi)) offenders.push(`${path}: ${m[0]}`);
    }
    expect(offenders).toEqual([]);
  });

  // Since 2026-10-25 a guest's order opens by its lookup token, in a POST body; the tracking link carries it after '#',
  // which no browser sends to a server. (My Team Score, a third phone-in-URL caller, was removed the same day.)
  it('the tracking page, the confirmation page and the payment panel send the token in a POST body, never a URL', () => {
    const read = (end: string) => sources.find((s) => s.path.endsWith(end))!.text;
    expect(read('OrderLookupPage.tsx')).toContain("apiPost<OrderSummary>('/orders/track', { token })");
    expect(read('useOrderStatusPolling.ts')).toContain("apiPost<OrderSummary>('/orders/track', { token })");
    expect(read('PaymentPanel.tsx')).toContain("apiPost<OrderSummary>('/orders/track/payment-proof', { token, reference: reference.trim() })");
    expect(read('trackingLink.ts')).toContain('/orders/track#${token}');
    for (const { path, text } of sources) expect(text, path).not.toMatch(/['"`]\/orders\/lookup['"`]\s*,\s*\{\s*orderNumber/);
  });
});
