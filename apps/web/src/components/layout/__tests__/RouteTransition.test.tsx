import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, createEvent, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { armBloom, takeBloom } from '../../../lib/bloom';
import { LanguageProvider } from '../../../i18n/provider';
import RouteTransition, { INTRO_SEEN_KEY } from '../RouteTransition';

function GoTo({ to }: { to: string }) {
  const navigate = useNavigate();
  return <button onClick={() => navigate(to)}>go {to}</button>;
}

function renderAt(initial: string, destinations: string[]) {
  return render(
    <MemoryRouter initialEntries={[initial]}>
      <LanguageProvider>
        {destinations.map((to) => (
          <GoTo key={to} to={to} />
        ))}
        <RouteTransition />
      </LanguageProvider>
    </MemoryRouter>,
  );
}
const go = (to: string) => fireEvent.click(screen.getByText(`go ${to}`));
const wipe = () => document.querySelector('[data-route-transition]');
const intro = () => document.querySelector('[data-route-intro]');
const bloom = () => document.querySelector('[data-route-bloom]');

function mockReducedMotion(reduced: boolean) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: reduced && query.includes('prefers-reduced-motion'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

beforeEach(() => {
  window.sessionStorage.clear();
  // The navigation tests start with the once-per-session intro already seen; the intro has its own tests.
  window.sessionStorage.setItem(INTRO_SEEN_KEY, '1');
  mockReducedMotion(false);
});
afterEach(() => vi.useRealTimers());

describe('the navigation transitions (iris and slats)', () => {
  it('does not play on the first load', () => {
    renderAt('/', ['/about']);
    expect(wipe()).toBeNull();
    expect(bloom()).toBeNull();
  });

  it('plays when the storefront page changes, the kind fixed by the destination', () => {
    renderAt('/about', ['/', '/contact', '/about']);
    go('/');
    expect(wipe()?.getAttribute('data-route-transition')).toBe('iris');
    go('/about');
    expect(wipe()?.getAttribute('data-route-transition')).toBe('slats');
  });

  it("slats are five bars in the destination's colours; the last one to leave ends it", () => {
    renderAt('/', ['/about']);
    go('/about');
    const bars = [...(wipe() as HTMLElement).children] as HTMLElement[];
    expect(bars).toHaveLength(5);
    fireEvent.animationEnd(bars[0]!);
    expect(wipe()).not.toBeNull();
    fireEvent.animationEnd(bars[4]!);
    expect(wipe()).toBeNull();
  });

  it('is present as soon as the route has changed', () => {
    // NOTE the limit of this test: Testing Library's act() flushes ordinary effects as well, so it passes
    // whether the overlay is set up in a layout effect or a plain one. It cannot prove the overlay is
    // there in the very FIRST PAINTED frame — only a real browser can. scripts/browser-audit.mjs samples
    // every animation frame and the first DOM mutation, and fails if the new content appears without the
    // overlay (proven with an overlay delayed by 50ms; see docs/brand.md for why a plain-effect swap alone
    // does not currently produce an uncovered frame).
    renderAt('/', ['/about']);
    go('/about');
    expect(wipe()).not.toBeNull();
  });

  it('never intercepts input and does not exist for assistive technology', () => {
    renderAt('/', ['/about']);
    go('/about');
    const el = wipe() as HTMLElement;
    expect(el.className).toContain('pointer-events-none');
    expect(el.getAttribute('aria-hidden')).toBe('true');
  });

  it('is not shown for a query or hash change, only a page change', () => {
    renderAt('/', ['/?a=1', '/#x']);
    go('/?a=1');
    go('/#x');
    expect(wipe()).toBeNull();
  });

  it('is skipped for the admin panel and the POS, in either direction', () => {
    renderAt('/', ['/admin/orders', '/pos/login']);
    go('/admin/orders');
    expect(wipe()).toBeNull();
    go('/pos/login');
    expect(wipe()).toBeNull();
  });

  it('removes itself when its animation ends', () => {
    renderAt('/about', ['/']);
    go('/');
    fireEvent.animationEnd(wipe() as Element);
    expect(wipe()).toBeNull();
  });

  it('the iris paints the pattern through the one file that names it', () => {
    renderAt('/about', ['/']);
    go('/');
    expect((wipe() as HTMLElement).style.getPropertyValue('--pattern-url')).toContain('/patterns/');
  });

  it('removes itself even if animationend never fires (it must never be left covering the page)', () => {
    vi.useFakeTimers();
    renderAt('/', ['/about']);
    go('/about');
    expect(wipe()).not.toBeNull();
    act(() => vi.advanceTimersByTime(900));
    expect(wipe()).toBeNull();
  });

  it('is disabled outright under prefers-reduced-motion', () => {
    mockReducedMotion(true);
    renderAt('/', ['/about']);
    go('/about');
    expect(wipe()).toBeNull();
  });
});

describe('the checkout -> confirmation bloom', () => {
  it('plays instead of the wipe when an origin is armed', () => {
    renderAt('/checkout', ['/orders/confirmation']);
    armBloom({ x: 300, y: 500 });
    go('/orders/confirmation');
    expect(bloom()).not.toBeNull();
    expect(wipe()).toBeNull();
  });

  it('plays once per order: the origin is consumed, so a second arrival gets the ordinary transition', () => {
    renderAt('/checkout', ['/orders/confirmation', '/orders/lookup']);
    armBloom({ x: 300, y: 500 });
    go('/orders/confirmation');
    fireEvent.animationEnd(bloom()!.firstElementChild as Element);
    go('/orders/lookup');
    go('/orders/confirmation');
    expect(bloom()).toBeNull();
    expect(wipe()).not.toBeNull();
  });

  it('never intercepts input, and is disabled under reduced motion — consuming the origin either way', () => {
    mockReducedMotion(true);
    renderAt('/checkout', ['/orders/confirmation']);
    armBloom({ x: 10, y: 10 });
    go('/orders/confirmation');
    expect(bloom()).toBeNull();
    expect(takeBloom()).toBeNull(); // a stale origin must not fire on some later visit
  });

  it('is a ring that never fully covers the page, with a bounded thickness', () => {
    renderAt('/checkout', ['/orders/confirmation']);
    armBloom({ x: 640, y: 700 });
    go('/orders/confirmation');
    const ring = bloom()!.firstElementChild as HTMLElement;
    expect(bloom()!.className).toContain('pointer-events-none');
    expect(ring.style.border).toMatch(/^\d+(\.\d+)?px solid/);
    expect(parseFloat(ring.style.border)).toBeLessThanOrEqual(220);
  });
});

describe('the intro (once per session, first arrival)', () => {
  beforeEach(() => window.sessionStorage.removeItem(INTRO_SEEN_KEY));

  it('is on screen in the very first render of the first page', () => {
    renderAt('/', []);
    expect(intro()).not.toBeNull();
    expect(intro()!.getAttribute('aria-hidden')).toBe('true');
    expect(intro()!.className).toContain('pointer-events-none');
  });

  it('plays once per session: a second arrival finds it seen', () => {
    const first = renderAt('/', []);
    expect(intro()).not.toBeNull();
    first.unmount();
    renderAt('/about', []);
    expect(intro()).toBeNull();
  });

  it('never plays on later navigation, only on arrival', () => {
    window.sessionStorage.setItem(INTRO_SEEN_KEY, '1');
    renderAt('/about', ['/']);
    go('/');
    expect(intro()).toBeNull();
  });

  it('is skipped entirely under reduced motion, and then not marked seen', () => {
    mockReducedMotion(true);
    renderAt('/', []);
    expect(intro()).toBeNull();
    expect(window.sessionStorage.getItem(INTRO_SEEN_KEY)).toBeNull();
  });

  it('never plays over checkout, an order confirmation, the admin panel or the POS', () => {
    for (const path of ['/checkout', '/orders/confirmation', '/admin/orders', '/pos/login']) {
      const r = renderAt(path, []);
      expect(intro(), path).toBeNull();
      r.unmount();
    }
  });

  it('removes itself when its iris ends, and not before', () => {
    renderAt('/', []);
    const backdrop = intro()!.firstElementChild as Element;
    // jsdom has no AnimationEvent, so the name is set on the event by hand.
    const end = (name: string) => {
      const event = createEvent.animationEnd(backdrop);
      Object.defineProperty(event, 'animationName', { value: name });
      fireEvent(backdrop, event);
    };
    end('fokak-intro-pattern');
    expect(intro()).not.toBeNull();
    end('fokak-iris');
    expect(intro()).toBeNull();
  });

  it('removes itself even if animationend never fires', () => {
    vi.useFakeTimers();
    renderAt('/', []);
    act(() => vi.advanceTimersByTime(1100));
    expect(intro()).toBeNull();
  });
});

describe('bloom handoff storage', () => {
  it('takeBloom returns the origin once, then nothing', () => {
    armBloom({ x: 1, y: 2 });
    expect(takeBloom()).toEqual({ x: 1, y: 2 });
    expect(takeBloom()).toBeNull();
  });

  it('ignores a malformed value', () => {
    window.sessionStorage.setItem('fokak.bloom', '{"x":"nope"}');
    expect(takeBloom()).toBeNull();
    window.sessionStorage.setItem('fokak.bloom', 'not json');
    expect(takeBloom()).toBeNull();
  });
});

describe('the stylesheet', () => {
  const css = readFileSync(resolve(process.cwd(), 'src/styles/index.css'), 'utf-8');
  const keyframes = (name: string) => css.match(new RegExp(`@keyframes ${name} \\{([\\s\\S]*?)\\n\\}\\n`))?.[1] ?? '';
  const animated = (name: string) =>
    [...keyframes(name).matchAll(/([a-z-]+):\s/g)].map((m) => m[1]).filter((p) => !['from', 'to'].includes(p!));

  it('keeps the navigation transitions short, the bloom at 450ms and the intro at 560ms', () => {
    expect(css).toMatch(/\.animate-fokak-iris\s*\{\s*animation:\s*fokak-iris 380ms/);
    expect(css).toMatch(/\.animate-fokak-slat-left\s*\{\s*animation:\s*fokak-slat-left 240ms/);
    expect(css).toMatch(/\.animate-fokak-bloom\s*\{\s*animation:\s*fokak-bloom 450ms/);
    expect(css).toMatch(/\.animate-fokak-intro-dive\s*\{\s*animation:\s*fokak-intro-dive 560ms/);
  });

  it('removes every overlay under reduced motion (animation:none alone would leave a stuck overlay)', () => {
    const block = css.match(/@media \(prefers-reduced-motion: reduce\) \{\s*\.animate-fokak-iris,([^{]*)\{([^}]*)\}/);
    for (const cls of ['.animate-fokak-slat-left', '.animate-fokak-slat-right', '.animate-fokak-intro-dive', '.animate-fokak-intro-backdrop', '.animate-fokak-bloom', '[data-route-intro]', '[data-route-transition]']) {
      expect(block?.[1], cls).toContain(cls);
    }
    expect(block?.[2]).toMatch(/display:\s*none\s*!important/);
  });

  it('the slats, the dive and the bloom animate only transform and opacity (compositor-only)', () => {
    for (const name of ['fokak-slat-left', 'fokak-slat-right', 'fokak-intro-dive', 'fokak-intro-pattern', 'fokak-bloom']) {
      expect(animated(name).length, name).toBeGreaterThan(0);
      for (const prop of animated(name)) expect(['transform', 'opacity'], `${name}: ${prop}`).toContain(prop);
    }
  });

  it('the iris animates only its registered radius (a repaint of one layer; a scaled mask would blur)', () => {
    expect(css).toMatch(/@property --fokak-iris-r \{\s*syntax: '<length>';/);
    expect(animated('fokak-iris')).toEqual(['--fokak-iris-r', '--fokak-iris-r']);
  });

  it('the iris rim has no width at radius 0 (a full rim was a dot showing through the intro letters)', () => {
    const rule = css.match(/\.fokak-iris \{([\s\S]*?)\n\}/)?.[1] ?? '';
    expect(rule).toContain('min(8px, var(--fokak-iris-r))');
    expect(rule).not.toMatch(/calc\(var\(--fokak-iris-r\) \+ \d+px\)/);
  });

  it('the intro dive never scales below 1 (the lettering layers are the cover)', () => {
    const scales = [...keyframes('fokak-intro-dive').matchAll(/scale\(([\d.]+)\)/g)].map((m) => Number(m[1]));
    expect(Math.min(...scales)).toBeGreaterThanOrEqual(1);
  });
});
