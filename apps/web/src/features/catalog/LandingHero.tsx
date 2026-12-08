import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type Ref, type RefObject } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { goToCategory, isPlainClick } from './categoryFlight';
import HoverFill from '../../components/ui/HoverFill';
import SectionWave, { WAVE_HEIGHT } from '../../components/ui/SectionWave';
import { categoryHref, type MenuCategory } from '../../lib/menuCategories';
import { CategoryPicture, categoryName } from './CategorySelector';
import { SMILEY_EYES, SMILEY_FACE, SMILEY_PARTS, SMILEY_RED } from '../../lib/logoArt';
import { useLanguage } from '../../i18n/provider';
import { CARD_TONE_CLASS, categoryLabelTone } from '../../lib/cardTone';
import { pickLine, SMILEY_LINES, type SmileyLine } from '../../lib/smileyLines';

// THE LANDING HERO (2026-11-26, the designer's mock; replaced CatalogHero). Flat colour, no photographic background:
// purple across ~two thirds, coral across the end third (it was the designer's red until the brand-book palette,
// 2026-11-28, which has no pure red), split by a soft vertical S-curve — one lobe pushing into the purple, one swinging
// back toward the edge. Inline SVG, never an image. Mirrored in Arabic (the purple is on the start side in both).
//
//   - CENTRE: THE BRAND SMILEY, large (~32–40% of the width), overlapping the colour boundary — a yellow face with the
//     traced smiley drawn over it in purple (lib/logoArt.ts). VECTOR, so it is sharp at every size.
//     It REPLACED THE PRODUCT PHOTO on 2026-11-28 (owner: nothing pixelated ships): the only cut-out in the repo,
//     public/products/product-3ady.webp, is 900×900 px and soft even at that size, and the hero draws it up to 544 CSS
//     px — ~1090 px on a 2× screen. A higher-resolution cut-out (at least 1100 px, transparent background) can return
//     here; the larger product photos (1254 px) have no transparency. THE SMILE ARC that sat under the photo is GONE
//     with it: a smiley above a smile is the same joke twice (owner).
//   - START, ON PURPLE: the page's h1, "Big mood. Small bites." in Baloo 2 (owner: the mock has no headline; the h1
//     and its copy stay), the brand line under it — cream, upper-case, body-face Medium (cream on purple 10.0:1; cream
//     on coral only 2.6:1, so it stays on the purple) — and the "See the menu" button, yellow. The brand line moved here
//     from the bottom end corner on 2026-11-28, when the ring took the centre and the end side.
//   - FROM lg THE RING OF CATEGORIES around the smiley is the page's navigation (HeroRing, below).
//   - BELOW 1024: stacked — words on purple first (h1, brand line, button), then the smiley over the coral; the
//     category row under the hero does the ring's job. The browser audit measures what is really painted behind every
//     line of this hero ([data-hero]).

// The boundary, in a 100×100 box stretched over the hero. Coral is everything END-side of the curve. From the top it
// bows INTO the purple (to x≈54 at a third of the way down), then swings back out to the edge (x≈95 at the bottom),
// leaving the bottom end corner purple for the brand line.
// 2026-11-29: redrawn so it runs BETWEEN the ring's tiles, never through one — down the gap between the top tile and the
// upper-start tile, then diagonally through the gap between the lower-end tile and the bottom one — so the first half of
// the ring (top, upper end, lower end) sits wholly on coral and the other half wholly on purple (measured: 100% each,
// at 1024–1440, both languages; nudged right 2026-11-29 to clear a 4% sliver on the upper-start tile at 1024).
// ROUND 7 (2026-11-29): the ring is now a crown of four across the top and two add-ons low down, so the boundary runs
// DOWN THE RING'S MIDDLE — through the narrow gap between the two top tiles, behind the face, through the wide gap between
// the two low tiles — then sweeps out to the end edge below the ring. Left half purple, right half coral, every tile on one.
const WAVE_WIDE = 'M65.8 0 C66.1 10 66.2 20 66 30 C65.6 42 66.6 52 66 62 C65.6 70 66.2 76 66.6 82 C68 90 76 96 86 100 L100 100 L100 0 Z';
// Phone: the same idea turned on its side — coral below a wave that the smiley sits across.
const WAVE_PHONE = 'M0 46 C22 30 40 62 62 48 C78 38 90 40 100 32 L100 100 L0 100 Z';

function Wave({ d, className }: { d: string; className: string }) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 100 100" preserveAspectRatio="none" className={`pointer-events-none absolute inset-0 h-full w-full rtl:-scale-x-100 ${className}`}>
      <path d={d} className="fill-fokak-teal" />
    </svg>
  );
}

// The brand smiley as a sticker: the yellow face disc, then the traced ring, eyes and smile (and offset shadow lobe) in
// purple — the trace split into its parts (lib/logoArt.ts SMILEY_PARTS), so the eyes and the smile can move on their own.
// Decorative (the h1 carries the words), so hidden from assistive technology.
//
// AT REST (owner, 2026-11-29: "where is the face supposed to sit when nothing is hovered?"): dead centre of the ring,
// upright, the drawn smile, the eyes CENTRED — looking straight out at the visitor. That is where it starts, where it
// sits on a phone or a touch screen, under reduced motion, whenever the pointer is off the hero, and where every
// reaction below returns to (each is a transition back to these values, never a jump).
//
// IT REACTS (owner, 2026-11-28), from lg only, where the ring is, and only for a pointer that hovers and a visitor who
// has not asked for reduced motion (everything below is off then — styles/index.css "THE SMILEY REACTS"):
//   - the EYES follow the pointer, within a small range (EYE_RANGE: at most 24 units of 920 across, 18 down — the eye is
//     ~55 wide, so they shift, they never leave the face). Set as two CSS custom properties from a pointermove, once per
//     frame — no React render per move;
//   - hovering (or keyboard-focusing) a category: INTEREST — the eyes go WIDE and look at it, and the whole face LEANS
//     IN toward it (14px that way, tilted up to 7°). It replaced the smile growing (2026-11-29: "weak"): curiosity is a
//     character beat; a bigger smile was only a size change.
// MORE PERSONALITY (owner, 2026-11-29) — three moments, each ONCE per cause, none of them on anything clickable, none
// looping, all off under reduced motion (styles/index.css "THE SMILEY REACTS"):
//   - a WINK on arrival (the right eye, once, ~1s in): it says hello the way the brand talks — cheeky, not loud;
//   - a "YUM" BOUNCE when a category is chosen: one squash-and-stretch, the smiley approving the choice.
const EYE_RANGE = { x: 24, y: 18 };
/** How far the face leans toward a hovered category: % of its own size, in every direction (2026-11-29). */
const LEAN = 4;
/** How far the pointer must be (px) for the eyes to reach the edge of their range. */
const EYE_REACH = 420;

