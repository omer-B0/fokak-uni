import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, fireEvent, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../../i18n/provider';
import { CATEGORY_LABEL_TONE } from '../../../lib/cardTone';
import { fly } from '../../../lib/flight';
import type { MenuCategory } from '../../../lib/menuCategories';
import { pickLine, SMILEY_LINES, SMILEY_LINES_STATUS } from '../../../lib/smileyLines';
import { isQuickView } from '../../../lib/quickView';
import LandingHero, { ringPlacement } from '../LandingHero';
import { GAP, placeShapes } from '../../../components/ui/EdgeShapes';

// Round 7 (owner, 2026-11-29): arriving at a category, the ring's order, the smiley speaking, the shared-element flight
// and the quick view, the brand cursor and the cart's own transition.
const read = (path: string) => readFileSync(resolve(process.cwd(), 'src', path), 'utf8');
const css = read('styles/index.css');
const SLUGS = ['cookies', 'brownies', 'bites', 'cookie-fries', 'sauces', 'drinks'];
const cats = (): MenuCategory[] => SLUGS.map((slug, index) => ({ slug, nameEn: slug, nameAr: slug, sortOrder: index, products: [] })) as unknown as MenuCategory[];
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
beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});
afterEach(() => vi.useRealTimers());

describe('1 — arriving at a category shows where you are', () => {
  it('#menu starts at the HEADING (so "Cookies" is on screen), with the box card right under it', () => {
    const grid = read('features/catalog/ProductGrid.tsx');
    const menuAt = grid.indexOf('id="menu"');
    expect(menuAt).toBeGreaterThan(0);
    expect(menuAt).toBeLessThan(grid.indexOf('<h2 id="menu-heading"'));
    expect(grid.indexOf('<h2 id="menu-heading"')).toBeLessThan(grid.indexOf('{withBoxCard && <BoxCard'));
    expect(grid).toMatch(/\[scroll-margin-top:calc\(var\(--header-h\)\+var\(--catnav-h,0px\)-0\.5rem\)\]/);
  });
  it('the box card is short enough to be WHOLE on a phone: horizontal, a small tray', () => {
    const grid = read('features/catalog/ProductGrid.tsx');
    expect(grid).toMatch(/data-box-card\s+className="[^"]*\bw-full\b[^"]*items-center/);
    expect(grid).toMatch(/aspect-square w-16 shrink-0/);
  });
});

describe('2 — the ring (rearranged 2026-11-30: sizes by role, tilted, clustered, each tile on the other colour)', () => {
  const at = Object.fromEntries(SLUGS.map((slug, i) => [slug, ringPlacement(SLUGS)[i]!]));
  it('cookies and brownies are large, bites and fries medium, sauces and drinks small — obviously', () => {
    for (const big of ['cookies', 'brownies']) for (const mid of ['bites', 'cookie-fries']) expect(at[big]!.size - at[mid]!.size).toBeGreaterThanOrEqual(4);
    for (const mid of ['bites', 'cookie-fries']) for (const small of ['sauces', 'drinks']) expect(at[mid]!.size - at[small]!.size).toBeGreaterThanOrEqual(4);
  });
  it('nothing is upright, and no two tilt alike', () => {
    const tilts = SLUGS.map((slug) => at[slug]!.rotate);
    tilts.forEach((tilt) => expect(Math.abs(tilt)).toBeGreaterThanOrEqual(3));
    expect(new Set(tilts).size).toBe(tilts.length);
  });
  it('the main four sit above the two add-ons', () => {
    const mains = ['cookies', 'brownies', 'bites', 'cookie-fries'].map((slug) => at[slug]!.y);
    const addons = ['sauces', 'drinks'].map((slug) => at[slug]!.y);
    expect(Math.max(...mains)).toBeLessThan(Math.min(...addons));
  });
  it('no tile sits on its own colour: teal tiles on the purple (start) half, purple tiles on the teal (end) half (round 7)', () => {
    for (const slug of SLUGS) {
      const tone = CATEGORY_LABEL_TONE[slug];
      if (tone === 'teal') expect(at[slug]!.x).toBeLessThan(50);
      if (tone === 'purple') expect(at[slug]!.x).toBeGreaterThan(50);
    }
    const { container } = hero();
    expect([...container.querySelectorAll('[data-ring-tile]')].map((t) => t.getAttribute('data-ring-tile'))).toEqual(SLUGS.map((slug) => CATEGORY_LABEL_TONE[slug]));
  });
  it('any other set of categories falls back to an even, upright circle', () => {
    const places = ringPlacement(['a', 'b', 'c', 'd']);
    expect(places.map((p) => Math.round(p.x))).toEqual([50, 91, 50, 9]);
    expect(places.every((p) => p.rotate === 0)).toBe(true);
  });
});

describe('4 — the smiley speaks', () => {
  it('the lines are Omar’s, word for word, marked as placeholder', () => {
    expect(SMILEY_LINES_STATUS).toBe('placeholder');
    expect(SMILEY_LINES.hover.cookies!.map((l) => l.ar)).toEqual(['اختيار صح', 'أكيد طبعًا', 'الكلاسيك', 'مش بيغلط']);
    expect(SMILEY_LINES.hover['cookie-fries']!.map((l) => l.en)).toEqual(['Dip required.', 'Sharing? Sure you are.', "Don't forget the sauce.", 'Bored?']);
    expect(SMILEY_LINES.hover.drinks!.map((l) => l.ar)).toEqual(['نزّلها بحاجة ساقعة', 'عطشان؟', 'حاجة ساقعة؟']);
    expect(SMILEY_LINES.returning.map((l) => l.ar)).toEqual(['وحشناك بالسرعة دي؟', 'رجعت بسرعة؟']);
    for (const lines of [...Object.values(SMILEY_LINES.hover), SMILEY_LINES.returning]) {
      for (const line of lines) expect(line.en.split(/\s+/).length).toBeLessThanOrEqual(5);
    }
  });
  it('never the same line twice running', () => {
    const lines = SMILEY_LINES.hover.cookies!;
    let previous: number | null = null;
    for (let i = 0; i < 200; i += 1) {
      const next = pickLine(lines, previous);
      expect(next).not.toBe(previous);
      previous = next;
    }
  });
  it('hovering a tile pops a bubble on the side AWAY from it, and it goes when the hover ends', () => {
    vi.useFakeTimers();
    const { container } = hero();
    const bites = container.querySelector<HTMLElement>('[data-ring-category="bites"]')!; // up and to the RIGHT in English
    act(() => fireEvent.pointerEnter(bites, { pointerType: 'mouse' }));
    const bubble = container.querySelector<HTMLElement>('[data-smiley-bubble="hover"]')!;
    expect(bubble.getAttribute('data-side')).toBe('left');
    expect(SMILEY_LINES.hover.bites!.map((l) => l.en)).toContain(bubble.textContent);
    act(() => fireEvent.pointerLeave(bites));
    act(() => vi.advanceTimersByTime(200));
    expect(container.querySelector('[data-smiley-bubble]')).toBeNull();
  });
  it('greets a RETURNING visitor once on load; a first visit, a second load in the same visit, or a blocked store gets nothing', () => {
    vi.useFakeTimers();
    const first = hero();
    act(() => vi.advanceTimersByTime(1200));
    expect(first.container.querySelector('[data-smiley-bubble="returning"]')).toBeNull(); // first visit: remembered now
    first.unmount();
    window.sessionStorage.clear(); // a new visit
    const second = hero();
    act(() => vi.advanceTimersByTime(1200));
    expect(second.container.querySelector('[data-smiley-bubble="returning"]')).not.toBeNull();
    second.unmount();
    const third = hero(); // the same visit again
    act(() => vi.advanceTimersByTime(1200));
    expect(third.container.querySelector('[data-smiley-bubble="returning"]')).toBeNull();
    third.unmount();
    const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    try {
      expect(() => hero()).not.toThrow();
    } finally {
      spy.mockRestore();
    }
  });
  it('the bubble scales from its tail (~180ms, overshoot) and leaves in 120ms — no animation under reduced motion', () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: no-preference\) \{\s*\.smiley-bubble \{\s*animation: smiley-bubble-in 180ms cubic-bezier\(0\.34, 1\.56, 0\.64, 1\) both;\s*\}\s*\.smiley-bubble\[data-leaving\] \{\s*animation: smiley-bubble-out 120ms ease-in both;/);
  });
});

