// The brand palette as runtime values, for code that needs to compute with colours
// (contrast, seam assignment) rather than just paint with a Tailwind class.
//
// This is a fourth copy of the palette (tailwind.config.ts, styles/index.css and the mascot
// colour module are the others), so styles/__tests__/palette.test.ts fails if it drifts.
// Values are the measured ones from the pattern artwork — see docs/brand.md.
export const PALETTE = {
  yellow: '#FFD400',
  purple: '#471E87',
  teal: '#009D92',
  cream: '#FDEBDB',
  // NAVY (owner, 2026-11-30): the palette's dark colour — the pattern sheet's 1E1E2F hue-shifted toward violet to sit
  // with purple. Cream 13.57, white 15.76, yellow 11.01, teal 4.68 (body text on teal at last).
  navy: '#241F3A',
  // ORANGE (owner, 2026-11-30; #EF893F → #FF851A the same day): same hue, chroma 0.151 → 0.180 — in line with yellow
  // (0.181) and the deleted coral (0.201); #EF893F was the least saturated colour in the palette and read as muddy.
  // Navy on it 6.47, purple 4.78; CREAM NEVER (2.10). Beside yellow as large surfaces: two colours (ΔE 47.8).
  orange: '#FF851A',
} as const;

/** The derived shades (docs/brand.md): purple's hover and active, and the deep yellow. Hover colours only. */
export const DERIVED = {
  purpleHover: '#3C1A73',
  purpleActive: '#351664',
  yellowDeep: '#EBC300',
} as const;

export const WHITE = '#FFFFFF';

/** WCAG relative luminance of a `#RRGGBB` colour. */
export function luminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two `#RRGGBB` colours (1–21). */
/** How far apart two colours LOOK (CIE76 ΔE in Lab, D65). Luminance contrast misses hue: cream and yellow are 1.23:1
 *  but plainly two colours (ΔE ≈ 40). Used where states of one control must never look alike (lib/cardTone.ts). */
export function deltaE(a: string, b: string): number {
  const lab = (hex: string) => {
    const [r, g, b2] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    const x = (r * 0.4124 + g * 0.3576 + b2 * 0.1805) / 0.95047;
    const y = r * 0.2126 + g * 0.7152 + b2 * 0.0722;
    const z = (r * 0.0193 + g * 0.1192 + b2 * 0.9505) / 1.08883;
    const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))] as const;
  };
  const [l1, a1, b1] = lab(a);
  const [l2, a2, b3] = lab(b);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b3);
}

export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
