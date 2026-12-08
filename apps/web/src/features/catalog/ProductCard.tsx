import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import Smiley from '../../components/ui/Smiley';
import { PALETTE } from '../../lib/palette';
import { buttonVars, CARD_TONE_CLASS, type CardTone } from '../../lib/cardTone';

// THE DESIGNER'S PRODUCT CARD (2026-11-26, the landing mock). Presentational and built once: it knows nothing about the
// catalogue or the cart — the picture, the button and the optional second button arrive as slots (CatalogCard.tsx fills
// them from a product).
//
//   - Outer: the card's colour (lib/cardTone.ts), 24px corners, a BLACK OUTLINE and a hard offset shadow (2026-11-29: the
//     sticker edge — it keeps the card distinct over the full-strength background shapes). Image panel: cream, square.
//   - Name: the body face, ExtraBold, upper-case (2026-11-29: ONE VOICE — Baloo 2 only for the hero headline and page
//     H1s; it was Baloo 2 Bold), in the card colour's title colour (lib/cardTone.ts).
//     Subtitle: cream, upper-case, body-face Medium. Optional third line: cream, body-face Bold, smaller.
//   - Bottom: the size on its own line (2026-11-29), then ONE cream pill — price (purple, ExtraBold) and the action (purple, cream label,
//     Bold, small). The pill DEGRADES: a missing size or price leaves the row whole, never collapsed.
//   - Optional second action under the pill (the box link, cookies and brownies only — CatalogCard decides): link weight,
//     with a small box icon, so it never competes with the pill (2026-11-28).
//   - Optional badge: a yellow circle with a purple smiley over the top end corner. A prop, never hard-coded.
//
// Contrast: the card's colour and its words come from lib/cardTone.ts (every pairing measured there); the pill row is
// cream with purple words (10.03:1) on every colour.

/** THE CARD'S ACTIONS ARE STICKERS (owner, 2026-11-29: soft outline-less pills "read as weak" — shape, size and weight
 *  all reworked): `.sticker` (styles/index.css) — black outline, hard offset shadow, squarer, ExtraBold — the Build a
 *  Box rows' treatment. Each carries a small icon in the text's own weight.
 *
 *  ADD TO CART (primary): purple with cream words (10.03:1); hover CORAL with ink words (6.66:1) and the sticker lift. */
export const PILL_ACTION_CLASS =
  'sticker ms-auto inline-flex min-h-[2.75rem] shrink-0 items-center gap-1 whitespace-nowrap cta-cart px-2.5 text-[11px] sm:gap-1.5 sm:px-3.5 sm:text-sm font-extrabold uppercase disabled:cursor-not-allowed disabled:opacity-60';

/** BUILD YOUR BOX (secondary, always visible): the same sticker, cream with purple words (10.03:1), smaller in the
 *  layout (its own content width, under the row); hover YELLOW (purple on yellow 8.13:1) and the lift. */
export const SECOND_ACTION_CLASS =
  'sticker mt-2 inline-flex min-h-[2.75rem] items-center gap-1.5 cta-box px-3 text-xs sm:mt-3 sm:px-3.5 sm:text-sm font-extrabold uppercase';

/** The PRICE is a sticker too, but not a control: no hover, no press. */
const PRICE_CLASS =
  'whitespace-nowrap rounded-[10px] border-[2.5px] border-fokak-purple bg-fokak-cream px-2 py-1.5 text-[13px] sm:px-3 sm:py-2 sm:text-base font-extrabold leading-none text-fokak-purple shadow-[3px_3px_0_#241F3A] rtl:shadow-[-3px_3px_0_#241F3A]';

