import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { useLocation } from 'react-router-dom';
import { isQuickView } from '../../lib/quickView';
import { useLanguage } from '../../i18n/provider';
import { takeBloom } from '../../lib/bloom';
import { logoFor, logoMaskUrl } from '../../lib/logoArt';
import { PALETTE } from '../../lib/palette';
import { toneHex } from '../../lib/bands';
import { PATTERN_SRC } from '../../lib/pattern';
import { DIVE_POINT, introGeometry, slatsFor, transitionFor, type Transition } from '../../lib/transitions';

// The storefront's transitions:
//   - on navigation, the pattern IRIS (default) or the palette SLATS, fixed per destination (lib/transitions.ts);
//   - once per session, on first arrival, the INTRO: the lettering on purple, a dive into it until the pattern
//     inside fills the screen, then the iris out of the pattern onto the page;
//   - the once-per-order checkout -> confirmation BLOOM, unchanged.
//
// The one hard rule: it NEVER delays the page. The new route renders and is interactive immediately; this is only
// an overlay painted above it. It is `pointer-events: none`, so it can't intercept a click, and aria-hidden, so it
// doesn't exist for assistive technology. There is nothing to wait for and no promise anywhere, and every overlay
// removes itself (with an 800ms safety net, 1000ms for the intro).
//
// It is set up in a LAYOUT effect on purpose. That runs after the new route is in the DOM but BEFORE the browser
// paints, and its state update re-renders synchronously, so the very first frame of the new page is already
// covered. The intro is decided in the INITIAL state for the same reason: it is in the very first commit.

const isChrome = (pathname: string) => pathname.startsWith('/admin') || pathname.startsWith('/pos');
const prefersReducedMotion = () =>
  typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// The intro never plays over checkout (kept calm) or an order confirmation (which has its own moment).
const NO_INTRO = ['/checkout', '/orders/confirmation'];
export const INTRO_SEEN_KEY = 'fokak.intro';

// READ-ONLY on purpose: it runs as a state initializer, which React may call twice (StrictMode does in
// development), so it must not also record the intro as seen. The effect below records it.
function introWanted(pathname: string): boolean {
  if (isChrome(pathname) || NO_INTRO.includes(pathname) || prefersReducedMotion()) return false;
  try {
    return !window.sessionStorage.getItem(INTRO_SEEN_KEY);
  } catch {
    return false; // storage blocked: no intro rather than an intro on every page load
  }
}

type Playing =
  | { kind: Transition; key: string; path: string }
  | { kind: 'intro'; key: string }
  | { kind: 'bloom'; key: string; x: number; y: number; radius: number; thickness: number };

const PATTERN_URL = { '--pattern-url': `url("${PATTERN_SRC}")` } as CSSProperties;

/** The cart page grows out of the nav's cart icon: a circular clip on <main>, centred on the icon. */
export const CART_UNFOLD_MS = 480;
function unfoldFromCartIcon(): boolean {
  const icon = [...document.querySelectorAll<HTMLElement>('[data-cart-link]')].find((el) => el.getBoundingClientRect().width > 0);
  const main = document.getElementById('main-content');
  if (!icon || !main || typeof main.animate !== 'function') return false;
  const i = icon.getBoundingClientRect();
  const m = main.getBoundingClientRect();
  const x = i.left + i.width / 2 - m.left;
  const y = i.top + i.height / 2 - m.top;
  const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(Math.abs(y), window.innerHeight - y)) + 40;
  main.animate(
    [{ clipPath: `circle(${Math.max(i.width, i.height) / 2}px at ${x}px ${y}px)` }, { clipPath: `circle(${radius}px at ${x}px ${y}px)` }],
    { duration: CART_UNFOLD_MS, easing: 'cubic-bezier(0.22, 0.9, 0.24, 1)' },
  );
  return true;
}

