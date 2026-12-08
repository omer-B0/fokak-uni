import type { ReactNode } from 'react';
import OUTLINES from '../../lib/productOutlines.json';

// ⚠️ INTENTIONALLY UNUSED — DO NOT DELETE AS DEAD CODE (owner, 2026-10-06: "keep it"). Nothing renders this today: its
// only caller, the sauce pot, lost its fry on 2026-10-05. It is kept on purpose because it is traced from the
// OWNER'S OWN PHOTOGRAPH and it is the ONLY single-fry asset in the codebase — everything else that shows fries is
// the photo itself or the box-of-fries outline. A test (cookieFryKept.test.ts) fails if this file is removed.
//
// ONE COOKIE FRY, traced from FOKAK's own photograph (fries.webp) by scripts/trace-product-outlines.py — the same
// source and the same script as the Cookie Fries section's box-of-fries mark (owner, 2026-10-03: "don't draw a new
// one … same shape, same colour, same source"). Knife-cut from a slab: straight sides, square edges, and the
// photo's own baked colour (`fill`, the median of its crumb) with its own chips (`detailFill`). Re-run the script,
// never hand-edit the JSON. Any future place that draws a single cookie fry must use this, so the drawings cannot drift apart.
//
// The section's background mark is NOT this: it is the traced box of fries (`ProductOutline name="fries"`), which the
// owner signed off. Do not swap it for this without showing the owner before and after first.

const FRY = OUTLINES.fry as { viewBox: string; transform: string; body: string; detail?: string; fill: string; detailFill: string };
const [, , VB_W, VB_H] = FRY.viewBox.split(' ').map(Number) as [number, number, number, number];

/** Height ÷ width of the traced fry. */
export const FRY_ASPECT = VB_H / VB_W;
export const FRY_COLOURS = { fill: FRY.fill, chips: FRY.detailFill };

export default function CookieFry({
  width,
  id,
  stroke = '#241F3A',
  strokeWidth = 4.5,
  halo,
  children,
}: {
  /** Drawn at the origin of the caller's coordinates, this wide, upright: cut end at y=0, the other end at y=width×FRY_ASPECT. */
  width: number;
  /** A unique id for its clip path (callers pass a useId-derived value). */
  id: string;
  stroke?: string;
  /** In the caller's units. */
  strokeWidth?: number;
  /** A wider halo under the outline, so it still reads on a band the colour of the outline (the ink Sauces band). */
  halo?: string;
  /** Drawn over the fry in the same coordinates and CLIPPED to its traced outline — sauce clinging to it, say. */
  children?: ReactNode;
}) {
  const scale = width / VB_W;
  // The outline's own transform (potrace's 10× flipped units) inside a scale to the requested size.
  const place = `scale(${scale.toFixed(5)}) ${FRY.transform}`;
  // A stroke width in the caller's units, expressed in the path's own units (×10 for potrace, ÷ the scale).
  const pathStroke = (strokeWidth * 10) / scale;
  return (
    <g data-cookie-fry>
      <defs>
        <clipPath id={`fryshape${id}`}>
          <path d={FRY.body} transform={place} />
        </clipPath>
      </defs>
      <path d={FRY.body} transform={place} fill={FRY.fill} />
      {FRY.detail && <path d={FRY.detail} transform={place} fill={FRY.detailFill} />}
      {children && <g clipPath={`url(#fryshape${id})`}>{children}</g>}
      {halo && <path d={FRY.body} transform={place} fill="none" stroke={halo} strokeWidth={pathStroke * 1.8} strokeLinejoin="miter" opacity="0.5" />}
      <path d={FRY.body} transform={place} fill="none" stroke={stroke} strokeWidth={pathStroke} strokeLinejoin="miter" />
    </g>
  );
}
