import { Link } from 'react-router-dom';
import EdgeShapes from '../../components/ui/EdgeShapes';
import { IconBox } from '../../components/ui/icons';
import { cardOffset, cardTilt } from '../../lib/cardTilt';
import { cardTones } from '../../lib/cardTone';
import { usePopIn } from '../../lib/usePopIn';
import type { ProductSummary } from '@fokak/shared';
import { useLanguage } from '../../i18n/provider';
import { useBoxesSellable } from '../../lib/useBoxEntry';
import CatalogCard from './CatalogCard';

// THE PRODUCT GRID (owner, 2026-11-27): every product in the selected category, below the carousel. It is `#menu` —
// the anchor printed on the boxes' QR code (/#menu) and "See the menu" both land here.
//
// THE BOX CARD — the cookies and brownies grids only, while a box is priced. A SYNTHETIC, UI-ONLY card: it is drawn
// here from the category's own photographs and links to Build a Box. It is NEVER a catalogue row — no id, no price, no
// variant, nothing an order, stock, costing or a nutrition sheet could read (a test pins that it carries none of a
// product's fields). There is no photograph of a box in the repo, so the "box full of that item" is the category's
// photos tiled inside a drawn box: a stand-in, flagged to the owner — a real box photo replaces BOX_PICTURE's tiling.
export const BOX_CARD_CATEGORIES = ['cookies', 'brownies'] as const;

