import Asterisk from './Asterisk';
import Blob from './Blob';
import Cross from './Cross';
import DotCluster from './DotCluster';
import Smiley from './Smiley';
import Sparkle from './Sparkle';
import Squiggle from './Squiggle';

type Shape = 'sparkle' | 'squiggle' | 'cross' | 'dots' | 'asterisk' | 'smiley' | 'blob';

// A fixed, hand-placed scatter (percentage-based, logical start/end so it
// mirrors correctly under RTL) covering a WHOLE page's worth of vertical
// space, not just one hero section — see `StorefrontBackdrop`'s own
// header comment for why this is a separate component from
// `PatternScatter.tsx` rather than a shared one. Bias toward small
// `offset`s (true edges) with a few deeper into the page for "empty area"
// variety, never a grid. One `smiley` and two `blob` slots only — both
// stay occasional punctuation, never the dominant texture (docs/brand.md).
const LAYOUT: Array<{
  shape: Shape;
  top: string;
  side: 'start' | 'end';
  offset: string;
  size: string;
  rotate: string;
  opacity: string;
  color: string;
  variant?: 'a' | 'b';
}> = [
  { shape: 'blob', top: '2%', side: 'end', offset: '-8%', size: 'h-72 w-72', rotate: 'rotate-6', opacity: 'opacity-[0.12]', color: 'text-fokak-orange', variant: 'a' },
  { shape: 'sparkle', top: '3%', side: 'start', offset: '4%', size: 'h-7 w-7', rotate: '-rotate-12', opacity: 'opacity-25', color: 'text-fokak-purple' },
  { shape: 'dots', top: '9%', side: 'end', offset: '10%', size: 'h-6 w-6', rotate: 'rotate-6', opacity: 'opacity-25', color: 'text-fokak-teal' },
  { shape: 'cross', top: '16%', side: 'start', offset: '30%', size: 'h-5 w-5', rotate: 'rotate-12', opacity: 'opacity-25', color: 'text-fokak-purple' },
  { shape: 'squiggle', top: '24%', side: 'end', offset: '5%', size: 'h-3 w-16', rotate: '-rotate-6', opacity: 'opacity-25', color: 'text-[#FA9501]' },
  { shape: 'asterisk', top: '31%', side: 'start', offset: '3%', size: 'h-6 w-6', rotate: 'rotate-12', opacity: 'opacity-25', color: 'text-fokak-orange' },
  { shape: 'sparkle', top: '40%', side: 'end', offset: '38%', size: 'h-5 w-5', rotate: '-rotate-12', opacity: 'opacity-25', color: 'text-fokak-teal' },
  { shape: 'dots', top: '47%', side: 'start', offset: '8%', size: 'h-7 w-7', rotate: '-rotate-6', opacity: 'opacity-25', color: 'text-fokak-purple' },
  { shape: 'blob', top: '52%', side: 'start', offset: '-10%', size: 'h-64 w-64', rotate: '-rotate-12', opacity: 'opacity-[0.12]', color: 'text-fokak-purple', variant: 'b' },
  { shape: 'cross', top: '58%', side: 'end', offset: '6%', size: 'h-6 w-6', rotate: 'rotate-6', opacity: 'opacity-25', color: 'text-[#FA9501]' },
  { shape: 'squiggle', top: '66%', side: 'start', offset: '34%', size: 'h-3 w-14', rotate: 'rotate-3', opacity: 'opacity-25', color: 'text-fokak-purple' },
  { shape: 'smiley', top: '73%', side: 'end', offset: '4%', size: 'h-7 w-7', rotate: 'rotate-6', opacity: 'opacity-25', color: '' },
  { shape: 'asterisk', top: '81%', side: 'start', offset: '6%', size: 'h-5 w-5', rotate: '-rotate-6', opacity: 'opacity-25', color: 'text-fokak-teal' },
  { shape: 'sparkle', top: '89%', side: 'end', offset: '32%', size: 'h-6 w-6', rotate: '-rotate-12', opacity: 'opacity-25', color: 'text-fokak-purple' },
  { shape: 'dots', top: '95%', side: 'start', offset: '9%', size: 'h-5 w-5', rotate: 'rotate-12', opacity: 'opacity-25', color: 'text-fokak-orange' },
];

// A page-wide, low-density decorative layer using the brand's full
// pattern kit (organic blobs, an occasional smiley, sparkles, squiggles,
// dot-clusters, crosses, asterisks) — meant to sit behind an ENTIRE
// storefront page (mounted once by `Layout.tsx`), not one hero section.
// `PatternScatter.tsx` already does this well for a single section (a
// fixed 10-shape layout, one `color` for the whole scatter); this is a
// distinct component, not a generalisation of it, because a page-long
// backdrop needs a taller scatter, several palette colours mixed in one
// field (not one caller-supplied colour), and blobs — genuinely different
// tuning, not just a different `LAYOUT` array passed to the same shape.
//
// Every rule below is load-bearing, not decoration-of-decoration:
// - `pointer-events-none` + `aria-hidden` + no focusable descendants
//   (every shape component already renders `focusable="false"`) — never
//   interactive, never in the tab order.
// - `absolute inset-0 overflow-hidden` inside a `relative` parent that
//   already has its own height from real content — this NEVER adds
//   height or affects scroll itself, only fills whatever box its parent
//   already occupies.
// - Every opacity sits at 12-25% against the page's own light background
//   — low enough that real text (which this never renders inside of;
//   it's a sibling, not a wrapper) keeps its own full contrast regardless
//   of what's behind it.
// - Percentage/logical (`insetInlineStart`/`insetInlineEnd`) positioning
//   only, the same discipline `PatternScatter.tsx` uses, so the field
//   mirrors correctly under RTL instead of shapes silently landing on
//   the wrong side (or on top of now-flipped text).
// `quiet` drops the two large blobs AND the two squiggles, keeping only the small point marks. The cart asks for
// it (2026-09-28): its blobs ran behind the governorate hint and the minimum-order notice and read as a stain, and a
// squiggle crossed the words of that notice. Both shapes are long enough to reach its text column at some width.
export default function StorefrontBackdrop({ quiet = false }: { quiet?: boolean }) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      {LAYOUT.filter((s) => !quiet || (s.shape !== 'blob' && s.shape !== 'squiggle')).map((s, index) => {
        const style = {
          top: s.top,
          [s.side === 'start' ? 'insetInlineStart' : 'insetInlineEnd']: s.offset,
        };
        const className = `absolute ${s.size} ${s.rotate} ${s.opacity} ${s.color}`;
        switch (s.shape) {
          case 'smiley':
            return <Smiley key={index} face="currentColor" features="#471E87" className={`${className} text-fokak-yellow`} style={style} />;
          case 'blob':
            return <Blob key={index} variant={s.variant ?? 'a'} className={className} style={style} />;
          case 'sparkle':
            return <Sparkle key={index} className={className} style={style} />;
          case 'squiggle':
            return <Squiggle key={index} className={className} style={style} />;
          case 'cross':
            return <Cross key={index} className={className} style={style} />;
          case 'dots':
            return <DotCluster key={index} className={className} style={style} />;
          case 'asterisk':
            return <Asterisk key={index} className={className} style={style} />;
          default:
            return null;
        }
      })}
    </div>
  );
}
