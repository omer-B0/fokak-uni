import type { SVGProps } from 'react';
import OUTLINES from '../../lib/productOutlines.json';

// Outlines of FOKAK's own products, TRACED from our own photographs (scripts/trace-product-outlines.py
// writes lib/productOutlines.json; re-run it when a photo changes). The body is drawn as a line, the
// detail — the cookie's chocolate pool, the brownie's crackle, the chips in the bites and fries — as
// small filled shapes. currentColor, decorative only: aria-hidden, never focusable.
export type ProductOutlineName = keyof typeof OUTLINES;

type Outline = { viewBox: string; transform: string; body: string; detail?: string; circles?: number[][] };

export default function ProductOutline({ name, ...props }: { name: ProductOutlineName } & SVGProps<SVGSVGElement>) {
  const outline = OUTLINES[name] as Outline;
  return (
    <svg viewBox={outline.viewBox} aria-hidden="true" focusable="false" {...props}>
      {outline.circles ? (
        // A PILE (the bites): one circle per piece, back to front. Each is filled with the surface
        // behind the icon (`--outline-fill`, set by the caller) so a front bite hides the line of the
        // one behind it, the way a drawing of a pile does. Without the variable, no fill.
        outline.circles.map(([x, y, r], i) => (
          <circle key={i} cx={x} cy={y} r={r} fill="var(--outline-fill, none)" stroke="currentColor" strokeWidth="3" vectorEffect="non-scaling-stroke" />
        ))
      ) : (
        <g transform={outline.transform}>
          <path d={outline.body} fill="none" stroke="currentColor" strokeWidth="3" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        </g>
      )}
      {outline.detail && (
        <g transform={outline.transform}>
          <path d={outline.detail} fill="currentColor" />
        </g>
      )}
    </svg>
  );
}
