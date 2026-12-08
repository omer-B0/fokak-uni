import Cross from './Cross';
import DotCluster from './DotCluster';
import Smiley from './Smiley';
import Sparkle from './Sparkle';

type Shape = 'sparkle' | 'cross' | 'dots' | 'smiley';

// A fixed, hand-placed scatter layout (percentage-based, logical
// start/end so it mirrors correctly under RTL — same discipline as the
// SmileyScatter this replaces, see the project's design notes §8's RTL audit). Mostly
// sparkle/cross/dot-cluster — the brand's "sophisticated end" — with the
// Smiley reserved for exactly one slot, as occasional punctuation rather
// than the dominant texture (the project's design notes §1).
type Slot = {
  shape: Shape;
  top: string;
  side: 'start' | 'end';
  offset: string;
  size: string;
  rotate: string;
  opacity: string;
};

// Where the hero's text is decides where a scatter may sit, and the audit (scripts/browser-audit.mjs) fails if a
// shape overlaps text at any width. Two layouts, both confined to the page's outer edge:
//   'edges'  centred content (the catalog hero): shapes hug either edge, offsets up to 9%.
//   'end'    start-aligned content (the box builder hero): shapes only on the END side, offsets up to 12%.
// The scatter is hidden below `sm`: on a phone the text spans the whole width, so there is no free edge.
const LAYOUTS: Record<'edges' | 'end', Slot[]> = {
  edges: [
    { shape: 'sparkle', top: '6%', side: 'start', offset: '2%', size: 'h-8 w-8', rotate: '-rotate-12', opacity: 'opacity-25' },
    { shape: 'cross', top: '14%', side: 'end', offset: '6%', size: 'h-6 w-6', rotate: 'rotate-12', opacity: 'opacity-20' },
    { shape: 'dots', top: '30%', side: 'start', offset: '7%', size: 'h-7 w-7', rotate: 'rotate-6', opacity: 'opacity-15' },
    { shape: 'sparkle', top: '26%', side: 'end', offset: '2%', size: 'h-6 w-6', rotate: '-rotate-6', opacity: 'opacity-20' },
    { shape: 'cross', top: '50%', side: 'start', offset: '3%', size: 'h-5 w-5', rotate: 'rotate-12', opacity: 'opacity-20' },
    { shape: 'sparkle', top: '58%', side: 'end', offset: '7%', size: 'h-9 w-9', rotate: '-rotate-12', opacity: 'opacity-20' },
    { shape: 'dots', top: '74%', side: 'start', offset: '6%', size: 'h-6 w-6', rotate: '-rotate-6', opacity: 'opacity-15' },
    { shape: 'smiley', top: '82%', side: 'end', offset: '3%', size: 'h-8 w-8', rotate: 'rotate-6', opacity: 'opacity-20' },
    { shape: 'cross', top: '88%', side: 'start', offset: '2%', size: 'h-5 w-5', rotate: 'rotate-12', opacity: 'opacity-15' },
  ],
  end: [
    { shape: 'sparkle', top: '30%', side: 'end', offset: '4%', size: 'h-8 w-8', rotate: '-rotate-12', opacity: 'opacity-25' },
    { shape: 'cross', top: '46%', side: 'end', offset: '10%', size: 'h-6 w-6', rotate: 'rotate-12', opacity: 'opacity-20' },
    { shape: 'dots', top: '58%', side: 'end', offset: '3%', size: 'h-7 w-7', rotate: 'rotate-6', opacity: 'opacity-15' },
    { shape: 'sparkle', top: '70%', side: 'end', offset: '9%', size: 'h-6 w-6', rotate: '-rotate-6', opacity: 'opacity-20' },
    { shape: 'smiley', top: '80%', side: 'end', offset: '2%', size: 'h-8 w-8', rotate: 'rotate-6', opacity: 'opacity-20' },
    { shape: 'cross', top: '14%', side: 'end', offset: '12%', size: 'h-5 w-5', rotate: 'rotate-12', opacity: 'opacity-15' },
  ],
};

const SHAPE_COMPONENT: Record<Exclude<Shape, 'smiley'>, typeof Sparkle> = {
  sparkle: Sparkle,
  cross: Cross,
  dots: DotCluster,
};

// The pattern field replacing SmileyScatter (the project's design notes §1: "sparkles,
// squiggles, crosses and dot-clusters as the primary decorative
// vocabulary; the smiley reserved as an occasional punctuation mark, not
// a background texture"). Always aria-hidden, always behind foreground
// content (caller stacks it first / z-0). `color` sets the shapes'
// currentColor; `smileyFace`/`smileyFeatures` only matter for the single
// smiley slot.
export default function PatternScatter({
  layout = 'edges',
  color = 'text-fokak-navy',
  smileyFace = 'currentColor',
  smileyFeatures = '#241F3A',
}: {
  /** Which edges are free of text: see LAYOUTS. */
  layout?: 'edges' | 'end';
  color?: string;
  smileyFace?: string;
  smileyFeatures?: string;
}) {
  return (
    <div className="pointer-events-none absolute inset-0 hidden overflow-hidden sm:block" aria-hidden="true">
      {LAYOUTS[layout].map((s, index) => {
        const style = {
          top: s.top,
          [s.side === 'start' ? 'insetInlineStart' : 'insetInlineEnd']: s.offset,
        };
        if (s.shape === 'smiley') {
          return (
            <Smiley
              key={index}
              face={smileyFace}
              features={smileyFeatures}
              data-decor="scatter"
              className={`absolute ${s.size} ${s.rotate} ${s.opacity}`}
              style={style}
            />
          );
        }
        const ShapeComponent = SHAPE_COMPONENT[s.shape];
        return (
          <ShapeComponent
            key={index}
            data-decor="scatter"
            className={`absolute ${s.size} ${s.rotate} ${s.opacity} ${color}`}
            style={style}
          />
        );
      })}
    </div>
  );
}
