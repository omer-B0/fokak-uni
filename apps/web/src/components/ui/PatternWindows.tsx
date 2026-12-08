import { useLayoutEffect, useRef, useState } from 'react';
import { useLanguage } from '../../i18n/provider';
import type { CropHost } from '../../lib/patternCrops';
import {
  mirrorWindows,
  outlineFor,
  outlineMarkup,
  windowPictureStyle,
  type PatternWindow,
} from '../../lib/patternWindows';

// Purely decorative: a set of brand-shaped windows onto the brand pattern (see lib/patternWindows.ts). It sits
// behind its parent's content (place it first inside a `relative` box), takes no layout space, swallows no
// clicks and is invisible to assistive technology.
//
// `from` is the breakpoint at which it appears. Below it the element is `display: none`, which is what
// keeps the pattern out of narrow screens (where a window would land behind text) and, because a
// hidden element's background is never fetched, keeps phones from downloading the image at all. It is a
// CLASS on purpose: a mascot wrapper once set `display` inline and that beat the caller's `hidden`.
const FROM = { md: 'hidden md:block', lg: 'hidden lg:block', xl: 'hidden xl:block' } as const;

// The sticker outline is drawn as plain SVG strokes (no filter, so it is cheap and identical in every
// browser): a hard shadow, then a ring, both the window's own shape grown by a fixed number of pixels.
const RING_PX = 4;
const SHADOW_PX = 6;

function Window({ window, host }: { window: PatternWindow; host: CropHost }) {
  const { ring, shadow } = outlineFor(host);
  const units = (px: number) => (px * 100) / (window.size * 16); // px -> viewBox units for this window's size
  const grow = units(RING_PX) * 2;
  const offset = units(SHADOW_PX);
  const markup =
    (shadow ? `<g transform="translate(${offset} ${offset})">${outlineMarkup(window.shape, shadow, grow)}</g>` : '') +
    outlineMarkup(window.shape, ring, grow);
  return (
    <div
      data-window-shape={window.shape}
      data-decor="window"
      className="absolute"
      style={{
        left: `${window.x}%`,
        top: `${window.y}%`,
        width: `${window.size}rem`,
        height: `${window.size}rem`,
        transform: `translate(-${window.x}%, -${window.y}%)${window.rotate ? ` rotate(${window.rotate}deg)` : ''}`,
      }}
    >
      <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden="true" focusable="false" dangerouslySetInnerHTML={{ __html: markup }} />
      <div className="absolute inset-0" style={windowPictureStyle(window, host)} />
    </div>
  );
}

export default function PatternWindows({
  windows,
  host,
  from = 'lg',
}: {
  windows: PatternWindow[];
  /** The colour of the band the windows sit on: it decides both the crops and the outline colour. */
  host: CropHost;
  from?: keyof typeof FROM;
}) {
  // Positions are physical, so an arrangement drawn for a left-to-right page (heading at the start,
  // windows at the end) would land behind the heading once the page is right-to-left.
  const { language } = useLanguage();
  const mirrored = language === 'ar' ? mirrorWindows(windows) : windows;
  // NO TWO WINDOWS EVER OVERLAP (2026-09-29). Positions are percentages of a band whose height changes with its
  // content, so two windows that sit apart on a tall band land on top of each other on a short one (a page hero,
  // the account band). Measured here, with the same geometry the browser audit uses, and a window that would
  // overlap one already placed is dropped. A layout effect, so an overlapping window never paints.
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ w: number; h: number; rem: number; others: Rect[] } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const measure = () => {
      const r = el.getBoundingClientRect();
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      // Every OTHER decoration on the page (stickers, mascots, the ribbon), relative to this layer: a window keeps
      // MIN_DECOR_GAP from them as well as from the other windows. The whole page, not just this band — the catalog's
      // bands overlap, and a sticker from the band above hung over this one's window. Fixed/sticky ones float, so
      // they have no place to keep clear of.
      const floats = (d: Element) => {
        for (let e: Element | null = d; e && e !== document.body; e = e.parentElement) {
          const p = getComputedStyle(e).position;
          if (p === 'fixed' || p === 'sticky') return true;
        }
        return false;
      };
      const others: Rect[] = [...document.querySelectorAll('[data-decor]')]
        .filter((d) => !el.contains(d) && !d.closest('[data-pattern-windows]') && !floats(d))
        .map((d) => d.getBoundingClientRect())
        .filter((d) => d.width > 0 && d.height > 0)
        .map((d) => ({ l: d.left - r.left, t: d.top - r.top, r: d.right - r.left, b: d.bottom - r.top }));
      const key = JSON.stringify(others.map((o) => [Math.round(o.l), Math.round(o.t), Math.round(o.r), Math.round(o.b)]));
      setBox((prev) =>
        prev && prev.w === r.width && prev.h === r.height && prev.rem === rem && JSON.stringify(prev.others.map((o) => [Math.round(o.l), Math.round(o.t), Math.round(o.r), Math.round(o.b)])) === key
          ? prev
          : { w: r.width, h: r.height, rem, others },
      );
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(el);
    return () => observer?.disconnect();
  }, []);
  const placed = box && box.w > 0 ? withoutOverlaps(mirrored, box) : mirrored;
  return (
    <div
      ref={ref}
      aria-hidden="true"
      data-pattern-windows={placed.map((w) => `${w.shape}:${w.x}:${w.y}:${w.size}`).join(';')}
      className={`pointer-events-none absolute inset-0 ${FROM[from]}`}
    >
      {placed.map((window, index) => (
        <Window key={index} window={window} host={host} />
      ))}
    </div>
  );
}

// A shape does not fill its box's corners, so two boxes may touch a little before the SHAPES do. The same inset the
// browser audit applies (scripts/browser-audit.mjs, SHAPE_INSET).
export const WINDOW_SHAPE_INSET = 0.12;

type Rect = { l: number; t: number; r: number; b: number };
// The same gap the browser audit requires between any two decorations.
export const MIN_DECOR_GAP = 12;

/**
 * The windows in order, dropping any that would overlap one already kept, or come within MIN_DECOR_GAP of another
 * decoration in the band (`others`, relative to the windows layer), in a band of the given size.
 */
export function withoutOverlaps(
  windows: PatternWindow[],
  box: { w: number; h: number; rem: number; others?: Rect[] },
): PatternWindow[] {
  const kept: Array<{ window: PatternWindow; l: number; t: number; r: number; b: number }> = [];
  const near = (a: Rect, o: Rect) => a.l < o.r + MIN_DECOR_GAP && a.r > o.l - MIN_DECOR_GAP && a.t < o.b + MIN_DECOR_GAP && a.b > o.t - MIN_DECOR_GAP;
  for (const window of windows) {
    const px = window.size * box.rem;
    const inset = px * WINDOW_SHAPE_INSET;
    const l = ((box.w - px) * window.x) / 100 + inset;
    const t = ((box.h - px) * window.y) / 100 + inset;
    const r = l + px - 2 * inset;
    const b = t + px - 2 * inset;
    if (kept.some((k) => l < k.r && r > k.l && t < k.b && b > k.t)) continue;
    if ((box.others ?? []).some((o) => near({ l, t, r, b }, o))) continue;
    kept.push({ window, l, t, r, b });
  }
  return kept.map((k) => k.window);
}
