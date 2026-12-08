import { useContext, type HTMLAttributes } from 'react';
import { ButtonRevealContext } from './Button';

export type CardTone = 'neutral' | 'yellow' | 'orange' | 'purple' | 'teal';

// 'neutral' is the original white-on-cream card, unchanged, and stays the
// default everywhere it's already used (checkout/cart summaries, form-
// adjacent cards, and — post-Phase-8 redesign — the catalog/product-detail
// tiles too, now that those are built around a real photo rather than a
// rotating colour-block illustration; see ProductImagePlaceholder.tsx).
// The brand tones remain available for anything that still wants a
// colour-blocked card — dark ink text on yellow/coral/teal/orange, cream
// text on purple, matching the Phase 8 contrast audit in the project's design notes §8
// (teal/orange/coral/yellow are all ink-text backgrounds — see the
// contrast table in docs/brand.md). POS still uses 'yellow'/'purple'
// directly (PosLoginPage, PosSessionPage).
const TONES: Record<CardTone, string> = {
  neutral: 'border border-fokak-purple/10 bg-white text-fokak-purple shadow-sm',
  yellow: 'bg-fokak-yellow text-fokak-purple shadow-sm',
  // Teal and coral carry NAVY words (4.68 / 5.23; owner, 2026-11-30) — the cream plates of round 4 are gone.
  orange: 'bg-fokak-orange text-fokak-navy shadow-sm',
  purple: 'bg-fokak-purple text-fokak-cream shadow-sm',
  teal: 'bg-fokak-teal text-fokak-navy shadow-sm',
};

// A neutral card that holds its edge on a bold colour band: white on yellow is only 1.7:1 and
// the ordinary `border-ink/10` is invisible there, so a colour-blocked page gives its cards a
// full ink border and a hard offset shadow (the "hard edge" rule in docs/brand.md). The shadow
// colour is the CSS variable, not a literal, so it can't drift from the palette.
const OUTLINED_NEUTRAL =
  'border-2 border-fokak-purple bg-fokak-cream text-fokak-purple shadow-[3px_3px_0_0_#241F3A]';

// NO PURE WHITE IN THE STOREFRONT (owner, 2026-11-29: "white on white"): a neutral card there is CREAM #FDEBDB, lifted off
// the cream page by DEPTH, not a colour — the ink outline and a hard offset shadow (the sticker treatment). The booth POS keeps its
// white cards exactly as they were (it was deliberately left untouched): ButtonRevealContext is false there.
const STOREFRONT_NEUTRAL =
  'border-2 border-fokak-purple bg-fokak-cream text-fokak-purple shadow-[4px_4px_0_#241F3A] rtl:shadow-[-4px_4px_0_#241F3A]';

export default function Card({
  tone = 'neutral',
  padding = true,
  sharp = false,
  outlined = false,
  className = '',
  ...props
}: HTMLAttributes<HTMLDivElement> & { tone?: CardTone; padding?: boolean; sharp?: boolean; outlined?: boolean }) {
  const storefront = useContext(ButtonRevealContext);
  // `padding` is a real prop, not a className override — Tailwind's
  // generated stylesheet emits `.p-4` after `.p-0`/`.p-3\.5` (verified via
  // the compiled output), so a caller's override utility loses the
  // cascade tiebreak when both classes are present on the same element.
  // Callers that need their own padding (a full-bleed image, a tighter
  // row) pass `padding={false}` and supply their own p-* in `className`
  // instead of fighting this component's default.
  //
  // `sharp` is the opt-in "hard edge vs. soft" structural contrast from
  // the project's design notes §1 — near-square corners instead of the original rounded-2xl
  // pill-adjacent radius. Defaults to false (unchanged rounded-2xl) so the
  // POS screens that already consume this component (PosLoginPage,
  // PosSessionPage) render byte-for-byte the same as before — POS is
  // explicitly out of scope for this redesign. Only customer-facing pages
  // pass sharp.
  return (
    <div
      className={`${sharp ? 'rounded-md' : 'rounded-2xl'} ${padding ? 'p-4' : ''} ${outlined && tone === 'neutral' ? OUTLINED_NEUTRAL : tone === 'neutral' && storefront ? STOREFRONT_NEUTRAL : TONES[tone]} ${className}`}
      {...props}
    />
  );
}
