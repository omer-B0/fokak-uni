import { useLayoutEffect, useRef, useState, type SVGProps } from 'react';
import { SMILEY_EYES, SMILEY_EYES_SMALL, SMILEY_FACE, SMILEY_PARTS, SMILEY_RED, SMILEY_SMALL_BELOW_PX } from '../../lib/logoArt';

// THE ONE SMILEY (owner, 2026-11-30, round 7): every smiley in the product is the HERO'S FACE — the traced brand smiley
// (its disc and its smile, lib/logoArt.ts) with OVAL eyes (SMILEY_EYES). This component used to be a different,
// hand-drawn face (a dot eye and a wink); it now draws the same face at any size. Not changed, on purpose: the favicon,
// app icons and og-image (they show the logo badge), the pattern artwork's smileys and the hero's faint smile marks.
//
// `face` fills the disc, `features` paints the eyes and the smile, `outline` (optional) strokes the disc's edge — pass
// pairs that read on the surface behind. `blink` opts into the ambient blink on the left eye (off under reduced motion).
export default function Smiley({
  face = 'currentColor',
  features = '#471E87',
  outline,
  className = 'h-8 w-8',
  blink = false,
  blinkDelayMs = 0,
  ...props
}: {
  face?: string;
  features?: string;
  outline?: string;
  blink?: boolean;
  blinkDelayMs?: number;
} & SVGProps<SVGSVGElement>) {
  // ONE FACE, TWO SIZES (round 8): drawn below 32px wide it takes ROUND eyes (SMILEY_EYES_SMALL); the face measures
  // itself, so no caller has to say how big it is.
  const svgRef = useRef<SVGSVGElement>(null);
  const [small, setSmall] = useState(false);
  useLayoutEffect(() => {
    const el = svgRef.current;
    if (!el) return undefined;
    const measure = () => setSmall(el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().width < SMILEY_SMALL_BELOW_PX);
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const eyes = small ? SMILEY_EYES_SMALL : SMILEY_EYES;
  const pad = outline ? 12 : 0;
  const { cx, cy, r } = SMILEY_FACE;
  return (
    <svg
      ref={svgRef}
      data-smiley-eyes-shape={small ? 'round' : 'oval'}
      viewBox={`${cx - r - pad} ${cy - r - pad} ${2 * (r + pad)} ${2 * (r + pad)}`}
      className={className}
      aria-hidden="true"
      focusable="false"
      data-smiley
      {...props}
    >
      <circle cx={cx} cy={cy} r={r} fill={face} {...(outline ? { stroke: outline, strokeWidth: 22 } : {})} />
      {eyes.map((eye, i) => (
        <ellipse
          key={i}
          {...eye}
          fill={features}
          className={blink && i === 0 ? 'animate-fokak-blink motion-reduce:animate-none' : undefined}
          style={blink && i === 0 ? { transformBox: 'fill-box', transformOrigin: 'center', animationDelay: `${blinkDelayMs}ms` } : undefined}
        />
      ))}
      <g transform={SMILEY_RED.transform}>
        <path d={SMILEY_PARTS.smile} fill={features} />
      </g>
    </svg>
  );
}