export default function ProductCard({
  href,
  name,
  subtitle,
  thirdLine,
  media,
  weight,
  price,
  action,
  secondAction,
  badge = false,
  width = 'w-[17.5rem]',
  tone = 'purple',
  productId,
  onOpen,
}: {
  /** Where the name goes (the product page). */
  href: string;
  name: string;
  subtitle?: string | null;
  thirdLine?: string | null;
  /** The picture inside the cream panel (CatalogCard: a photo, a cutout, or the product drawn). */
  media: ReactNode;
  weight?: string | null;
  price?: string | null;
  /** The pill's action: a link or a button, styled with PILL_ACTION_CLASS. */
  action: ReactNode;
  /** An optional second action under the pill, styled with SECOND_ACTION_CLASS. */
  secondAction?: ReactNode;
  badge?: boolean;
  /** The card's width: fixed in the carousel, the grid cell's in the grid. */
  width?: string;
  /** The card's colour (lib/cardTone.ts: from the product's id). Its words take that colour's legible pairing. */
  tone?: CardTone;
  /** Marks the card, so the quick view can fly back into it. */
  productId?: string;
  /** THE QUICK VIEW (2026-11-29): a click on the card — anywhere but its buttons — or on its name brings it forward. */
  onOpen?: (card: HTMLElement) => void;
}) {
  const colours = CARD_TONE_CLASS[tone];
  return (
    <article
      data-product-card
      data-product-id={productId}
      data-card-tone={tone}
      // The card's two buttons take their rest / hover / press colours from its colour (lib/cardTone.ts CART_BUTTON).
      style={buttonVars(tone)}
      onClick={(event) => {
        if (!onOpen) return;
        const target = event.target as HTMLElement;
        if (target.closest('a, button')) return; // the buttons and links keep their own jobs
        onOpen(event.currentTarget);
      }}
      // ITS OWN COLOUR (owner, 2026-11-30, round 4: "the landing page's product cards go back to their per-product colours
      // exactly as they were… do not touch the menu cards' colour again") — lib/cardTone.ts. The white-card experiment of
      // round 3 is undone here; only Build a Box keeps white rows. The outline is PURPLE (ink is out); the hard shadow NAVY (2026-12-02).
      className={`product-card relative ${onOpen ? 'cursor-pointer' : ''} flex h-full shrink-0 flex-row gap-3 rounded-[20px] border-[3px] border-fokak-purple shadow-[6px_6px_0_#241F3A] rtl:shadow-[-6px_6px_0_#241F3A] ${colours.bg} ${colours.body} p-2 sm:flex-col sm:gap-0 sm:rounded-[24px] sm:px-3 sm:pb-3.5 sm:pt-3 ${width}`}>
      {badge && (
        <span
          aria-hidden="true"
          data-card-badge
          className="absolute -end-3 -top-3 z-10 grid h-12 w-12 place-items-center rounded-full bg-fokak-yellow"
        >
          <Smiley face={PALETTE.yellow} features={PALETTE.purple} className="h-9 w-9" />
        </span>
      )}
      {/* ON A PHONE THE CARD LIES DOWN (owner, 2026-11-30: "everything is too big… target: more than one thing visible
          at a time"): below sm the photo sits at the start, 7rem square, and the words beside it — about a third of a
          screen per card instead of a whole one. From sm it stands up again: the photo on top, as before. */}
      <div data-card-media className="relative aspect-square w-20 shrink-0 self-start min-[380px]:w-24 overflow-hidden rounded-[14px] bg-fokak-cream sm:w-auto sm:self-auto sm:rounded-[20px]">
        {media}
      </div>
      <div data-card-body className="flex min-w-0 flex-1 flex-col">
      {/* THE NAME (2026-11-29): bigger (text-2xl), and its hover is a colour shift plus a 2px rise (`.link-pop`, the
          colour from the card's tone — every pairing measured in lib/cardTone.ts), never an underline. */}
      {/* LARGE at every width (≥ 18.66px bold): on teal and coral the purple name is large-text only (3.46 / 3.86). */}
      <h3 data-card-name className={`mt-0.5 px-0.5 font-display text-[1.2rem] font-extrabold uppercase leading-tight sm:mt-3.5 sm:px-1.5 sm:text-2xl ${colours.title}`}>
        <Link
          to={href}
          // The name is the card's own link: a plain click opens the quick view; a new-tab click opens the full page.
          onClick={(event) => {
            if (!onOpen || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            onOpen(event.currentTarget.closest('article') as HTMLElement);
          }}
          className={`link-pop inline-block rounded-sm ${colours.titleHover}`}
        >
          {name}
        </Link>
      </h3>
      {/* THE TEAL RULE (2026-11-30): on teal and coral the small words sit on a cream plate (colours.plate). */}
      {(subtitle || thirdLine) && (
        <div data-card-details className={`mt-1 ${colours.plate}`}>
          {subtitle && <p className="px-0.5 text-xs font-medium uppercase sm:px-1.5 sm:text-sm">{subtitle}</p>}
          {thirdLine && <p className="mt-1 line-clamp-1 px-0.5 text-xs font-bold latin:font-medium sm:line-clamp-2 sm:px-1.5 sm:text-sm">{thirdLine}</p>}
        </div>
      )}
      <div className="mt-auto pt-2 sm:pt-3">
        {/* THE SIZE ON ITS OWN LINE (2026-11-29): inside the pill, at the bigger card text, "250g – 1kg", "6x6cm" and
            "Cup (TBD)" were cut off at every width. Here it wraps instead, in the card's body colour (a label: 700). */}
        {weight && (
          <p data-card-weight className={`mb-1.5 w-fit px-0.5 text-xs font-bold sm:mb-2 sm:px-1.5 sm:text-sm ${colours.plate ? 'rounded-[8px] bg-fokak-cream !px-2 py-0.5' : ''}`}>
            {weight}
          </p>
        )}
        <div className="flex min-h-[2.75rem] items-center gap-1.5 px-0.5 max-[359px]:flex-wrap sm:gap-3">
          {price && (
            <span data-card-price className={PRICE_CLASS}>
              {price}
            </span>
          )}
          {action}
        </div>
        {secondAction && <div className="px-0.5">{secondAction}</div>}
      </div>
      </div>
    </article>
  );
}