describe('3 and 5 — the flight', () => {
  it('without animation support or with reduced motion, the page simply changes', async () => {
    const update = vi.fn();
    const from = document.createElement('div');
    await fly({ name: 'fokak-photo', from, update, findTarget: () => null });
    expect(update).toHaveBeenCalledOnce();
    expect(document.querySelector('[data-flight-copy]')).toBeNull();
  });
  it('is 400–500ms and waits on a timer, never animation frames (paused while a View Transition prepares)', () => {
    const flight = read('lib/flight.ts');
    const duration = Number(flight.match(/export const DURATION = (\d+);/)![1]);
    expect(duration).toBeGreaterThanOrEqual(400);
    expect(duration).toBeLessThanOrEqual(500);
    const wait = flight.slice(flight.indexOf('export function waitFor'), flight.indexOf('/** The size and place'));
    expect(wait).toMatch(/setTimeout/);
    expect(wait).not.toMatch(/requestAnimationFrame\(/);
  });
  it('the quick view is the product’s real URL with state; there is NO separate product page (owner, 2026-12-02)', () => {
    expect(isQuickView({ quickView: true, fromSearch: '?category=cookies', fromHash: '#menu' })).toBe(true);
    expect(isQuickView(null)).toBe(false);
    const router = read('router.tsx');
    expect(router).not.toMatch(/ProductDetailPage/);
    expect(router).toMatch(/\{ path: '\/products\/:slug', element: null \}/);
  });
  it('opening and closing it is never a page change: no scroll to the top, no slats', () => {
    expect(read('components/layout/Layout.tsx')).toMatch(/const quickViewMove = isQuickView\(location\.state\) \|\| isQuickView\(lastState\.current\);/);
    expect(read('components/layout/RouteTransition.tsx')).toMatch(/if \(isQuickView\(location\.state\) \|\| wasQuickView\) return;/);
  });
});

describe('6 — the cursor and the cart', () => {
  it('the brand cursor: arrow hotspots exactly at the tip, three variants, only with a fine hovering pointer, only on the storefront', () => {
    const block = css.slice(css.indexOf('THE BRAND CURSOR'));
    expect(block).toMatch(/@media \(hover: hover\) and \(pointer: fine\) \{/);
    expect(block.match(/url\("data:image\/svg\+xml,[^"]*"\) 3 3, (auto|pointer)/g)).toHaveLength(2);
    expect(block).toMatch(/url\("data:image\/svg\+xml,[^"]*"\) 12 14, text/);
    expect(block).not.toMatch(/mousemove|pointermove/); // a native cursor: no script follows the pointer, so nothing can lag
    expect(read('components/layout/Layout.tsx')).toMatch(/document\.documentElement\.classList\.add\('brand-cursor'\)/);
  });
  it('the cart, and only the cart, unfolds from the cart icon', () => {
    const transition = read('components/layout/RouteTransition.tsx');
    expect(transition).toMatch(/if \(to === '\/cart' && unfoldFromCartIcon\(\)\) return;/);
    expect(transition).toMatch(/querySelectorAll<HTMLElement>\('\[data-cart-link\]'\)/);
    expect(transition.indexOf("if (to === '/cart'")).toBeGreaterThan(transition.indexOf('if (prefersReducedMotion()) return;'));
  });
});

describe('the shapes underneath, on production-shaped sections', () => {
  it('never crowd, never leave their section, and drop a shape rather than cram it', () => {
    for (const preset of ['menu', 'builder'] as const) {
      for (const height of [420, 600, 900, 1300, 2000, 3200]) {
        for (const width of [390, 768, 1024, 1440]) {
          const shapes = placeShapes(preset, height, width);
          // The extent of each shape including its tilt.
          const extents = shapes.map((s) => {
            const tilt = Math.abs(Math.sin((s.rotate * Math.PI) / 180));
            const extra = s.kind === 'bar' ? tilt * s.width : tilt * s.height * 0.25;
            return [s.top - extra / 2, s.top + s.height + extra / 2] as const;
          });
          for (const [top, bottom] of extents) {
            expect(top).toBeGreaterThanOrEqual(90);
            expect(bottom).toBeLessThanOrEqual(height - 90);
          }
          for (let i = 1; i < extents.length; i += 1) expect(extents[i]![0] - extents[i - 1]![1]).toBeGreaterThanOrEqual(GAP * 0.75);
          shapes.forEach((s, i) => expect(s.side).toBe(i % 2 === 0 ? 'start' : 'end'));
        }
      }
      expect(placeShapes(preset, 420, 1440).length).toBeLessThan(3); // a short section gets fewer, not cramped, shapes
      expect(placeShapes(preset, 2000, 1440)).toHaveLength(3);
    }
  });
});
