import { act, fireEvent, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../../i18n/provider';
import en from '../../../i18n/en.json';
import ar from '../../../i18n/ar.json';
import { PLACEHOLDER_COPY_KEYS } from '../../../i18n/placeholderCopy';
import type { MenuCategory } from '../../../lib/menuCategories';
import LandingHero from '../LandingHero';

// THE COIN HINT (owner, 2026-12-04, option B): from lg the smiley says "Pick a flavour — I'll show you!" until the
// visitor first uses a coin; never below lg; never again in that browser once a coin was used.
const SLUGS = ['cookies', 'brownies', 'bites', 'cookie-fries', 'sauces', 'drinks'];
const cats = (): MenuCategory[] => SLUGS.map((slug, index) => ({ slug, nameEn: slug, nameAr: slug, sortOrder: index, products: [] })) as unknown as MenuCategory[];
const desktop = (wide: boolean) =>
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: wide && query === '(min-width: 1024px)', media: query, addEventListener() {}, removeEventListener() {} }));
const hero = (language: 'en' | 'ar' = 'en') => {
  window.localStorage.setItem('fokak.language', language);
  return render(
    <MemoryRouter>
      <LanguageProvider>
        <LandingHero categories={cats()} selected="cookies" />
      </LanguageProvider>
    </MemoryRouter>,
  );
};
const hints = (container: HTMLElement) => container.querySelectorAll('[data-smiley-bubble="hint"]');

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the coin hint', () => {
  it('appears beside the ring on a desktop first visit, in both languages, and stays until a coin is used', () => {
    desktop(true);
    for (const language of ['en', 'ar'] as const) {
      window.localStorage.clear();
      const { container, unmount } = hero(language);
      expect(hints(container)).toHaveLength(0);
      act(() => vi.advanceTimersByTime(1000));
      const bubbles = hints(container);
      expect(bubbles).toHaveLength(1); // the ring's bubble only — the phone's never carries it
      expect(bubbles[0]!.textContent).toBe((language === 'en' ? en : ar)['catalog.ringHint']);
      act(() => vi.advanceTimersByTime(60_000));
      expect(hints(container)).toHaveLength(1); // no timeout: it waits for the visitor
      unmount();
    }
  });

  it('hovering a coin replaces it, and from then on this browser never sees it', () => {
    desktop(true);
    const first = hero();
    act(() => vi.advanceTimersByTime(1000));
    const coin = first.container.querySelector<HTMLElement>('[data-ring-category="bites"]')!;
    act(() => fireEvent.pointerEnter(coin, { pointerType: 'mouse' }));
    expect(hints(first.container)).toHaveLength(0);
    expect(first.container.querySelector('[data-smiley-bubble="hover"]')).not.toBeNull();
    first.unmount();
    window.sessionStorage.clear(); // a new visit
    const second = hero();
    act(() => vi.advanceTimersByTime(10_000));
    expect(hints(second.container)).toHaveLength(0);
  });

  it('appears when the menu arrives AFTER the hero mounted (the real order: the hero renders before the menu loads)', () => {
    desktop(true);
    window.localStorage.setItem('fokak.language', 'en');
    const tree = (categories: MenuCategory[]) => (
      <MemoryRouter>
        <LanguageProvider>
          <LandingHero categories={categories} selected={null} />
        </LanguageProvider>
      </MemoryRouter>
    );
    const { container, rerender } = render(tree([]));
    act(() => vi.advanceTimersByTime(2000));
    expect(hints(container)).toHaveLength(0); // no ring yet
    rerender(tree(cats()));
    act(() => vi.advanceTimersByTime(1000));
    expect(hints(container)).toHaveLength(1);
  });

  it('never shows below lg, where the coins are not drawn', () => {
    desktop(false);
    const { container } = hero();
    act(() => vi.advanceTimersByTime(10_000));
    expect(hints(container)).toHaveLength(0);
  });

  it("a returning visitor's greeting goes first, then the hint", () => {
    desktop(true);
    window.localStorage.setItem('fokak.hasVisited', '1');
    const { container } = hero();
    act(() => vi.advanceTimersByTime(1200));
    expect(container.querySelector('[data-smiley-bubble="returning"]')).not.toBeNull();
    expect(hints(container)).toHaveLength(0);
    act(() => vi.advanceTimersByTime(5000));
    expect(hints(container)).toHaveLength(1);
  });

  it('its copy is a placeholder (the Arabic is not the owner’s)', () => {
    expect(PLACEHOLDER_COPY_KEYS).toContain('catalog.ringHint');
  });
});
