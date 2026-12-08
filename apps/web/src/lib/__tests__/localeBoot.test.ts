import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

// THE LOCALE BOOT (owner, 2026-11-26): Arabic visits must not download Latin fonts they never render. Two causes, both
// fixed by the inline script in index.html's <head>: a static Latin preload, and a first render laid out under
// lang="en" before React switched to Arabic. It is INLINE (a separate file in <head> costs a render-blocking round
// trip), so this reads THE script out of index.html and runs it.
const web = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const html = readFileSync(resolve(web, 'index.html'), 'utf-8');
const head = html.slice(0, html.indexOf('</head>'));
const inline = [...head.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!);

function boot(language: string | null): string[] {
  document.head.innerHTML = '';
  document.documentElement.setAttribute('lang', 'en');
  document.documentElement.setAttribute('dir', 'ltr');
  if (language === null) window.localStorage.removeItem('fokak.language');
  else window.localStorage.setItem('fokak.language', language);
  new Function(inline[0]!)();
  return [...document.head.querySelectorAll('link[rel="preload"]')].map((link) => {
    expect(link.getAttribute('as')).toBe('font');
    expect(link.getAttribute('crossorigin')).toBe('anonymous');
    return link.getAttribute('href')!;
  });
}
const docLang = () => [document.documentElement.lang, document.documentElement.dir];

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.removeItem('fokak.language');
});

describe('the locale boot', () => {
  it('is ONE inline script in <head> — no external script, no static font preload', () => {
    expect(inline).toHaveLength(1);
    expect(head).not.toMatch(/<script[^>]*\bsrc=/);
    expect(html).not.toMatch(/rel="preload"[^>]*as="font"/);
    expect(existsSync(resolve(web, 'public/locale-boot.js'))).toBe(false);
    expect(Buffer.byteLength(inline[0]!)).toBeLessThan(1500);
  });

  it('preloads only the Latin faces for English, and for a first visit (no stored language = English)', () => {
    const latin = ['/fonts/montserrat-variable-normal-latin.woff2', '/fonts/baloo-2-800-normal-latin.woff2'];
    expect(boot('en')).toEqual(latin);
    expect(boot(null)).toEqual(latin);
    expect(docLang()).toEqual(['en', 'ltr']);
  });

  it('for Arabic: sets lang="ar" dir="rtl" before the first render, and preloads only Arabic faces', () => {
    const preloads = boot('ar');
    expect(docLang()).toEqual(['ar', 'rtl']);
    expect(preloads).toEqual(['/fonts/cairo-400-normal-arabic.woff2', '/fonts/baloo-bhaijaan-2-800-normal-arabic.woff2']);
    expect(preloads.join()).not.toMatch(/montserrat|baloo-2-|latin/);
  });

  it('names files that exist', () => {
    for (const href of [...boot('en'), ...boot('ar')]) {
      expect(existsSync(resolve(web, 'public', href.slice(1))), href).toBe(true);
    }
  });

  // FAIL-SAFE: whatever goes wrong, nothing escapes and the document keeps what it shipped with (English, LTR) —
  // exactly the state the provider has always started from.
  it('storage blocked (it throws): no error escapes, the page stays English as shipped', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    expect(() => boot(null)).not.toThrow();
    expect(docLang()).toEqual(['en', 'ltr']);
  });

  it('the DOM refusing a preload (it throws): no error escapes and no half-state the provider would not set', () => {
    vi.spyOn(document.head, 'appendChild').mockImplementation(() => {
      throw new Error('refused');
    });
    expect(() => boot('en')).not.toThrow();
    expect(docLang()).toEqual(['en', 'ltr']);
    expect(() => boot('ar')).not.toThrow();
    // lang/dir are set before the preloads, to the same values the provider sets a moment later.
    expect(docLang()).toEqual(['ar', 'rtl']);
  });

  it('the shipped document is a sensible default on its own (script blocked or JS off): English, LTR', () => {
    expect(html).toMatch(/<html lang="en" dir="ltr">/);
  });

  // A shared product link carries ?lang= (2026-12-06, lib/langParam.ts): it wins over the stored choice, both ways.
  it("a link's ?lang= wins over the stored language; an unknown value falls back to the stored one", () => {
    const at = (search: string) => window.history.replaceState(null, '', `/products/7etta${search}`);
    try {
      at('?lang=ar');
      boot('en');
      expect(docLang()).toEqual(['ar', 'rtl']);
      at('?x=1&lang=en');
      boot('ar');
      expect(docLang()).toEqual(['en', 'ltr']);
      at('?lang=fr');
      boot('ar');
      expect(docLang()).toEqual(['ar', 'rtl']);
      at('?language=ar');
      boot(null);
      expect(docLang()).toEqual(['en', 'ltr']);
    } finally {
      window.history.replaceState(null, '', '/');
    }
  });

  it("this visit's link language (sessionStorage) wins over the saved choice when there is no ?lang=", () => {
    try {
      window.sessionStorage.setItem('fokak.languageThisVisit', 'ar');
      boot('en');
      expect(docLang()).toEqual(['ar', 'rtl']);
      window.sessionStorage.setItem('fokak.languageThisVisit', 'en');
      boot('ar');
      expect(docLang()).toEqual(['en', 'ltr']);
    } finally {
      window.sessionStorage.removeItem('fokak.languageThisVisit');
    }
  });
});
