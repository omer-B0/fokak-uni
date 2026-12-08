import Smiley from './Smiley';

// The nav's smiley (2026-11-30, round 7): THE ONE SMILEY (components/ui/Smiley.tsx) — no longer its own traced sticker.
// An orange face with purple features and a purple edge, so it reads on the yellow nav and the purple one alike.
// Decoration only.
export default function BrandSmiley({ className = 'h-8 w-8' }: { className?: string }) {
  return <Smiley face="#FF851A" features="#471E87" outline="#471E87" className={`shrink-0 ${className}`} data-brand-smiley />;
}
