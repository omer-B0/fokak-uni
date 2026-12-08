import { useLayoutEffect, useState, type RefObject } from 'react';
import { PALETTE } from './palette';

// THE NAV'S COLOUR IS A PER-PAGE DECISION, MADE BY ONE RULE (owner, 2026-11-28).
//
// The nav takes a colour that contrasts with the TOP SECTION of the page it sits on: YELLOW by default, PURPLE where
// the page opens on yellow (a yellow nav on a yellow section read as one block; the 2px rule was not enough).
//
//   - DRIVEN BY THE PAGE, NOT BY THE ROUTE. Nothing here names a page: the colour is read from what the page actually
//     paints first under the header, so a new page cannot get it wrong, and a page whose top section changes colour
//     takes the right nav with it.
//   - PER PAGE, NEVER PER SCROLL POSITION (owner: scroll-reactive colour is disorienting). It is decided from the top
//     of the page's own content, whatever the scroll position, and re-decided only when the page or its content
//     changes (a route change, or the page finishing loading) — never on scroll.

export type NavTone = 'yellow' | 'purple';

function parseRgb(colour: string): [number, number, number, number] | null {
  const match = colour.match(/rgba?\(([^)]+)\)/);
  if (!match) return null;
  const parts = match[1]!.split(/[\s,/]+/).filter(Boolean).map(Number);
  if (parts.length < 3 || parts.slice(0, 3).some((n) => Number.isNaN(n))) return null;
  return [parts[0]!, parts[1]!, parts[2]!, parts[3] ?? 1];
}

function hexRgb(hex: string): [number, number, number] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

/**
 * THE RULE. A top section that is the brand yellow (or within a hair of it: the scoreboard's yellow-deep, a
 * translucent yellow over cream) gets the purple nav; every other surface keeps the yellow nav. "Within a hair" is a
 * distance in RGB of under 40 — orange (#FA9501, 63 away) and cream (#FDEBDB, 220 away) are NOT yellow.
 */
export function navToneForSurface(background: string | null): NavTone {
  const rgb = background ? parseRgb(background) : null;
  if (!rgb || rgb[3] < 0.5) return 'yellow';
  const yellow = hexRgb(PALETTE.yellow);
  const distance = Math.hypot(rgb[0] - yellow[0], rgb[1] - yellow[1], rgb[2] - yellow[2]);
  return distance < 40 ? 'purple' : 'yellow';
}

/**
 * The page's TOP SURFACE: the first element inside `main`, in document order, that paints an opaque background, starts
 * at the very top of `main` (within 8px) and spans at least half its width. Decorations (absolutely placed blobs,
 * sparkles) paint no background and are skipped. When nothing inside paints, `main`'s own background; null when that is
 * transparent too (the page opens on the body's cream).
 */
export function topSurfaceColour(main: HTMLElement): string | null {
  const mainBox = main.getBoundingClientRect();
  const candidates = main.querySelectorAll<HTMLElement>('*');
  const limit = Math.min(candidates.length, 400);
  for (let i = 0; i < limit; i++) {
    const element = candidates[i]!;
    const box = element.getBoundingClientRect();
    if (box.height === 0 || box.width < mainBox.width * 0.5) continue;
    if (box.top - mainBox.top > 8) continue;
    const background = getComputedStyle(element).backgroundColor;
    const rgb = parseRgb(background);
    if (rgb && rgb[3] >= 0.5) return background;
  }
  // Nothing inside paints: `main` itself may (a short page stretches its last band's colour over it).
  const own = getComputedStyle(main).backgroundColor;
  const ownRgb = parseRgb(own);
  return ownRgb && ownRgb[3] >= 0.5 ? own : null;
}

/** The nav tone for the page in `mainRef`, re-decided when `pageKey` changes or the page's content changes. */
export function useNavTone(mainRef: RefObject<HTMLElement | null>, pageKey: string): NavTone {
  const [tone, setTone] = useState<NavTone>('yellow');
  useLayoutEffect(() => {
    const main = mainRef.current;
    if (!main) return undefined;
    let frame = 0;
    const decide = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setTone(navToneForSurface(topSurfaceColour(main))));
    };
    setTone(navToneForSurface(topSurfaceColour(main)));
    // Content arriving or leaving (a page finishing loading, a skeleton replaced) re-decides it. Not class or style
    // changes (animations would re-measure every frame) and never scrolling.
    const observer = new MutationObserver(decide);
    observer.observe(main, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [mainRef, pageKey]);
  return tone;
}