export default function RouteTransition() {
  const location = useLocation();
  const { language } = useLanguage();
  const previousPath = useRef(location.pathname);
  const previousState = useRef<unknown>(location.state);
  const [playing, setPlaying] = useState<Playing | null>(() =>
    introWanted(location.pathname) ? { kind: 'intro', key: 'intro' } : null,
  );

  useLayoutEffect(() => {
    const from = previousPath.current;
    const to = location.pathname;
    previousPath.current = to;
    const wasQuickView = isQuickView(previousState.current);
    previousState.current = location.state;
    if (from === to) return; // a query or hash change is not a page change
    // Opening or closing the quick view is not a page change either: the product comes forward over the menu
    // (lib/flight.ts animates it) — no slats, no iris.
    if (isQuickView(location.state) || wasQuickView) return;
    // Admin and the POS are separate, plain tools; the transitions are storefront branding.
    if (isChrome(from) || isChrome(to)) return;
    // Consume any armed bloom even when it can't play, so a stale origin can never fire later.
    const origin = to === '/orders/confirmation' ? takeBloom() : null;
    if (prefersReducedMotion()) return; // disabled outright, not shortened (docs/brand.md)

    // THE CART IS DIFFERENT (owner, 2026-11-29): no slats, no iris — the cart page UNFOLDS FROM THE CART ICON in the nav,
    // a circle growing from exactly where the icon sits (mirrored with the nav in Arabic). Reduced motion returned above.
    if (to === '/cart' && unfoldFromCartIcon()) return;

    if (origin) {
      // Big enough to reach the farthest corner of the viewport from where the button was.
      const radius = Math.hypot(Math.max(origin.x, window.innerWidth - origin.x), Math.max(origin.y, window.innerHeight - origin.y));
      setPlaying({ kind: 'bloom', key: location.key, ...origin, radius, thickness: Math.min(220, Math.max(40, radius * 0.18)) });
    } else {
      setPlaying({ kind: transitionFor(to), key: location.key, path: to });
    }
  }, [location.pathname, location.key]);

  // The intro plays once per session: record it the moment it is on screen (idempotent, so a double run is harmless).
  useEffect(() => {
    if (playing?.kind !== 'intro') return;
    try {
      window.sessionStorage.setItem(INTRO_SEEN_KEY, '1');
    } catch {
      /* storage blocked: introWanted() already refuses to play without storage */
    }
  }, [playing]);

  // Safety net: if `animationend` never fires (tab hidden mid-animation, an animation removed by a
  // stylesheet), the overlay must not be left covering the page.
  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => setPlaying(null), playing.kind === 'intro' ? 1000 : 800);
    return () => window.clearTimeout(timer);
  }, [playing]);

  if (!playing) return null;
  const done = () => setPlaying(null);
  const overlay = 'pointer-events-none fixed inset-0 z-[60] overflow-hidden';

  if (playing.kind === 'iris') {
    return (
      <div
        key={playing.key}
        data-route-transition="iris"
        aria-hidden="true"
        onAnimationEnd={done}
        className={`${overlay} fokak-iris animate-fokak-iris`}
        style={PATTERN_URL}
      />
    );
  }

  if (playing.kind === 'slats') {
    const tones = slatsFor(playing.path);
    return (
      <div key={playing.key} data-route-transition="slats" aria-hidden="true" className={overlay}>
        {tones.map((tone, i) => (
          <div
            key={i}
            // The last bar to leave ends the transition.
            onAnimationEnd={i === tones.length - 1 ? done : undefined}
            className={`absolute inset-x-0 ${i % 2 ? 'animate-fokak-slat-right' : 'animate-fokak-slat-left'}`}
            style={{
              top: `${i * 20}%`,
              height: 'calc(20% + 1px)',
              background: toneHex(tone),
              animationDelay: `${i * 30}ms`,
            }}
          />
        ))}
      </div>
    );
  }

  if (playing.kind === 'intro') {
    return <Intro language={language} onDone={done} />;
  }
  if (playing.kind !== 'bloom') return null;

  // A RING, not a disc: it sweeps outward from the button and fades, so nothing on the confirmation
  // page is ever fully hidden and it is readable from the first frame. It lands on the purple hero.
  return (
    <div key={playing.key} data-route-bloom aria-hidden="true" className={overlay}>
      <div
        onAnimationEnd={done}
        className="animate-fokak-bloom absolute rounded-full"
        style={{
          left: playing.x - playing.radius,
          top: playing.y - playing.radius,
          width: playing.radius * 2,
          height: playing.radius * 2,
          border: `${playing.thickness}px solid var(--color-fokak-purple)`,
        }}
      />
    </div>
  );
}

// The intro's layers, bottom to top: the pattern (which grows gently, then has the iris opened in it); a cream
// layer with the LETTERS cut out; a purple layer with the letters cut out a little bolder, which leaves a cream ring
// round them. The two lettering layers scale together about the widest point of a letter until that letter covers
// the screen. The lettering is lib/logoArt.ts (the traced stand-in; Arabic under Arabic).
const RING = 9; // art units the ring adds round each letter

function Intro({ language, onDone }: { language: 'en' | 'ar'; onDone: () => void }) {
  const art = logoFor(language);
  const g = introGeometry(art, DIVE_POINT[language], window.innerWidth, window.innerHeight);
  const cutOut = (grow: number, colour: string): CSSProperties => {
    const mask = `${logoMaskUrl(art, grow)}, linear-gradient(#fff 0 0)`;
    const size = `${(g.width * (art.width + grow * 2)) / art.width}px auto, 100% 100%`;
    return {
      background: colour,
      maskImage: mask,
      WebkitMaskImage: mask,
      maskSize: size,
      WebkitMaskSize: size,
      maskPosition: 'center, 0 0',
      WebkitMaskPosition: 'center, 0 0',
      maskRepeat: 'no-repeat',
      WebkitMaskRepeat: 'no-repeat',
      maskComposite: 'exclude',
      WebkitMaskComposite: 'xor',
    };
  };
  return (
    <div data-route-intro aria-hidden="true" className="pointer-events-none fixed inset-0 z-[60] overflow-hidden">
      <div
        className="fokak-iris animate-fokak-intro-backdrop absolute inset-0"
        style={PATTERN_URL}
        onAnimationEnd={(event) => {
          if (event.animationName === 'fokak-iris') onDone();
        }}
      />
      <div
        className="animate-fokak-intro-dive absolute inset-0"
        style={{ transformOrigin: `${g.originX}px ${g.originY}px`, '--dive-scale': g.scale } as CSSProperties}
      >
        <div className="absolute inset-0" style={cutOut(0, PALETTE.cream)} />
        <div className="absolute inset-0" style={cutOut(RING, PALETTE.purple)} />
      </div>
    </div>
  );
}