function HeroSmiley({
  className,
  lookAt,
  svgRef,
  lively = false,
  yum = 0,
}: {
  className: string;
  lookAt?: number | null;
  svgRef?: Ref<SVGSVGElement>;
  /** The ring's smiley: it winks once on arrival (the phone's smiley is still). */
  lively?: boolean;
  /** Bumps each time a category is chosen: the smiley does ONE "yum" bounce (keyed, so it replays per choice). */
  yum?: number;
}) {
  const looking = lookAt !== undefined && lookAt !== null;
  return (
    <svg
      ref={svgRef}
      aria-hidden="true"
      focusable="false"
      data-hero-smiley
      data-smiley-interested={looking || undefined}
      data-smiley-lively={lively || undefined}
      data-smiley-yum={yum > 0 ? yum % 2 : undefined}
      // Cropped to the FACE itself (a 680-unit square round the disc): with the halo gone, the face is the whole object,
      // centred in its box.
      viewBox={`${SMILEY_FACE.cx - 340} ${SMILEY_FACE.cy - 340} 680 680`}
      // NO soft shadow (owner, 2026-11-29: the heavy shadow was the problem — the face keeps a clean OUTLINE instead).
      className={className}
      style={
        looking
          ? ({
              '--look-x': `${Math.cos(lookAt) * EYE_RANGE.x}px`,
              '--look-y': `${Math.sin(lookAt) * EYE_RANGE.y}px`,
              // The face LEANS IN toward the hovered category — the SAME distance in every direction (it barely moved up
              // or down before), as a share of its OWN size, so the gap it keeps to the tiles holds at every width:
              // LEAN (4% of the face) leaves ≥ 4% of the ring between the face and the nearest tile, the hovered tile's
              // grow included (measured in the report). It also tilts, up to 7°, by how far to the side the tile is.
              '--look-tilt': `${(Math.cos(lookAt) * 7).toFixed(2)}deg`,
              '--lean-x': `${(Math.cos(lookAt) * LEAN).toFixed(2)}%`,
              '--lean-y': `${(Math.sin(lookAt) * LEAN).toFixed(2)}%`,
            } as CSSProperties)
          : undefined
      }
    >
      {/* THE FACE ALONE (owner, 2026-11-29): the yellow disc with a clean INK OUTLINE (non-scaling, 3.5px) — the purple
          halo round it (the trace's ring and offset shadow lobe, SMILEY_PARTS.ring) is gone, and so is any soft shadow. */}
      <circle
        cx={SMILEY_FACE.cx}
        cy={SMILEY_FACE.cy}
        r={SMILEY_FACE.r}
        data-smiley-outline
        className="fill-fokak-yellow stroke-fokak-purple"
        strokeWidth={3.5}
        vectorEffect="non-scaling-stroke"
      />
      <g data-smiley-eyes className="smiley-eyes">
        {/* Each eye in its own group, so both can WIDEN about their own centres (interest) and the right one can wink. */}
        <g data-smiley-eye className="smiley-eye" style={{ transformOrigin: `${SMILEY_PARTS.eyeLeftCentre.x}px ${SMILEY_PARTS.eyeLeftCentre.y}px` }}>
          <ellipse {...SMILEY_EYES[0]} className="fill-fokak-purple" />
        </g>
        <g data-smiley-eye className="smiley-eye" style={{ transformOrigin: `${SMILEY_PARTS.eyeRightCentre.x}px ${SMILEY_PARTS.eyeRightCentre.y}px` }}>
          <g
            data-smiley-wink
            className="smiley-wink"
            style={{ transformOrigin: `${SMILEY_PARTS.eyeRightCentre.x}px ${SMILEY_PARTS.eyeRightCentre.y}px` }}
          >
            <ellipse {...SMILEY_EYES[1]} className="fill-fokak-purple" />
          </g>
        </g>
      </g>
      <g
        data-smiley-smile
        className="smiley-smile"
        style={{ transformOrigin: `${SMILEY_PARTS.smileCentre.x}px ${SMILEY_PARTS.smileCentre.y}px` }}
      >
        <g transform={SMILEY_RED.transform}>
          <path d={SMILEY_PARTS.smile} className="fill-fokak-purple" />
        </g>
      </g>
    </svg>
  );
}

/** The eyes follow the pointer: writes --eye-x/--eye-y on the smiley, at most once a frame. Off without a hovering
 *  pointer and under reduced motion. */
