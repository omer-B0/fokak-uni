import { useEffect, useState } from 'react';

// True while the reader is scrolling DOWN, false as soon as they stop or turn back.
//
// It exists for the phone score pill, which is `fixed` and therefore sits over whatever is behind
// it — a product's price, often enough. Hiding it would be worse: a control that vanishes is one
// people stop trusting is there. Fading it keeps it visible as an object while letting the words
// underneath be read.
//
// Only DOWN dims it. Scrolling up is the gesture people make when they are looking for something,
// and that is exactly the moment the pill should be at full strength.
const DOWN_THRESHOLD_PX = 8; // ignore the jitter a trackpad or a thumb produces at rest
const SETTLE_MS = 350; // how long after the last downward movement it comes back

export function useDimWhileScrollingDown(enabled = true): boolean {
  const [dim, setDim] = useState(false);

  useEffect(() => {
    if (!enabled) return undefined;
    // Never dim for someone who asked for less motion: for them a control that changes as the page
    // moves is the problem, not the solution.
    //
    // `matchMedia` is not guaranteed to exist — jsdom has none, and neither do some embedded
    // webviews. It must not throw and take the component down over a progressive enhancement, so an
    // absent matchMedia is treated as "no preference expressed" and the fade simply stays off.
    if (typeof window.matchMedia !== 'function') return undefined;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;

    let last = window.scrollY;
    let settle: number | undefined;

    const onScroll = () => {
      const now = window.scrollY;
      const delta = now - last;
      last = now;
      if (delta > DOWN_THRESHOLD_PX) {
        setDim(true);
        window.clearTimeout(settle);
        settle = window.setTimeout(() => setDim(false), SETTLE_MS);
      } else if (delta < -DOWN_THRESHOLD_PX) {
        // Turning back: full strength at once, and cancel the pending settle so it cannot
        // re-dim a moment later.
        window.clearTimeout(settle);
        setDim(false);
      }
    };

    // Passive: this listener must never be able to delay or block a scroll — the whole reason the
    // chips broke the page was something taking control of scrolling away from the reader.
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.clearTimeout(settle);
    };
  }, [enabled]);

  return dim;
}
