import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LanguageProvider } from '../../../i18n/provider';
import type { MenuCategory } from '../../../lib/menuCategories';
import LandingHero from '../LandingHero';
import StickyCategoryTabs, { TAB_BAR_HEIGHT, tabOrder } from '../StickyCategoryTabs';
import en from '../../../i18n/en.json';
import ar from '../../../i18n/ar.json';

// Landing and Build a Box, round 2 (owner, 2026-11-30): sticky category tabs, MENU first in the nav, the hero's marks, the
// headings' pop, wider card spacing.
const read = (path: string) => readFileSync(resolve(process.cwd(), 'src', path), 'utf8');
const css = read('styles/index.css');
const SLUGS = ['cookies', 'brownies', 'bites', 'cookie-fries', 'sauces', 'drinks'];
const cats = (slugs = SLUGS): MenuCategory[] =>
  slugs.map((slug) => ({ slug, nameEn: slug, nameAr: slug, products: [], photo: null })) as unknown as MenuCategory[];
const withLanguage = (node: React.ReactNode, language: 'en' | 'ar' = 'en') => {
  window.localStorage.setItem('fokak.language', language);
  return render(
    <MemoryRouter>
      <LanguageProvider>{node}</LanguageProvider>
    </MemoryRouter>,
  );
};
beforeEach(() => window.localStorage.clear());
afterEach(() => document.documentElement.style.removeProperty('--catnav-h'));

describe('1 — sticky category tabs', () => {
  it('the main categories first, then drinks and sauces', () => {
    const order = tabOrder(cats(['sauces', 'cookies', 'drinks', 'brownies', 'bites', 'cookie-fries'])).map((c) => c.slug);
    expect(order).toEqual(['cookies', 'brownies', 'bites', 'cookie-fries', 'drinks', 'sauces']);
  });
  it('the current category is unmistakable: a filled TEAL sticker with navy words (round 7), not an underline', () => {
    withLanguage(<StickyCategoryTabs categories={cats()} selected="bites" />);
    const active = document.querySelectorAll('[aria-current="true"]');
    expect(active).toHaveLength(1);
    expect(active[0]!.getAttribute('data-category-tab')).toBe('bites');
    expect(active[0]!.className).toMatch(/bg-fokak-teal/);
    expect(active[0]!.className).toMatch(/text-fokak-navy/);
    expect(active[0]!.className).not.toMatch(/underline/);
  });
  it('hidden and out of the tab order until the menu reaches the top; the arrival point clears the bar', () => {
    withLanguage(<StickyCategoryTabs categories={cats()} selected="cookies" />);
    const bar = document.querySelector('[data-category-tabs]')!;
    expect(bar.closest('main, #root')).toBeNull(); // page chrome, outside the page's bands
    expect(bar.hasAttribute('data-pinned')).toBe(false);
    expect(bar.getAttribute('aria-hidden')).toBe('true');
    bar.querySelectorAll('a').forEach((a) => expect(a.getAttribute('tabindex')).toBe('-1'));
    expect(document.documentElement.style.getPropertyValue('--catnav-h')).toBe(`${TAB_BAR_HEIGHT}px`);
    expect(read('features/catalog/ProductGrid.tsx')).toContain('var(--catnav-h,0px)');
    expect(css).toMatch(/\.category-tabs \{[^}]*translate: 0 -110%/);
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{\s*\.category-tabs,/);
  });
});

describe('2 — MENU, first in the nav', () => {
  it('is the first link in the desktop and the phone nav, going to /#menu; the logo still goes to /', () => {
    const layout = read('components/layout/Layout.tsx');
    const menuLink = /<Link\s+to="\/#menu"\s+data-nav-menu/;
    const desktop = layout.slice(layout.indexOf('const navLinks = ('));
    expect(desktop.search(menuLink)).toBeGreaterThan(0);
    expect(desktop.search(menuLink)).toBeLessThan(desktop.indexOf('<Link to="/build-a-box"'));
    const phone = layout.slice(layout.indexOf('<nav className="relative flex flex-1 flex-col'));
    expect(phone.search(menuLink)).toBeGreaterThan(0);
    expect(phone.search(menuLink)).toBeLessThan(phone.indexOf('<Link to="/build-a-box"'));
    expect(en['nav.menu']).toBe('Menu');
    expect(ar['nav.menu']).toBe('المنيو');
  });
});

describe('5 — the hero is less tidy', () => {
  it('low-contrast brand marks in the empty purple, decorative only', () => {
    const { container } = withLanguage(<LandingHero categories={cats()} selected="cookies" />);
    const layers = container.querySelectorAll('[data-hero-marks]');
    expect(layers.length).toBeGreaterThanOrEqual(2);
    layers.forEach((layer) => expect(layer.getAttribute('aria-hidden')).toBe('true'));
    container.querySelectorAll<SVGElement>('[data-hero-mark]').forEach((mark) => {
      expect(Number(mark.style.opacity)).toBeLessThanOrEqual(0.3);
    });
  });
  it('the product cards have more room between them', () => {
    const grid = read('features/catalog/ProductGrid.tsx');
    expect(grid).toMatch(/gap-y-5 pb-16 sm:grid-cols-2 sm:gap-y-28 lg:grid-cols-3 lg:gap-x-12 lg:gap-y-36 xl:gap-x-20/);
  });
});

describe('6 — the pop, for the text that earns it', () => {
  it('the hero lines pop like the speech bubble (overshoot curve); section headings pop once as they arrive', () => {
    expect(css).toMatch(/\.hero-pop \{[^}]*text-pop 460ms cubic-bezier\(0\.34, 1\.56, 0\.64, 1\)/);
    for (const file of ['features/catalog/ProductGrid.tsx', 'features/catalog/BoxEntryBand.tsx', 'features/box-builder/BoxBuilderPage.tsx']) {
      expect(read(file)).toMatch(/usePopIn/);
    }
  });
  it('nothing is ever hidden waiting for it: the hidden state lives only inside no-preference motion', () => {
    const noPref = css.slice(css.indexOf('THE POP-IN'));
    const block = noPref.slice(noPref.indexOf('@media (prefers-reduced-motion: no-preference)'));
    expect(block).toContain('.pop-ready:not([data-popped])');
    expect(css.indexOf('.pop-ready:not([data-popped])')).toBeGreaterThan(css.indexOf('@media (prefers-reduced-motion: no-preference) {\n  .hero-pop'));
  });
  it('a heading is revealed by the observer', async () => {
    const observed: Array<(entries: Array<{ isIntersecting: boolean }>) => void> = [];
    const original = window.IntersectionObserver;
    window.IntersectionObserver = class {
      constructor(callback: (entries: Array<{ isIntersecting: boolean }>) => void) {
        observed.push(callback);
      }
      observe() {}
      disconnect() {}
    } as unknown as typeof IntersectionObserver;
    try {
      const { usePopIn } = await import('../../../lib/usePopIn');
      function Heading() {
        return <h2 ref={usePopIn<HTMLHeadingElement>()}>Hi</h2>;
      }
      const { container } = render(<Heading />);
      const h2 = container.querySelector('h2')!;
      expect(h2.classList.contains('pop-ready')).toBe(true);
      act(() => observed[0]!([{ isIntersecting: true }]));
      expect(h2.hasAttribute('data-popped')).toBe(true);
    } finally {
      window.IntersectionObserver = original;
    }
  });
});