function useEyesFollowPointer(svg: RefObject<SVGSVGElement | null>) {
  useEffect(() => {
    const node = svg.current;
    if (!node || typeof window.matchMedia !== 'function') return undefined;
    if (!window.matchMedia('(hover: hover) and (prefers-reduced-motion: no-preference)').matches) return undefined;
    let frame = 0;
    let last: PointerEvent | null = null;
    const apply = () => {
      frame = 0;
      if (!last) return;
      const box = node.getBoundingClientRect();
      if (box.width === 0) return;
      // AT REST outside the hero: a pointer off the hero (down in the menu, over the nav) is not something to look
      // at, so the eyes come home to the centre, looking straight out at the visitor.
      const hero = node.closest('[data-hero]')?.getBoundingClientRect();
      if (hero && (last.clientY < hero.top || last.clientY > hero.bottom || last.clientX < hero.left || last.clientX > hero.right)) {
        node.style.setProperty('--eye-x', '0px');
        node.style.setProperty('--eye-y', '0px');
        return;
      }
      const dx = last.clientX - (box.left + box.width / 2);
      const dy = last.clientY - (box.top + box.height / 2);
      const distance = Math.hypot(dx, dy);
      const reach = Math.min(1, distance / EYE_REACH);
      const ux = distance ? dx / distance : 0;
      const uy = distance ? dy / distance : 0;
      node.style.setProperty('--eye-x', `${(ux * reach * EYE_RANGE.x).toFixed(2)}px`);
      node.style.setProperty('--eye-y', `${(uy * reach * EYE_RANGE.y).toFixed(2)}px`);
    };
    const move = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      last = event;
      if (!frame) frame = window.requestAnimationFrame(apply);
    };
    // The pointer leaving the WINDOW also sends the eyes home.
    const away = (event: PointerEvent) => {
      if (event.relatedTarget) return;
      node.style.setProperty('--eye-x', '0px');
      node.style.setProperty('--eye-y', '0px');
    };
    window.addEventListener('pointermove', move, { passive: true });
    document.addEventListener('pointerout', away);
    return () => {
      document.removeEventListener('pointerout', away);
      window.removeEventListener('pointermove', move);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [svg]);
}

// THE RING (owner, 2026-11-28): from lg the hero IS the navigation — the categories sit in a ring around the smiley.
//   - STATIC POSITIONS. Nothing a visitor clicks is in motion: each entry's LINK (its whole hit area) never moves; only
//     the picture inside it bobs, a few px, each on its own phase (`.hero-ring-bob`, styles/index.css), so the ring
//     reads as alive, not floating. No arrival rotation (it was optional; a ring that spins under a reaching pointer
//     is the thing to avoid). Reduced motion: no bob — everything still.
//   - HOVER (a hovering pointer, or keyboard focus) scales that picture up, dims the others very slightly, and turns the
//     smiley's eyes to it with a wider smile (HeroSmiley). Reduced motion: none of it. A CLICK selects the category (`/?category=<slug>`, the same URL
//     as the selector) and lands on the grid (`#menu`, which CatalogPage scrolls to once the menu is ready).
//   - The NAME is always upright and legible: it sits on an opaque pill (ink on cream, 17:1; the selected one purple on
//     yellow, 8.1:1) whatever the hero paints behind it — purple or coral.
//   - Even spacing round the circle, starting at the top, clockwise in English and mirrored in Arabic.
//   - BELOW lg the ring is not drawn: the category row under the hero does the job (CategorySelector). At 1024 each
//     picture is ~81px; below lg the hero stacks, and a stacked ring would add a ring's height (~360px at 390) between
//     the headline and the products for ~64px pictures, where the row does the same in ~190px.

// THE TILE SHAPES — irregular blobs in the pattern's language (lopsided, a flattened side, a bulge), hand-drawn as
// cubic paths in a 0–1 box, never a circle. One per position, fixed. Each is used three times: the clip (photo and name),
// the hard ink shadow, and the 3px outline (non-scaling, so it is 3px at every size).
const RING_BLOBS = [
  'M0.5,0.03 C0.78,0.0 0.99,0.17 0.97,0.47 C0.95,0.76 0.84,0.99 0.52,0.98 C0.19,0.97 0.02,0.83 0.03,0.54 C0.04,0.25 0.21,0.05 0.5,0.03 Z',
  'M0.42,0.02 C0.72,0.0 0.98,0.1 0.98,0.4 C0.98,0.64 0.93,0.97 0.6,0.98 C0.28,0.99 0.02,0.9 0.02,0.6 C0.02,0.32 0.13,0.04 0.42,0.02 Z',
  'M0.58,0.03 C0.87,0.06 0.99,0.31 0.97,0.58 C0.95,0.87 0.74,0.99 0.45,0.97 C0.15,0.95 0.01,0.79 0.03,0.45 C0.05,0.17 0.27,0.0 0.58,0.03 Z',
  'M0.48,0.02 C0.8,0.03 0.98,0.22 0.98,0.5 C0.98,0.8 0.78,0.98 0.5,0.97 C0.24,0.96 0.03,0.88 0.02,0.58 C0.01,0.33 0.06,0.17 0.2,0.08 C0.28,0.04 0.37,0.02 0.48,0.02 Z',
];


/**
 * THE SMILEY SPEAKS (owner, 2026-11-29). Hovering a category pops a speech bubble from its mouth, on the side AWAY from
 * the hovered tile so it never covers what is being looked at; on a touch screen it speaks when a category is CHOSEN.
 * A returning visitor is greeted once, on load. The lines are a plain data file (lib/smileyLines.ts) — placeholder,
 * Omar's own Arabic — chosen at random but never the same line twice running.
 *
 * RETURNING: localStorage remembers that this browser has been here; sessionStorage that it was greeted this visit.
 * Both inside try/catch — a blocked store means a first-timer, never an error.
 */
type Speech = { key: number; kind: 'hover' | 'returning' | 'hint'; text: string; side: 'left' | 'right'; leaving?: boolean };
const SEEN_KEY = 'fokak.hasVisited';
const GREETED_KEY = 'fokak.greetedThisVisit';
const GREETING_MS = 3200;
const TOUCH_SAY_MS = 2200;
const BUBBLE_OUT_MS = 120;
// THE COIN HINT (owner, 2026-12-04: option B of the three shown — "the smiley line"). From lg the ring of coins IS the
// way into the menu, and nothing said so. On load the smiley says "Pick a flavour — I'll show you!" beside the ring, and
// keeps saying it until the visitor first hovers, focuses or picks a coin; from then on this browser never sees it again
// (`RING_USED_KEY`). Ring only: below lg the coins are not drawn, so there is nothing to point at (the phone bubble
// never shows it). A returning visitor's greeting goes first; the hint follows it.
const RING_USED_KEY = 'fokak.ringUsed';
const HINT_DELAY_MS = 900;
const RING_MEDIA = '(min-width: 1024px)';

function useSmileySpeech(categories: readonly MenuCategory[], hovered: number | null, language: 'en' | 'ar', hint: { ring: boolean; text: string }) {
  const [current, setCurrent] = useState<Speech | null>(null);
  const counter = useRef(0);
  const lastIndex = useRef<Record<string, number | null>>({});
  const outTimer = useRef<number | undefined>(undefined);
  const holdTimer = useRef<number | undefined>(undefined);
  const greetingEndsAt = useRef(0);
  const hinted = useRef(false);

  const markRingUsed = () => {
    try {
      window.localStorage.setItem(RING_USED_KEY, '1');
    } catch {
      // a blocked store: the hint simply comes back next visit
    }
  };
  const say = (kind: Speech['kind'], listKey: string, lines: readonly SmileyLine[], side: Speech['side']) => {
    if (lines.length === 0) return;
    const index = pickLine(lines, lastIndex.current[listKey] ?? null);
    lastIndex.current[listKey] = index;
    counter.current += 1;
    window.clearTimeout(outTimer.current);
    setCurrent({ key: counter.current, kind, text: lines[index]![language], side });
  };
  const hush = () => {
    setCurrent((speech) => (speech && !speech.leaving ? { ...speech, leaving: true } : speech));
    window.clearTimeout(outTimer.current);
    outTimer.current = window.setTimeout(() => setCurrent(null), BUBBLE_OUT_MS);
  };
  // The screen side AWAY from entry `index`: a tile on the right → the bubble on the left, and the other way round.
  const sideAwayFrom = (index: number): Speech['side'] => {
    const place = ringPlacement(categories.map((category) => category.slug))[index];
    const onScreenRight = ((place?.x ?? 50) - 50) * (language === 'ar' ? -1 : 1) > 0;
    return onScreenRight ? 'left' : 'right';
  };

  // Hover (a hovering pointer or keyboard focus): speak while it lasts.
  useEffect(() => {
    if (hovered === null) {
      if (current?.kind === 'hover') hush();
      return;
    }
    const slug = categories[hovered]?.slug;
    if (!slug) return;
    markRingUsed();
    window.clearTimeout(holdTimer.current);
    say('hover', slug, SMILEY_LINES.hover[slug] ?? [], sideAwayFrom(hovered));
    // Speaks once per hover change, not per render.
  }, [hovered]);

  // The returning visitor: once per visit, on load.
  useEffect(() => {
    let returning = false;
    try {
      returning = window.localStorage.getItem(SEEN_KEY) === '1' && window.sessionStorage.getItem(GREETED_KEY) !== '1';
      window.localStorage.setItem(SEEN_KEY, '1');
      if (returning) window.sessionStorage.setItem(GREETED_KEY, '1');
    } catch {
      returning = false; // a blocked store: treated as a first-timer
    }
    if (!returning) return undefined;
    greetingEndsAt.current = Date.now() + 900 + GREETING_MS + BUBBLE_OUT_MS;
    const show = window.setTimeout(() => say('returning', 'returning', SMILEY_LINES.returning, language === 'ar' ? 'left' : 'right'), 900);
    holdTimer.current = window.setTimeout(hush, 900 + GREETING_MS);
    return () => {
      window.clearTimeout(show);
      window.clearTimeout(holdTimer.current);
    };
    // Once, on load.
  }, []);

  // The coin hint: once the ring is drawn — the hero mounts BEFORE the menu loads, so `hint.ring` turns true later, not on
  // mount. Once per page view (`hinted`, set when it is SHOWN, so a StrictMode re-run does not swallow it), after any
  // greeting, only into silence (a hover that already started speaks instead).
  useEffect(() => {
    if (!hint.ring || hinted.current) return undefined;
    let ringUsed = false;
    try {
      ringUsed = window.localStorage.getItem(RING_USED_KEY) === '1';
    } catch {
      ringUsed = false;
    }
    if (ringUsed || window.matchMedia?.(RING_MEDIA).matches !== true) return undefined;
    const side: Speech['side'] = language === 'ar' ? 'left' : 'right';
    const wait = Math.max(0, greetingEndsAt.current - Date.now()) + HINT_DELAY_MS;
    const later = window.setTimeout(() => {
      hinted.current = true;
      counter.current += 1;
      const key = counter.current;
      setCurrent((speech) => (speech && !speech.leaving ? speech : { key, kind: 'hint', text: hint.text, side }));
    }, wait);
    return () => window.clearTimeout(later);
  }, [hint.ring]);

  useEffect(() => () => {
    window.clearTimeout(outTimer.current);
    window.clearTimeout(holdTimer.current);
  }, []);

  // Touch: speak when a category is CHOSEN, for a moment.
  const touchPick = (index: number) => {
    const slug = categories[index]?.slug;
    if (!slug) return;
    markRingUsed();
    say('hover', slug, SMILEY_LINES.hover[slug] ?? [], sideAwayFrom(index));
    window.clearTimeout(holdTimer.current);
    holdTimer.current = window.setTimeout(hush, TOUCH_SAY_MS);
  };

  // A TAP ON THE PHONE'S SMILEY (owner, 2026-11-30: "it has a hover personality on desktop and is inert on a phone"): it
  // says one of its lines — any category's, never the same twice running — for a moment.
  const tap = () => {
    const all = Object.values(SMILEY_LINES.hover).flat();
    say('hover', 'tap', all, language === 'ar' ? 'left' : 'right');
    window.clearTimeout(holdTimer.current);
    holdTimer.current = window.setTimeout(hush, TOUCH_SAY_MS);
  };

  return { current, touchPick, tap };
}

/**
 * WHERE THE BUBBLE GOES IN THE RING: NEVER OVER A COIN (owner, 2026-12-04). It used to sit at a fixed spot beside the
 * mouth (59% across, 57% down) — since the coins moved for the teal hero that spot is ON the bites/cookie-fries coins at
 * every width, so every hover line covered a coin. Now the spot is MEASURED: the candidates, in order — ON THE CHIN,
 * just under the smile (tail up to it; at 1024 there is no coin-free space around the face at all — 33px under it, 80px
 * between the top coins, 18px beside it — while the chin, below the smile's lowest point, always has room; it never
 * covers the eyes or the smile), over the head, beside the mouth on the side away from the hovered coin, the other side —
 * each tried at its natural width and then NARROWER (more lines: the space over the head, between the two top coins, is
 * tall but narrow), and the first box that touches no coin wins. A coin counts with its shadow and bob (`COIN_MARGIN`),
 * the hovered one also at its hover size (`HOVER_GROW`). If none is clear, the least overlap wins. Pure, so it is
 * tested with numbers.
 */
export type Box = { left: number; top: number; right: number; bottom: number };
export type BubbleSpotKind = 'below' | 'above' | 'left' | 'right';
export type BubbleSpot = { kind: BubbleSpotKind; left: number; top: number; maxWidth: number | null };
export type BubbleSize = { maxWidth: number | null; width: number; height: number };
/** The narrower widths tried after the natural one (px). */
export const BUBBLE_NARROWER = [150, 124, 104] as const;
export const COIN_MARGIN = 8; // the hard shadow (6px) and the bob
export const HOVER_GROW = 1.06; // `.hero-ring-pic` grows to 1.05 on hover
const TAIL_GAP = 16; // the tail's length plus air
// The bubble's top sits this far under the smile's lowest point, so the tail (13px) just touches the smile.
const UNDER_SMILE = 10;
/** The ring's face is `w-[32%]` of the ring box, centred (the className below); its drawn box is square. */
export const FACE_SHARE = 0.32;

export function chooseBubbleSpot(input: {
  ring: { width: number; height: number };
  face: Box;
  coins: readonly Box[];
  hovered: number | null;
  /** The bubble's size at its natural width first, then at each narrower width. */
  sizes: readonly BubbleSize[];
  away: 'left' | 'right';
  /** The face LEANS toward the hovered coin and tilts (HeroSmiley: `--lean-x/y`, `--look-tilt`) — in px and degrees. */
  lean?: { x: number; y: number; tilt: number };
}): BubbleSpot {
  const { ring, face } = input;
  const lean = input.lean ?? { x: 0, y: 0, tilt: 0 };
  const fw = face.right - face.left;
  const fh = face.bottom - face.top;
  // The eyes and the smile (their bounds in the art, logoArt: x 181–692, y 248–540), moved by the lean, and grown by how
  // far the tilt can swing their far corners (they reach ~0.38 of the face from its centre).
  const art = (x: number, y: number) => ({ x: face.left + ((x - (SMILEY_FACE.cx - 340)) / 680) * fw, y: face.top + ((y - (SMILEY_FACE.cy - 340)) / 680) * fh });
  const swing = Math.abs(Math.sin((lean.tilt * Math.PI) / 180)) * fw * 0.38;
  const features = {
    left: art(181, 248).x + lean.x - swing,
    top: art(181, 248).y + lean.y - swing,
    right: art(692, 540).x + lean.x + swing,
    bottom: art(692, 540).y + lean.y + swing,
  };
  const cx = (face.left + face.right) / 2 + lean.x;
  const mouthY = face.top + fh * 0.6 + lean.y;
  const at = (kind: BubbleSpotKind, size: BubbleSize): BubbleSpot => {
    const inset = fw * 0.22; // the round face's edge, level with the mouth
    if (kind === 'below') return { kind, maxWidth: size.maxWidth, left: cx - size.width / 2, top: features.bottom + UNDER_SMILE };
    if (kind === 'above') return { kind, maxWidth: size.maxWidth, left: cx - size.width / 2, top: face.top - TAIL_GAP + 6 - size.height };
    return {
      kind,
      maxWidth: size.maxWidth,
      left: kind === 'right' ? face.right - inset + TAIL_GAP : face.left + inset - TAIL_GAP - size.width,
      top: mouthY - size.height / 2,
    };
  };
  const kinds: BubbleSpotKind[] = ['below', 'above', input.away, input.away === 'left' ? 'right' : 'left'];
  const candidates = kinds.flatMap((kind) => input.sizes.map((size) => ({ spot: at(kind, size), size })));
  const coins = input.coins.map((coin, index) => {
    const grow = index === input.hovered ? (HOVER_GROW - 1) / 2 : 0;
    const w = coin.right - coin.left;
    const h = coin.bottom - coin.top;
    return { left: coin.left - w * grow - COIN_MARGIN, right: coin.right + w * grow + COIN_MARGIN, top: coin.top - h * grow - COIN_MARGIN, bottom: coin.bottom + h * grow + COIN_MARGIN };
  });
  coins.push(features); // the eyes and the smile are never covered either
  const overlap = (spot: BubbleSpot, bubble: BubbleSize) => {
    const box = { left: spot.left, top: spot.top, right: spot.left + bubble.width, bottom: spot.top + bubble.height };
    let area = 0;
    for (const coin of coins) {
      const w = Math.min(box.right, coin.right) - Math.max(box.left, coin.left);
      const h = Math.min(box.bottom, coin.bottom) - Math.max(box.top, coin.top);
      if (w > 0 && h > 0) area += w * h;
    }
    // Outside the ring box counts too (it would run into the headline or off the hero).
    const outside = Math.max(0, -box.left) + Math.max(0, box.right - ring.width) + Math.max(0, -box.top) + Math.max(0, box.bottom - ring.height);
    return area + outside * bubble.height;
  };
  let best = candidates[0]!.spot;
  let bestOverlap = Infinity;
  for (const { spot, size } of candidates) {
    const o = overlap(spot, size);
    if (o === 0) return spot;
    if (o < bestOverlap) {
      best = spot;
      bestOverlap = o;
    }
  }
  return best;
}

const relativeBox = (element: Element, origin: DOMRect): Box => {
  const r = element.getBoundingClientRect();
  return { left: r.left - origin.left, top: r.top - origin.top, right: r.right - origin.left, bottom: r.bottom - origin.top };
};

/**
 * The bubble: a cream sticker (ink outline, hard shadow, ink words 17:1), slightly irregular, with a tail at the mouth.
 * Three to five words, a fixed max width. It SCALES UP FROM ITS TAIL (~180ms, a small overshoot) and out in 120ms, and
 * never moves once visible (each line is a new bubble, keyed). Reduced motion: it simply appears and disappears.
 * In the RING its spot is measured so it never covers a coin (`chooseBubbleSpot`); on the phone there are no coins.
 */
function SpeechBubble({ speech, placement, hovered = null }: { speech: Speech | null; placement: 'ring' | 'phone'; hovered?: number | null }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [spot, setSpot] = useState<{ key: number; spot: BubbleSpot } | null>(null);
  const key = speech?.key;
  const away = speech?.side ?? 'right';
  useLayoutEffect(() => {
    if (placement !== 'ring' || key === undefined) return undefined;
    const place = () => {
      const bubble = ref.current;
      const ring = bubble?.parentElement;
      if (!bubble || !ring) return;
      const origin = ring.getBoundingClientRect();
      // The face's RESTING box (its measured box is tilted and leaning, mid-transition), and its lean read from the
      // custom properties HeroSmiley sets this render.
      const size = origin.width * FACE_SHARE;
      const faceBox = { left: (origin.width - size) / 2, right: (origin.width + size) / 2, top: (origin.height - size) / 2, bottom: (origin.height + size) / 2 };
      const face = ring.querySelector<SVGElement>('[data-hero-smiley]');
      const read = (name: string) => Number.parseFloat(face?.style.getPropertyValue(name) ?? '') || 0;
      const lean = face?.hasAttribute('data-smiley-interested')
        ? { x: (read('--lean-x') / 100) * size, y: (read('--lean-y') / 100) * size, tilt: read('--look-tilt') }
        : { x: 0, y: 0, tilt: 0 };
      const coins = [...ring.querySelectorAll('[data-ring-category]')].map((coin) => relativeBox(coin, origin));
      // The bubble's size at each width tried: offsetWidth/Height are the layout size, unaffected by the entry
      // animation's scale. Measured synchronously, before paint; the inline max-width is restored afterwards.
      const before = bubble.style.maxWidth;
      const sizes: BubbleSize[] = [null, ...BUBBLE_NARROWER].map((maxWidth) => {
        bubble.style.maxWidth = maxWidth === null ? '' : `${maxWidth}px`;
        return { maxWidth, width: bubble.offsetWidth, height: bubble.offsetHeight };
      });
      bubble.style.maxWidth = before;
      setSpot({ key, spot: chooseBubbleSpot({ ring: { width: origin.width, height: origin.height }, face: faceBox, coins, hovered, sizes, away, lean }) });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
    // Placed once per line (and on resize); the hovered coin is read when the line appears.
  }, [key, placement]);

  if (!speech) return null;
  if (speech.kind === 'hint' && placement !== 'ring') return null; // no coins below lg, nothing to point at
  const placed = placement === 'ring' && spot?.key === speech.key ? spot.spot : null;
  const kind: BubbleSpotKind = placed?.kind ?? speech.side;
  const left = kind === 'left';
  // The phone: beside the mouth (the face is 48% of the smiley column, centred). The ring, until measured: hidden.
  const style: CSSProperties = placed
    ? { left: placed.left, top: placed.top, ...(placed.maxWidth === null ? {} : { maxWidth: placed.maxWidth }) }
    : placement === 'ring'
      ? { left: 0, top: 0, visibility: 'hidden' }
      : { top: '62%', transform: 'translateY(-50%)', ...(left ? { right: '63%' } : { left: '63%' }) };
  const radius = { below: '18px 18px 20px 14px', above: '14px 20px 18px 18px', left: '20px 14px 6px 18px', right: '14px 20px 18px 6px' }[kind];
  const origin = { below: 'origin-top', above: 'origin-bottom', left: 'origin-right', right: 'origin-left' }[kind];
  // The tail, pointing back at the mouth: drawn per direction (the hero never rotates anything — landingMenu.test).
  const tail = {
    below: { at: 'left-1/2 -top-[13px] h-3.5 w-4 -translate-x-1/2', box: '0 0 16 14', d: 'M1 14 L8 1 L15 14' },
    above: { at: 'left-1/2 -bottom-[13px] h-3.5 w-4 -translate-x-1/2', box: '0 0 16 14', d: 'M1 0 L8 13 L15 0' },
    left: { at: 'top-1/2 -right-[13px] h-4 w-3.5 -translate-y-1/2', box: '0 0 14 16', d: 'M0 1 L13 8 L0 15' },
    right: { at: 'top-1/2 -left-[13px] h-4 w-3.5 -translate-y-1/2', box: '0 0 14 16', d: 'M14 1 L1 8 L14 15' },
  }[kind];
  return (
    <span
      ref={ref}
      key={speech.key}
      role="status"
      aria-live="polite"
      data-smiley-bubble={speech.kind}
      data-side={speech.side}
      data-spot={placed?.kind}
      data-leaving={speech.leaving || undefined}
      className={`smiley-bubble pointer-events-none absolute z-20 block w-max max-w-[11rem] border-[2.5px] border-fokak-purple bg-fokak-cream px-3.5 py-2 text-center text-sm font-extrabold leading-snug text-fokak-purple shadow-[3px_3px_0_#241F3A] ${
        placement === 'ring' ? 'xl:max-w-[12.5rem] xl:text-base' : ''
      } ${origin}`}
      style={{ ...style, borderRadius: radius }}
    >
      {speech.text}
      <svg aria-hidden="true" viewBox={tail.box} className={`absolute ${tail.at}`}>
        <path d={`${tail.d} Z`} className="fill-fokak-cream" />
        <path d={tail.d} fill="none" className="stroke-fokak-purple" strokeWidth="2.5" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

/**
 * THE EMPTY PURPLE, NOT EMPTY (owner, 2026-11-30): scattered brand marks — four-pointed stars, smiley marks, a cross — in
 * the purple field below the "See the menu" button (and, on a phone, beside the button). LOW CONTRAST on purple
 * (yellow, cream and coral at 16–26%), so they are texture, never something to read or press. Fixed places and tilts,
 * never random; decorative (aria-hidden), and nothing readable ever sits on them (the words column ends above them).
 */
const MARK_SPARK = 'M50 2 C55 34 66 45 98 50 C66 55 55 66 50 98 C45 66 34 55 2 50 C34 45 45 34 50 2Z';
type Mark = { kind: 'spark' | 'smile' | 'cross'; x: number; y: number; size: number; rotate: number; colour: string; opacity: number };
const DESKTOP_MARKS: Mark[] = [
  { kind: 'spark', x: 8, y: 30, size: 3.6, rotate: -12, colour: '#FFD400', opacity: 0.26 },
  { kind: 'smile', x: 34, y: 18, size: 3.2, rotate: 8, colour: '#FDEBDB', opacity: 0.2 },
  { kind: 'cross', x: 55, y: 62, size: 2.2, rotate: 14, colour: '#FF851A', opacity: 0.3 },
  { kind: 'spark', x: 78, y: 26, size: 2, rotate: 18, colour: '#FDEBDB', opacity: 0.18 },
  { kind: 'smile', x: 20, y: 78, size: 2.4, rotate: -10, colour: '#FFD400', opacity: 0.22 },
  { kind: 'spark', x: 66, y: 88, size: 2.8, rotate: 6, colour: '#FFD400', opacity: 0.2 },
];
const PHONE_MARKS: Mark[] = [
  { kind: 'spark', x: 30, y: 30, size: 2.4, rotate: -10, colour: '#FFD400', opacity: 0.26 },
  { kind: 'smile', x: 75, y: 62, size: 2.2, rotate: 10, colour: '#FDEBDB', opacity: 0.2 },
  { kind: 'cross', x: 12, y: 80, size: 1.5, rotate: 12, colour: '#FF851A', opacity: 0.3 },
];
function MarkShape({ mark }: { mark: Mark }) {
  const style: CSSProperties = { left: `${mark.x}%`, top: `${mark.y}%`, width: `${mark.size}rem`, height: `${mark.size}rem`, rotate: `${mark.rotate}deg`, opacity: mark.opacity };
  return (
    <svg viewBox="0 0 100 100" className="absolute -translate-x-1/2 -translate-y-1/2" style={style} data-hero-mark={mark.kind}>
      {mark.kind === 'spark' && <path d={MARK_SPARK} fill={mark.colour} />}
      {mark.kind === 'smile' && (
        <g fill="none" stroke={mark.colour} strokeWidth="10" strokeLinecap="round">
          <path d="M34 26 L32 46 M66 26 L64 46" />
          <path d="M14 58 C30 86 70 86 86 58" />
        </g>
      )}
      {mark.kind === 'cross' && <path d="M20 20 L80 80 M80 20 L20 80" stroke={mark.colour} strokeWidth="16" strokeLinecap="round" />}
    </svg>
  );
}
function HeroMarks({ marks, className }: { marks: Mark[]; className: string }) {
  return (
    <div aria-hidden="true" data-hero-marks className={`pointer-events-none absolute ${className}`}>
      {marks.map((mark, i) => (
        <MarkShape key={i} mark={mark} />
      ))}
    </div>
  );
}

/**
 * WHERE EACH CATEGORY SITS (owner, 2026-11-30: "the hero is too tidy" — organised randomness). Each category has its own
 * PLACE, SIZE and TILT in the ring box (percent of the box, logical: mirrored in Arabic with the page):
 *   - SIZE BY ROLE: cookies and brownies (the heroes) are large, bites and cookie fries medium, sauces and drinks small —
 *     obviously different, not 5%.
 *   - NOTHING UPRIGHT: each tilts by its own small angle.
 *   - CLUSTERED AND ISOLATED, not evenly spaced.
 *   - EACH TILE ON THE OTHER COLOUR: the hero is purple on the start half and coral on the end half (WAVE_WIDE), so the
 *     coral tiles (brownies, cookie fries) sit on the purple half and the purple ones (bites, sauces) on the coral half;
 *     teal cookies and yellow drinks are free. The halves mirror with the tiles, so this holds in Arabic too. A category
 *     keeps its colour (lib/cardTone.ts); where it would collide, its PLACE moved.
 *   - The main four stay above the two add-ons.
 * Any other set of categories falls back to an even circle (ringPlacement).
 */
export type RingPlace = { x: number; y: number; size: number; rotate: number };
// 2026-11-30 (round 7): the second half is TEAL now, so the teal Cookies coin moved to the purple (start) half and the
// orange Brownies coin took its place on the teal half — positions move, colours never. Purple coins (bites, sauces)
// stay on the teal half; yellow drinks and orange cookie fries read on either.
export const RING_LAYOUT: Record<string, RingPlace> = {
  cookies: { x: 21, y: 19, size: 32, rotate: 5 },
  'cookie-fries': { x: 15, y: 61, size: 25, rotate: 7 },
  drinks: { x: 33, y: 91, size: 18, rotate: 6 },
  brownies: { x: 82, y: 21, size: 31, rotate: -6 },
  bites: { x: 87, y: 63, size: 25, rotate: -4 },
  sauces: { x: 66, y: 93, size: 19, rotate: -8 },
};
export const RING_ADDONS = ['sauces', 'drinks'] as const;

/** Each category's place, in the order given. Falls back to an even circle when the set is not the one designed for. */
export function ringPlacement(slugs: readonly string[]): RingPlace[] {
  if (slugs.length > 0 && slugs.every((slug) => RING_LAYOUT[slug])) return slugs.map((slug) => RING_LAYOUT[slug]!);
  return slugs.map((_, index) => {
    const t = (index * 2 * Math.PI) / slugs.length;
    return { x: 50 + 41 * Math.sin(t), y: 50 - 41 * Math.cos(t), size: 24, rotate: 0 };
  });
}

/** The screen direction (radians, y down) from the ring's centre to a place — mirrored in Arabic. */
function placeAngle(place: RingPlace, mirror: 1 | -1) {
  return Math.atan2(place.y - 50, (place.x - 50) * mirror);
}

function HeroRing({
  categories,
  selected,
  hovered,
  onHover,
  onTouchPick,
}: {
  categories: readonly MenuCategory[];
  selected: string | null;
  /** The entry under the pointer (or keyboard focus): it grows, the others dim very slightly, the smiley looks at it. */
  hovered: number | null;
  onHover: (index: number | null) => void;
  /** A FINGER chose this entry (no hover on touch): the smiley speaks on selection instead. */
  onTouchPick?: (index: number) => void;
}) {
  const { t, language } = useLanguage();
  const mirror = language === 'ar' ? -1 : 1;
  const navigate = useNavigate();
  const places = ringPlacement(categories.map((category) => category.slug));
  return (
    <nav aria-label={t('catalog.selector.label')} data-hero-ring data-ring-hovering={hovered !== null || undefined} className="hero-ring absolute inset-0">
      {/* The blob clips, once per page (objectBoundingBox: each tile scales its own). */}
      <svg aria-hidden="true" width="0" height="0" className="absolute">
        <defs>
          {RING_BLOBS.map((d, k) => (
            <clipPath key={k} id={`ring-blob-${k}`} clipPathUnits="objectBoundingBox">
              <path d={d} />
            </clipPath>
          ))}
        </defs>
      </svg>
      <ul>
        {categories.map((category, index) => {
          const place = places[index]!;
          const x = mirror === 1 ? place.x : 100 - place.x;
          const y = place.y;
          const name = categoryName(category, t('catalog.more'), language);
          const active = category.slug === selected;
          // ITS CATEGORY'S COLOUR (owner, 2026-11-29: the black outline already makes every tile its own object, so the
          // colour is free again) — lib/cardTone.ts, where neighbours never match; its name in that colour's pairing.
          const tone = categoryLabelTone(category.slug);
          const colours = CARD_TONE_CLASS[tone];
          const shape = index % RING_BLOBS.length;
          const blob = RING_BLOBS[shape]!;
          return (
            <li
              key={category.slug}
              data-ring-item
              data-ring-hovered={hovered === index || undefined}
              className="absolute -translate-x-1/2 -translate-y-1/2"
              // Its own size and tilt; the tilt mirrors with the page.
              style={{ left: `${x}%`, top: `${y}%`, width: `${place.size}%`, rotate: `${place.rotate * mirror}deg` }}
            >
              <Link
                to={`${categoryHref(category.slug)}#menu`}
                preventScrollReset
                data-ring-category={category.slug}
                aria-current={active ? 'true' : undefined}
                // A pointer that HOVERS (not a finger: a tap would leave the state stuck) or keyboard focus.
                onPointerEnter={(event) => {
                  if (event.pointerType !== 'touch') onHover(index);
                }}
                onPointerLeave={() => onHover(null)}
                onPointerDown={(event) => {
                  if (event.pointerType === 'touch') onTouchPick?.(index);
                }}
                onFocus={() => onHover(index)}
                onBlur={() => onHover(null)}
                // THE ZOOM (categoryFlight.ts): the photo flies to the centre and settles onto the grid.
                onClick={(event) => {
                  if (!isPlainClick(event)) return;
                  event.preventDefault();
                  goToCategory(navigate, category.slug, event.currentTarget.querySelector<HTMLElement>('[data-ring-photo]'));
                }}
                className="group block rounded-[2rem] outline-offset-4"
              >
                {/* ONE OBJECT (owner, 2026-11-29): the photo and the name live INSIDE one tile — an irregular blob in the
                    pattern's shape language (BLOB_RADII), with the black outline and hard shadow of the mascots and the
                    Build a Box rows. The outline is what makes it read on any background. It bobs and grows as one unit;
                    nothing inside moves on its own. The link's own box never moves (the bob is inside it). */}
                <span className="hero-ring-bob block w-full" style={{ animationDelay: `${-index * 0.7}s` }}>
                  {/* The tile is AS TALL AS ITS CONTENT (2026-11-29: a fixed height left dead space under short names):
                      the photo, then the name with just enough room below it for the blob's curve. The clip, the
                      shadow and the outline are all the same blob scaled to that box. */}
                  <span data-ring-tile={tone} className="hero-ring-pic relative block w-full">
                    {/* The hard shadow: the same blob, ink, offset down and toward the end. */}
                    <svg aria-hidden="true" viewBox="0 0 1 1" preserveAspectRatio="none" className="absolute inset-0 h-full w-full translate-x-[6px] translate-y-[6px] overflow-visible rtl:-translate-x-[6px]">
                      <path d={blob} className="fill-fokak-purple" />
                    </svg>
                    {/* The tile itself, CLIPPED to the blob: the photo, then the name, inside one shape. */}
                    <span className={`relative flex flex-col ${colours.bg}`} style={{ clipPath: `url(#ring-blob-${shape})` }}>
                      <span data-ring-photo className="relative block aspect-[1/0.8] w-full overflow-hidden border-b-[3px] border-fokak-purple bg-fokak-cream">
                        <CategoryPicture category={category} name={name} />
                      </span>
                      <span
                        data-ring-label={tone}
                        className={`block px-[15%] pb-[12%] pt-1.5 text-center font-display text-[13px] font-extrabold leading-tight rtl:leading-normal xl:text-[15px] ${colours.title}`}
                      >
                        {/* The teal rule (2026-11-30): on a teal or coral tile the name sits on a small cream plate, the
                            tile's colour still all round it. */}
                        <span className={`line-clamp-2 ${colours.plate ? 'rounded-[8px] bg-fokak-cream px-1.5 text-fokak-purple' : ''}`}>{name}</span>
                      </span>
                    </span>
                    {/* The outline — 3px at every size; a cream halo under it marks the SELECTED category. */}
                    <svg aria-hidden="true" viewBox="0 0 1 1" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
                      {active && <path d={blob} fill="none" className="stroke-fokak-cream" strokeWidth={11} vectorEffect="non-scaling-stroke" />}
                      <path d={blob} fill="none" className="stroke-fokak-purple" strokeWidth={3} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
                    </svg>
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export default function LandingHero({ categories = [], selected = null }: { categories?: readonly MenuCategory[]; selected?: string | null }) {
  const { t, language } = useLanguage();
  const ring = categories.length >= 2;
  const [hovered, setHovered] = useState<number | null>(null);
  // A "yum" each time the visitor CHOOSES a category — not on arrival (null → the default is the menu loading).
  const [yum, setYum] = useState(0);
  const [poke, setPoke] = useState(0);
  const previous = useRef(selected);
  useEffect(() => {
    if (previous.current !== null && selected !== null && previous.current !== selected) setYum((n) => n + 1);
    previous.current = selected;
  }, [selected]);
  const smiley = useRef<SVGSVGElement | null>(null);
  useEyesFollowPointer(smiley);
  const speech = useSmileySpeech(categories, hovered, language, { ring, text: t('catalog.ringHint') });
  const lookAt = hovered === null || !ring ? null : placeAngle(ringPlacement(categories.map((category) => category.slug))[hovered]!, language === 'ar' ? -1 : 1);

  const headline = (
    <h1 className="m-0 font-brand text-[clamp(3.2rem,13vw,4.4rem)] font-extrabold leading-[0.92] text-fokak-yellow md:text-[4.8rem] lg:text-[clamp(3.6rem,6.2vw,6.4rem)]">
      {/* THE POP (2026-11-30): each line scales up with a small overshoot and a tilt that settles — the speech
          bubble's entrance, line by line (styles/index.css "THE POP-IN"). */}
      <span className="hero-pop block w-fit" style={{ animationDelay: '60ms' }}>
        {t('catalog.hero.line1')}
      </span>
      <span className="hero-pop block w-fit" style={{ animationDelay: '170ms' }}>
        {t('catalog.hero.line2')}
      </span>
    </h1>
  );

  const brandLine = (className: string) => (
    <p data-brand-line className={`hero-rise m-0 text-[0.95rem] font-medium uppercase leading-snug text-fokak-cream md:text-[1.05rem] lg:text-[clamp(1rem,1.2vw,1.2rem)] ${className}`}>
      {t('catalog.subtitle')}
    </p>
  );

  // Scrolls to the menu rather than navigating: the menu is this same page, directly below.
  const cta = (
    <a
      href="#menu"
      className="hover-pop group relative isolate inline-flex items-center gap-2 rounded-full bg-fokak-yellow px-7 py-3.5 font-display text-base font-extrabold text-fokak-purple lg:px-8 lg:py-4 lg:text-lg"
    >
      <HoverFill surface="yellow-purple" rounded="rounded-full" />
      <span className="relative z-10">{t('catalog.hero.cta')}</span>
      <span aria-hidden="true" className="relative z-10">
        ↗
      </span>
    </a>
  );

  return (
    // data-hero: read by scripts/browser-audit.mjs, which measures every line here against what is really painted
    // behind it. Do not put this attribute on anything else.
    <section data-hero className="relative overflow-hidden bg-fokak-purple">
      {/* ── PHONE: stacked ─────────────────────────────────────────────────────────────────── */}
      {/* STACKED BELOW lg (1024), not md: at 768 the mock's layout left no room for the brand line in three lines
          beside the product (measured: four to six lines, its box over the product's). */}
      <div className="lg:hidden">
        <div className="relative flex flex-col items-start gap-4 px-5 pb-2 pt-8 md:px-10 md:pt-10">
          {/* Beside the button only — the free space at the end of its row; the headline and brand line above run nearly
              full width on a phone, so nothing goes behind them. */}
          <HeroMarks marks={PHONE_MARKS} className="bottom-2 end-3 h-16 w-[38%]" />
          {headline}
          {brandLine('max-w-[26rem]')}
          {cta}
        </div>
        <div className="relative h-[22rem] md:h-[29rem]">
          <Wave d={WAVE_PHONE} className="" />
          {/* TAP IT (2026-11-30): a tap is the phone's hover — one "yum" bounce and a line in its bubble. Decorative
              (aria-hidden, no focus): it carries nothing a screen reader or keyboard needs. */}
          <span
            aria-hidden="true"
            data-smiley-tap
            onClick={() => {
              speech.tap();
              setPoke((n) => n + 1);
            }}
            className="absolute start-1/2 top-[10%] block w-[48%] max-w-[13rem] -translate-x-1/2 cursor-pointer select-none [-webkit-tap-highlight-color:transparent] active:scale-95 rtl:translate-x-1/2 md:max-w-[15rem]"
          >
            <HeroSmiley yum={poke} className="block w-full" />
          </span>
          <SpeechBubble speech={speech.current} placement="phone" />
        </div>
      </div>

      {/* ── FROM lg: words at the start, the RING of categories round the smiley (2026-11-28) ─────────────── */}
      {/* The brand line moved up under the headline: the ring now fills the centre and the end side, where the brand
          line used to sit (the bottom end corner). The ring box is min(44vw, 40rem) square, centred at 62% of the width;
          the hero is tall enough for it plus the bottom names. */}
      <div className="relative hidden min-h-[clamp(41rem,calc(52vw+5rem),55rem)] lg:block">
        <Wave d={WAVE_WIDE} className="" />
        {/* Below the words column, above the divider: the marks fill the empty purple (start side; mirrored in Arabic). */}
        <HeroMarks marks={DESKTOP_MARKS} className="bottom-[9%] start-[3%] h-[13%] w-[38%] rtl:-scale-x-100" />
        {/* gap-8 between the words: Baloo's descent hangs ~22px below the tight 0.94 line, and with less the second
            line's glyphs reached into the button (measured, Arabic at 1440/1920; the audit read 1.0:1). */}
        <div className="absolute start-[4%] top-[calc(50%-2.5rem)] flex max-w-[36%] -translate-y-1/2 flex-col items-start gap-8">
          {headline}
          {brandLine('max-w-[30rem]')}
          {cta}
        </div>
        <div
          data-hero-ring-box
          className="absolute start-[66%] top-[calc(50%-2.5rem)] aspect-square w-[min(42vw,40rem)] -translate-x-1/2 -translate-y-1/2 rtl:translate-x-1/2"
        >
          <HeroSmiley svgRef={smiley} lookAt={lookAt} lively yum={yum} className="absolute left-1/2 top-1/2 w-[32%] -translate-x-1/2 -translate-y-1/2" />
          {ring && (
            <HeroRing categories={categories} selected={selected} hovered={hovered} onHover={setHovered} onTouchPick={speech.touchPick} />
          )}
          <SpeechBubble speech={speech.current} placement="ring" hovered={hovered} />
        </div>
      </div>
      {/* THE DIVIDER into the menu (owner, 2026-11-28: shaped dividers wherever a section genuinely changes colour): the
          cream below rises into the hero. Both layouts are 5rem taller and centre their content 2.5rem higher, so the
          lobes (≤ 58px) never reach the ring's names, the smiley or the words. */}
      <SectionWave className={`pointer-events-none absolute inset-x-0 bottom-0 w-full text-fokak-cream ${WAVE_HEIGHT}`} />
    </section>
  );
}