export default function ProductGrid({ slug, title, products }: { slug: string; title: string; products: readonly ProductSummary[] }) {
  const boxesSellable = useBoxesSellable();
  const withBoxCard = boxesSellable && (BOX_CARD_CATEGORIES as readonly string[]).includes(slug);
  // Each card's colour, from its own id (lib/cardTone.ts): no two neighbours match in any of the grid's layouts.
  const tones = cardTones(products.map((product) => product.id), products.map((product) => product.imageUrl));
  const popHeading = usePopIn<HTMLHeadingElement>();
  return (
    // overflow-x-clip: the background shapes bleed in from the viewport's edges and are cropped by it.
    <section data-menu-section aria-labelledby="menu-heading" className="relative overflow-x-clip bg-fokak-cream">
      <EdgeShapes preset="menu" />
      {/* `#menu` IS THE MENU FROM ITS HEADING DOWN (2026-11-29, round 7): a category click, "See the menu" and the boxes'
          QR code (/#menu) land with the HEADING just under the header — the customer must SEE the word "Cookies" to know
          where they are — and the box card right below it, WHOLE (it is short enough at every width: horizontal and
          compact on a phone). Last round's target was the product list itself, which on production's short lists
          (3 cookies, 1 brownie) left the heading off-screen and sliced the box card in half. */}
      <div
        id="menu"
        data-product-grid={slug}
        className="relative z-10 mx-auto max-w-6xl px-4 pb-7 pt-4 sm:pb-20 sm:pt-6 [scroll-margin-top:calc(var(--header-h)+var(--catnav-h,0px)-0.5rem)]"
      >
        <h2 id="menu-heading" ref={popHeading} className="mb-5 font-display text-2xl font-extrabold text-fokak-purple sm:mb-8 sm:text-4xl">
          {title}
        </h2>
        {/* THE BOX OPTION IS SET APART (owner, 2026-11-29; its own banner shape 2026-11-30): not in the grid at all, a
            full-width banner above it (BoxCard). */}
        {withBoxCard && <BoxCard products={products} />}
        {/* THE GRID IS NOT A SPREADSHEET (owner, 2026-11-28; more room 2026-11-29) — organized randomness, all of it
            DETERMINISTIC (styles/index.css "THE STAGGERED GRID"): very wide gaps; one column on a phone (small
            alternating side insets), two from sm, three from lg; the middle column (lg) or every second one (sm) drops
            32px; each card tilts −2°…+2° by its own id (lib/cardTilt.ts) and takes its colour from it (lib/cardTone.ts).
            The heading above stays dead straight: the page's steady anchor. */}
        <ul data-stagger-grid className="stagger-grid grid grid-cols-1 justify-items-center gap-x-16 gap-y-5 pb-16 sm:grid-cols-2 sm:gap-y-28 lg:grid-cols-3 lg:gap-x-12 lg:gap-y-36 xl:gap-x-20">
          {products.map((product, index) => (
            <li key={product.id} className="flex w-full sm:max-w-[20rem]" style={{ ['--tilt' as string]: `${cardTilt(product.id)}deg`, ['--jitter-y' as string]: `${cardOffset(product.id)}px` }}>
              <CatalogCard product={product} withBox width="w-full" tone={tones[index]} />
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function BoxCard({ products }: { products: readonly ProductSummary[] }) {
  const { t } = useLanguage();
  const photos = products.map((product) => product.imageUrl).filter((src): src is string => Boolean(src));
  // Four compartments, filled in order from the category's photographs (repeated when there are fewer than four).
  const tiles = photos.length > 0 ? Array.from({ length: 4 }, (_, i) => photos[i % photos.length]!) : [];
  return (
    // AN OPTION, NOT AN ITEM (owner, 2026-11-30: it sat in the grid "at the same size, in the same shape as the products").
    // Everything about it differs from a product card: SHORT and STRAIGHT (cards are tall and tilted), TEAL with navy words
    // (4.68:1; more teal, 2026-11-30), a dashed inner edge, a small box picture instead of a photo, and its action is
    // "Build your box →" in words — no price, no cart button, no tilt, nothing that reads as a thing you add. The whole
    // thing is the link.
    // A BOX, NOT A BAND (owner, 2026-12-02): on a phone it is the width of the column, which reads as a box; from `sm` it
    // is held to a box's width (it used to span the page as a long thin pill, "a cylinder") and its corners are the
    // product cards' own radius (20px, 24px from `sm`) — not the pill, and never square (square was rejected). It wears the
    // cards' purple outline and navy shadow so it never dissolves into a same-coloured edge shape behind it.
    <Link
      to="/build-a-box"
      data-box-card
      className="group hover-lift relative mb-6 flex w-full items-center gap-3 rounded-[20px] border-[3px] border-fokak-purple bg-fokak-teal p-[7px] text-fokak-navy shadow-[4px_4px_0_#241F3A] rtl:shadow-[-4px_4px_0_#241F3A] sm:mb-14 sm:max-w-[30rem] sm:gap-5 sm:rounded-[24px] sm:p-3.5 sm:pe-6"
    >
      <span aria-hidden="true" className="pointer-events-none absolute inset-1.5 rounded-[15px] border-2 border-dashed border-fokak-navy/40 sm:rounded-[19px]" />
      <span aria-hidden="true" data-box-tray className="relative block aspect-square w-16 shrink-0 rounded-[14px] bg-fokak-yellow p-1 sm:w-24 sm:rounded-[16px] sm:p-1.5">
        {/* The box: four compartments, each holding one of this category's photos. A stand-in until Omar's real box
            photograph arrives — it replaces this tiling. */}
        <span className="grid h-full grid-cols-2 gap-0.5 overflow-hidden rounded-[10px] sm:rounded-[12px]">
          {tiles.map((src, i) => (
            <span key={i} className="overflow-hidden bg-fokak-cream">
              <img src={src} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
            </span>
          ))}
        </span>
      </span>
      <span className="relative flex min-w-0 flex-1 flex-col gap-0.5 sm:gap-2">
        <span className="font-display text-lg font-extrabold leading-tight sm:text-2xl">{t('catalog.boxCta.title')}</span>
        <span data-box-card-go className="inline-flex items-center gap-1.5 text-sm font-extrabold uppercase text-fokak-navy sm:text-base">
          <IconBox className="h-4 w-4 shrink-0" strokeWidth={2.5} />
          {t('catalog.boxCta.button')}
          <span aria-hidden="true" className="transition-transform group-hover:translate-x-1 rtl:-scale-x-100 rtl:group-hover:-translate-x-1">→</span>
        </span>
      </span>
    </Link>
  );
}
