import { useState, type CSSProperties, type ReactNode, type SVGProps } from 'react';
import { Link } from 'react-router-dom';
import Burst from '../../components/ui/Burst';
import Cross from '../../components/ui/Cross';
import DotCluster from '../../components/ui/DotCluster';
import Smiley from '../../components/ui/Smiley';
import Sparkle from '../../components/ui/Sparkle';
import Squiggle from '../../components/ui/Squiggle';
import type { PALETTE } from '../../lib/palette';
import { STICKER_COPY, type StickerWord } from '../../lib/stickerCopy';

// The /links page's pieces: the button, its icons and the gutter marks. The LINKS config stays in LinksPage.tsx.

export type LinkIcon = 'menu' | 'instagram' | 'tiktok' | 'whatsapp' | 'facebook' | 'threads' | 'x' | 'youtube' | 'link';
export type LinkItem = { id: string; label: string; href: string; icon: LinkIcon; external: boolean };

/** The icon tile's colour, by position — the chips' "each sticker has its own colour", never random. */
const ACCENTS = [
  { tile: 'bg-fokak-teal', icon: 'text-fokak-purple' },
  { tile: 'bg-fokak-purple', icon: 'text-fokak-cream' }, // was orange (2026-11-28: not a brand-book colour)
  { tile: 'bg-fokak-orange', icon: 'text-fokak-purple' },
  { tile: 'bg-fokak-yellow', icon: 'text-fokak-purple' },
  { tile: 'bg-fokak-purple', icon: 'text-fokak-cream' },
] as const;

// THE BUTTON: the category chips' sticker (ink outline, hard ink shadow, display face, a colour of its own), laid
// full width as a tap target, with a ticket-stub tab. Cream with ink words (14.6:1), always opaque: the pattern may sit behind a button,
// never under its words. Hover and press live in styles/index.css ("THE /links BUTTONS"): the hover is inside
// `@media (hover: hover)`, so a phone can never be left holding it; the press is driven by pointer events
// (`data-pressed`) as well as `:active`, because iOS applies `:active` to a tap only with a touch listener.
export function LinkButton({
  item,
  index,
  primary = false,
  tab = false,
}: {
  item: LinkItem;
  /** Position in the stack: picks the icon tile's colour. */
  index: number;
  /** The menu: purple with white words (9.1:1). */
  primary?: boolean;
  /** A coloured stub along the start edge, ticket-style. */
  tab?: boolean;
}) {
  const [pressed, setPressed] = useState(false);
  const release = () => setPressed(false);
  const accent = primary ? { tile: 'bg-fokak-yellow', icon: 'text-fokak-purple' } : ACCENTS[index % ACCENTS.length]!;
  const className = `links-btn relative flex min-h-[4rem] w-full items-center gap-4 overflow-hidden rounded-2xl border-[3px] border-fokak-purple py-2.5 pe-4 font-display text-xl font-extrabold ltr:uppercase ltr:tracking-wide ${
    tab ? 'ps-0' : 'ps-3'
  } ${primary ? 'bg-fokak-purple text-white' : 'bg-fokak-cream text-fokak-purple'}`;
  const body: ReactNode = (
    <>
      {tab && <span aria-hidden="true" className={`links-tab w-3 self-stretch border-e-[3px] border-fokak-purple ${accent.tile}`} />}
      <span
        aria-hidden="true"
        className={`links-icon grid h-11 w-11 shrink-0 place-items-center rounded-xl border-[3px] border-fokak-purple shadow-[2px_2px_0_#241F3A] ${accent.tile}`}
      >
        <PlatformIcon icon={item.icon} className={`h-6 w-6 ${accent.icon}`} />
      </span>
      {/* A Latin platform name inside an Arabic line: isolated, so it never reorders the line. */}
      <bdi className="min-w-0 flex-1">{item.label}</bdi>
      {item.external && <IconOut className="h-5 w-5 shrink-0 opacity-70 rtl:-scale-x-100" />}
    </>
  );
  const shared = {
    className,
    'data-link': item.id,
    'data-pressed': pressed || undefined,
    onPointerDown: () => setPressed(true),
    onPointerUp: release,
    onPointerCancel: release,
    onPointerLeave: release,
  };
  return item.external ? (
    <a href={item.href} target="_blank" rel="noopener noreferrer" {...shared}>
      {body}
    </a>
  ) : (
    <Link to={item.href} {...shared}>
      {body}
    </Link>
  );
}

// ── The gutter marks: the site's own doodles and stickers (docs/brand.md's pattern vocabulary), placed from a FIXED
// table — never Math.random — so the page looks the same on every load. Logical sides, so Arabic mirrors; tilts
// mirror through --flip. Desktop only (`lg`): a phone's gutters have no room, and nothing may cover a button.
// `inset` keeps every mark inside the gutter at 1024px, where the 28rem column leaves 28% each side.
type Mark =
  | { kind: 'sparkle' | 'cross' | 'dots' | 'squiggle'; color: string }
  | { kind: 'smiley'; face: string; features: string }
  | { kind: 'burst'; word: StickerWord; fill: keyof typeof PALETTE };
