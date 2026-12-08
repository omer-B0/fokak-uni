import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';

// THE SHAPES UNDERNEATH (owner, 2026-11-29) — large brand shapes that bleed in from the viewport's SIDE edges, behind
// the content: the landing grid (`menu`) and Build a Box's step 2 (`builder`), the same rules on both.
//
//   - BEHIND, ALWAYS: this layer is z-0 and the content above it is z-10 with opaque cards, so a shape enters at the
//     edge, disappears behind a card and shows again in the gap beyond it. Nothing here takes a click.
//   - PLACED FROM THE SECTION'S REAL HEIGHT (round 7, 2026-11-29). They used to sit at PERCENTAGES of the section, which
//     on production's short lists (3 cookies, 1 brownie, 4 box pieces) packed them into each other and under the
//     dividers. Now the section is measured, split into one vertical band per shape, and each shape is sized to fit ITS
//     band with a gap (GAP) — so no two ever crowd, and none is ever cut by a section's top or bottom or a divider
//     (MARGIN keeps them clear of the dividers' lobes). Where the section is too short for a shape of useful size
//     (MIN_SIZE), it is left out: two good shapes beat three cramped ones.
//   - CROPPED ONLY BY THE SCREEN'S SIDES: each crosses the start or end edge on purpose (BLEED of its own width),
//     alternating sides. Mirrored in Arabic with the page (logical start/end).
//   - FULL STRENGTH (D4): the cards carry the sticker edge, so the shapes stay at full colour.
//   - Fixed by the section's size, never random.
export const STRENGTH = 1;
export const GAP = 96;
const MARGIN = 96; // clear of the dividers' lobes at the section's top and bottom (they reach ~70px)
const MIN_SIZE = 160;
const BLEED = 0.38;
const SPARK = 'M50 2 C55 34 66 45 98 50 C66 55 55 66 50 98 C45 66 34 55 2 50 C34 45 45 34 50 2Z';

type Shape = { kind: 'disc' | 'bar' | 'spark'; colour: string; max: number; rotate: number };
const PRESETS: Record<'menu' | 'builder', Shape[]> = {
  menu: [
    { kind: 'disc', colour: 'bg-fokak-teal', max: 544, rotate: 0 },
    { kind: 'bar', colour: 'bg-fokak-orange', max: 960, rotate: -6 },
    { kind: 'spark', colour: 'fill-fokak-yellow', max: 448, rotate: -12 },
  ],
  builder: [
    { kind: 'spark', colour: 'fill-fokak-yellow', max: 416, rotate: -12 },
    { kind: 'disc', colour: 'bg-fokak-orange', max: 480, rotate: 0 },
    { kind: 'bar', colour: 'bg-fokak-purple', max: 704, rotate: 5 },
  ],
};

export type PlacedShape = Shape & { width: number; height: number; top: number; side: 'start' | 'end' };

/** Where each shape goes for a section `height` px tall on a `width` px screen (exported for the tests). */
export function placeShapes(preset: 'menu' | 'builder', height: number, width: number): PlacedShape[] {
  const usable = height - 2 * MARGIN;
  const shapes = PRESETS[preset];
  for (let count = shapes.length; count >= 1; count -= 1) {
    const band = (usable - GAP * (count - 1)) / count;
    // A rotated shape's box is taller than the shape itself: sized so even the rotated box stays inside its band.
    const fit = (shape: Shape) => {
      if (shape.kind === 'bar') {
        const length = Math.min(shape.max, width * 0.7);
        const tilt = Math.abs(Math.sin((shape.rotate * Math.PI) / 180)) * length;
        const thick = Math.min(Math.max(width * 0.12, 112), 208, band - tilt);
        return { w: length, h: thick };
      }
      const side = Math.min(shape.max, width * 0.8, band / 1.25);
      return { w: side, h: side };
    };
    const chosen = shapes.slice(0, count).map((shape) => ({ shape, ...fit(shape) }));
    if (chosen.every(({ shape, w, h }) => (shape.kind === 'bar' ? h >= 96 : w >= MIN_SIZE))) {
      return chosen.map(({ shape, w, h }, i) => ({
        ...shape,
        width: w,
        height: h,
        top: MARGIN + i * (band + GAP) + (band - h) / 2,
        side: i % 2 === 0 ? 'start' : 'end',
      }));
    }
  }
  return [];
}

export default function EdgeShapes({ preset }: { preset: 'menu' | 'builder' }) {
  const layer = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ h: number; w: number } | null>(null);
  useLayoutEffect(() => {
    const el = layer.current;
    if (!el) return undefined;
    const measure = () =>
      setSize((prev) => (prev && prev.h === el.offsetHeight && prev.w === window.innerWidth ? prev : { h: el.offsetHeight, w: window.innerWidth }));
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(el);
    return () => observer?.disconnect();
  }, []);
  const shapes = size ? placeShapes(preset, size.h, size.w) : [];
  return (
    <div ref={layer} aria-hidden="true" data-edge-shapes={preset} className="pointer-events-none absolute inset-0 z-0" style={{ opacity: STRENGTH }}>
      {shapes.map((shape, i) => {
        const offset = `${-shape.width * BLEED}px`;
        const style: CSSProperties = {
          top: shape.top,
          width: shape.width,
          height: shape.height,
          rotate: `${shape.rotate}deg`,
          ...(shape.side === 'start' ? { insetInlineStart: offset } : { insetInlineEnd: offset }),
        };
        return shape.kind === 'spark' ? (
          <svg key={i} data-edge-shape="spark" viewBox="0 0 100 100" className={`absolute block ${shape.colour}`} style={style}>
            <path d={SPARK} />
          </svg>
        ) : (
          <span key={i} data-edge-shape={shape.kind} className={`absolute block rounded-full ${shape.colour}`} style={style} />
        );
      })}
    </div>
  );
}
