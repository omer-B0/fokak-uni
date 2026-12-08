import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { MenuCategory } from '../../../lib/menuCategories';
import { SMILEY_EYES, SMILEY_PARTS, SMILEY_RED } from '../../../lib/logoArt';
import { LanguageProvider } from '../../../i18n/provider';
import LandingHero from '../LandingHero';

// THE SMILEY REACTS (owner, 2026-11-28): its eyes follow the pointer, a hovered category turns them to it and widens the
// smile, the hovered entry grows and the others dim very slightly; reduced motion turns all of it off.
const css = readFileSync(resolve(process.cwd(), 'src/styles/index.css'), 'utf8');
const cats = (): MenuCategory[] =>
  ['cookies', 'brownies', 'bites', 'cookie-fries', 'sauces', 'drinks'].map((slug, index) => ({
    slug,
    nameEn: slug,
    nameAr: slug,
    sortOrder: index,
    products: [],
  })) as unknown as MenuCategory[];

function hero(language: 'en' | 'ar' = 'en') {
  window.localStorage.setItem('fokak.language', language);
  return render(
    <MemoryRouter>
      <LanguageProvider>
        <LandingHero categories={cats()} selected="cookies" />
      </LanguageProvider>
    </MemoryRouter>,
  );
}
afterEach(() => window.localStorage.clear());
// jsdom has no PointerEvent: without one, fireEvent.pointerEnter carries no pointerType at all.
beforeAll(() => {
  if (typeof window.PointerEvent === 'undefined') {
    class PointerEventStub extends MouseEvent {
      pointerType: string;
      constructor(type: string, init: PointerEventInit = {}) {
        super(type, init);
        this.pointerType = init.pointerType ?? 'mouse';
      }
    }
    (window as unknown as { PointerEvent: unknown }).PointerEvent = PointerEventStub;
  }
});

const ringSmiley = (container: HTMLElement) => container.querySelector<SVGElement>('[data-hero-ring-box] [data-hero-smiley]')!;

describe('the smiley is the traced art, split — never redrawn', () => {
  it('its ring, eyes and smile join back into exactly the traced path', () => {
    expect([SMILEY_PARTS.ring, SMILEY_PARTS.eyes, SMILEY_PARTS.smile].join(' ').replace(/\s+/g, ' ')).toBe(SMILEY_RED.d.replace(/\s+/g, ' ').trim());
  });

  it('draws the eyes (OVALS since round 7, SMILEY_EYES) and the smile in their own groups', () => {
    const svg = ringSmiley(hero().container);
    const eyes = [...svg.querySelectorAll('[data-smiley-eyes] ellipse')].map((e) => [e.getAttribute('cx'), e.getAttribute('rx'), e.getAttribute('ry')]);
    expect(eyes).toEqual(SMILEY_EYES.map((e) => [String(e.cx), String(e.rx), String(e.ry)]));
    // The right eye alone is inside the wink group.
    expect(svg.querySelector('[data-smiley-wink] ellipse')!.getAttribute('cx')).toBe(String(SMILEY_EYES[1].cx));
    expect(svg.querySelector('[data-smiley-smile] path')!.getAttribute('d')).toBe(SMILEY_PARTS.smile);
  });
});

describe('hovering a category', () => {
  it('marks that entry, dims the rest, and the face shows INTEREST: eyes toward it, leaning in', () => {
    const { container } = hero();
    // Brownies sits up and to the right in English (RING_LAYOUT, round 7).
    const brownies = container.querySelector<HTMLElement>('[data-ring-category="brownies"]')!;
    fireEvent.pointerEnter(brownies, { pointerType: 'mouse' });
    expect(container.querySelector('[data-hero-ring]')!.hasAttribute('data-ring-hovering')).toBe(true);
    expect(brownies.closest('li')!.hasAttribute('data-ring-hovered')).toBe(true);
    expect(container.querySelectorAll('[data-ring-hovered]')).toHaveLength(1);
    const svg = ringSmiley(container);
    expect(svg.hasAttribute('data-smiley-interested')).toBe(true);
    expect(parseFloat(svg.style.getPropertyValue('--lean-x'))).toBeGreaterThan(0);
    // Brownies is up and to the right: the eyes look right and up.
    expect(parseFloat(svg.style.getPropertyValue('--look-x'))).toBeGreaterThan(0);
    expect(parseFloat(svg.style.getPropertyValue('--look-y'))).toBeLessThan(0);
    fireEvent.pointerLeave(brownies);
    expect(svg.hasAttribute('data-smiley-interested')).toBe(false);
    expect(container.querySelector('[data-ring-hovered]')).toBeNull();
  });

  it('looks the mirrored way in Arabic, where the ring is mirrored', () => {
    const { container } = hero('ar');
    fireEvent.pointerEnter(container.querySelector('[data-ring-category="bites"]')!, { pointerType: 'mouse' });
    expect(parseFloat(ringSmiley(container).style.getPropertyValue('--look-x'))).toBeLessThan(0);
  });

  it('answers keyboard focus the same way, and ignores a finger (a tap would leave it stuck)', () => {
    const { container } = hero();
    const bites = container.querySelector<HTMLElement>('[data-ring-category="bites"]')!;
    fireEvent.pointerEnter(bites, { pointerType: 'touch' });
    expect(container.querySelector('[data-ring-hovered]')).toBeNull();
    fireEvent.focus(bites);
    expect(bites.closest('li')!.hasAttribute('data-ring-hovered')).toBe(true);
  });
});

describe('the motion', () => {
  const block = css.slice(css.indexOf('THE SMILEY REACTS'));
  const reacts = block.slice(block.indexOf('@media (prefers-reduced-motion: no-preference) {'));
  const body = reacts.slice(0, reacts.indexOf('\n}\n'));

  it('every reaction lives inside prefers-reduced-motion: no-preference, so reduced motion gets none of it', () => {
    for (const rule of ['.smiley-eyes', '[data-smiley-interested] .smiley-eye', '[data-ring-hovered] .hero-ring-pic', '[data-ring-item]:not([data-ring-hovered])']) {
      expect(body).toContain(rule);
    }
    const outside = css.replace(body, '');
    expect(outside).not.toMatch(/\.smiley-(eyes|smile)\s*\{|\.hero-ring-pic\s*\{|data-ring-hovered\]\)?\s*[.{]/);
  });

  it('the dim is very slight and the eyes stay on the face', () => {
    expect(body).toMatch(/opacity: 0\.88;/);
    const tsx = readFileSync(resolve(process.cwd(), 'src/features/catalog/LandingHero.tsx'), 'utf8');
    expect(tsx).toMatch(/const EYE_RANGE = \{ x: 24, y: 18 \};/);
    // The pointer is only listened to with a hovering pointer and no reduced-motion request.
    expect(tsx).toMatch(/matchMedia\('\(hover: hover\) and \(prefers-reduced-motion: no-preference\)'\)/);
  });

  it('keeps the 3px photo bob', () => {
    expect(css).toMatch(/@keyframes hero-ring-bob \{[\s\S]*?translateY\(-3px\)/);
  });
});