export type Placed = Mark & { side: 'start' | 'end'; inset: number; top: number; size: string; rotate?: number };

export function GutterMarks({ marks }: { marks: Placed[] }) {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 hidden lg:block">
      {marks.map((m, i) => {
        const place: CSSProperties = { top: `${m.top}%`, [m.side === 'start' ? 'insetInlineStart' : 'insetInlineEnd']: `${m.inset}%` };
        if (m.kind === 'burst') {
          return <Burst key={i} word={STICKER_COPY.words[m.word]} fill={m.fill} rotate={m.rotate ?? 0} className={m.size} style={place} />;
        }
        const style: CSSProperties = { ...place, transform: `rotate(calc(${m.rotate ?? 0}deg * var(--flip)))` };
        if (m.kind === 'smiley') {
          return <Smiley key={i} face={m.face} features={m.features} data-decor="doodle" className={`absolute ${m.size}`} style={style} />;
        }
        const Shape = { sparkle: Sparkle, cross: Cross, dots: DotCluster, squiggle: Squiggle }[m.kind];
        return <Shape key={i} data-decor="doodle" className={`absolute ${m.size} ${m.color}`} style={style} />;
      })}
    </div>
  );
}

// ── Icons: small inline line drawings, no icon library. Simplified marks, not the platforms' official artwork. ──
function Svg({ children, ...props }: SVGProps<SVGSVGElement> & { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

/** "Opens somewhere else": an arrow out of the box. */
function IconOut(props: SVGProps<SVGSVGElement>) {
  return (
    <Svg strokeWidth={2.5} {...props}>
      <path d="M8 16L16 8M9 8h7v7" />
    </Svg>
  );
}

export function PlatformIcon({ icon, ...props }: SVGProps<SVGSVGElement> & { icon: LinkIcon }) {
  switch (icon) {
    case 'menu':
      return (
        <Svg {...props}>
          <circle cx="12" cy="12" r="9.5" />
          <circle cx="8.5" cy="9" r="1.2" fill="currentColor" stroke="none" />
          <circle cx="14.5" cy="8" r="1.2" fill="currentColor" stroke="none" />
          <circle cx="15.5" cy="14" r="1.2" fill="currentColor" stroke="none" />
          <circle cx="9.5" cy="15.5" r="1.2" fill="currentColor" stroke="none" />
        </Svg>
      );
    case 'instagram':
      return (
        <Svg {...props}>
          <rect x="2.5" y="2.5" width="19" height="19" rx="5.5" />
          <circle cx="12" cy="12" r="4.2" />
          <circle cx="17.4" cy="6.6" r="1" fill="currentColor" stroke="none" />
        </Svg>
      );
    case 'tiktok':
      return (
        <Svg {...props}>
          <path d="M14 3v11.5a3.5 3.5 0 1 1-3.5-3.5" />
          <path d="M14 3c.6 2.6 2.5 4.4 5.5 4.8" />
        </Svg>
      );
    case 'whatsapp':
      return (
        <Svg {...props}>
          <path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8z" />
          <path d="M9 8.8c0 3.3 2.9 6.2 6.2 6.2l1-1.6-1.9-1-.9.9a4 4 0 0 1-2.7-2.7l.9-.9-1-1.9z" fill="currentColor" stroke="none" />
        </Svg>
      );
    case 'facebook':
      return (
        <Svg {...props}>
          <path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z" />
        </Svg>
      );
    case 'threads':
      return (
        <Svg {...props}>
          <circle cx="12" cy="12" r="4" />
          <path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-3.9 7.9" />
        </Svg>
      );
    case 'x':
      return (
        <Svg {...props}>
          <path d="M4 4h4.5L20 20h-4.5z" />
          <path d="M20 4l-6.8 7.6M4 20l6.8-7.6" />
        </Svg>
      );
    case 'youtube':
      return (
        <Svg {...props}>
          <path d="M22.5 6.4a2.8 2.8 0 0 0-1.9-2C18.9 4 12 4 12 4s-6.9 0-8.6.5a2.8 2.8 0 0 0-1.9 2A29 29 0 0 0 1 11.8a29 29 0 0 0 .5 5.3 2.8 2.8 0 0 0 1.9 1.9c1.7.5 8.6.5 8.6.5s6.9 0 8.6-.5a2.8 2.8 0 0 0 1.9-1.9 29 29 0 0 0 .5-5.3 29 29 0 0 0-.5-5.4z" />
          <path d="M9.8 15l5.7-3.2-5.7-3.3z" fill="currentColor" />
        </Svg>
      );
    default:
      return (
        <Svg {...props}>
          <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" />
          <path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" />
        </Svg>
      );
  }
}
