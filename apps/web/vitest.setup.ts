import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';

// vitest.config.ts doesn't set `test.globals: true` (every test file imports
// describe/it/expect/vi from 'vitest' explicitly instead), so
// @testing-library/react's own auto-cleanup — which only registers itself
// when it finds a global `afterEach` — never fires. Without this, multiple
// `it` blocks in one render-heavy test file leak DOM nodes between tests
// (surfaced by OrderDetailPage.test.tsx's second test seeing two "Mark
// FAILED" buttons: one left over from the first test's render).
afterEach(cleanup);

// Node 22+'s experimental built-in `localStorage` global can shadow jsdom's
// own implementation (observed as `window.localStorage` being `undefined`
// under Node 26), which breaks every test that touches it — the cart store
// and language provider both persist to localStorage. Installing a small,
// deterministic in-memory polyfill sidesteps that Node-version-specific
// conflict entirely rather than depending on a CLI flag.
class MemoryStorage implements Storage {
  private store = new Map<string, string>();

  get length(): number {
    return this.store.size;
  }

  clear(): void {
    this.store.clear();
  }

  getItem(key: string): string | null {
    return this.store.has(key) ? this.store.get(key)! : null;
  }

  key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null;
  }

  removeItem(key: string): void {
    this.store.delete(key);
  }

  setItem(key: string, value: string): void {
    this.store.set(key, String(value));
  }
}

Object.defineProperty(window, 'localStorage', {
  value: new MemoryStorage(),
  writable: true,
  configurable: true,
});
