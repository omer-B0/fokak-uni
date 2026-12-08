import { Link, useNavigate } from 'react-router-dom';
import { goToCategory, isPlainClick } from './categoryFlight';
import ProductImagePlaceholder from '../../components/ui/ProductImagePlaceholder';
import SauceCup from '../../components/ui/SauceCup';
import { useLanguage } from '../../i18n/provider';
import { CARD_TONE_CLASS, categoryLabelTone } from '../../lib/cardTone';
import { categoryHref, type MenuCategory } from '../../lib/menuCategories';
import { saucePotFor } from '../../lib/sauceArt';

// THE CATEGORY SELECTOR (owner, 2026-11-27): one IMAGE-LED card per category, so a visitor who never clicks still
// sees what each category holds. It replaced the sticky category row; it FILTERS the page (the grid below) instead of
// jumping between bands. FROM lg IT IS HIDDEN: the same entries form a ring around the hero's smiley (LandingHero).
//
// Every entry is a REAL LINK (`/?category=<slug>`): linkable, crawlable, opens in a new tab, and a cold load of one
// lands on that category. React Router keeps the click in-page (the same route, a new query) — no full navigation,
// no scroll to the top (Layout scrolls only when the PATH changes).
//
// The picture is the category's first product photograph (lib/menuCategories.ts). Sauces and drinks have NO
// photographs, so a sauce category shows its first sauce drawn as its pot, and anything else with no photo the site's
// branded stand-in — flagged to the owner: the brief asked for a real photo or cut-out on every card.
//
// Phones: one sideways row that scrolls (six cards cannot share 390px). From `md` the cards wrap and centre.
// The selected card is purple with a yellow name and `aria-current="true"`; the rest are cream with a purple name.
/** A category's display name: "More from FOKAK" for the uncategorised bucket, else its own name in the site's language. */
export function categoryName(category: MenuCategory, moreLabel: string, language: 'en' | 'ar'): string {
  if (category.slug === 'more' || category.nameEn === null) return moreLabel;
  return language === 'ar' ? category.nameAr! : category.nameEn;
}

export default function CategorySelector({ categories, selected }: { categories: readonly MenuCategory[]; selected: string }) {
  const { t, language } = useLanguage();
  const navigate = useNavigate();
  if (categories.length < 2) return null;
  return (
    // BELOW lg ONLY (2026-11-28): from 1024 the hero's ring of categories is the navigation (LandingHero).
    <nav data-category-selector aria-label={t('catalog.selector.label')} className="bg-fokak-cream lg:hidden">
      {/* IT SAYS IT SCROLLS (owner, 2026-11-30: "cuts off mid-chip with no sign it scrolls"): smaller chips, so the
          fourth PEEKS in at 390, under a FADE at the end edge (mirrored in Arabic); the end padding lets the last chip
          scroll clear of the fade. From md the row wraps and centres — no fade there. */}
      <ul
        data-chip-row
        className="mx-auto flex max-w-6xl snap-x snap-mandatory gap-2.5 overflow-x-auto overflow-y-hidden overscroll-x-contain pb-3 pe-14 ps-4 pt-4 [-ms-overflow-style:none] [mask-image:linear-gradient(to_right,#000_82%,transparent)] [scrollbar-width:none] rtl:[mask-image:linear-gradient(to_left,#000_82%,transparent)] sm:gap-3 sm:pb-4 sm:pt-6 md:flex-wrap md:justify-center md:overflow-visible md:px-4 md:[mask-image:none] [&::-webkit-scrollbar]:hidden"
      >
        {categories.map((category) => {
          const active = category.slug === selected;
          const name = categoryName(category, t('catalog.more'), language);
          // ITS CATEGORY'S COLOUR (owner, 2026-11-29: white cards on cream read "white on white") — lib/cardTone.ts.
          const colours = CARD_TONE_CLASS[categoryLabelTone(category.slug)];
          return (
            <li key={category.slug} className="shrink-0 snap-start">
              <Link
                // LANDS ON THE PRODUCTS (2026-11-29), like the ring: filtered in place, then the products (`#menu`, the
                // product list) come into view — on a phone the box card above them is a screen tall on its own.
                to={`${categoryHref(category.slug)}#menu`}
                // THE ZOOM on a tap too (categoryFlight.ts): the chip's picture flies to the centre and onto the grid.
                onClick={(event) => {
                  if (!isPlainClick(event)) return;
                  event.preventDefault();
                  goToCategory(navigate, category.slug, event.currentTarget.querySelector<HTMLElement>('[data-chip-photo]'));
                }}
                data-category={category.slug}
                aria-current={active ? 'true' : undefined}
                preventScrollReset
                // The SELECTED chip wears a thick purple ring, offset from the chip so it shows on a purple chip too.
                className={`hover-lift flex w-[6.25rem] flex-col items-stretch gap-1.5 rounded-[16px] p-1.5 sm:w-[9.5rem] sm:gap-2 sm:rounded-[20px] sm:p-2 lg:w-[11rem] ${colours.bg} ${
                  active ? 'ring-4 ring-fokak-purple ring-offset-[3px] ring-offset-fokak-cream' : ''
                }`}
              >
                <span data-chip-photo className="relative block aspect-square overflow-hidden rounded-[14px] bg-fokak-cream">
                  <CategoryPicture category={category} name={name} />
                </span>
                {/* The teal rule (2026-11-30): on a teal or coral chip the small name sits on a cream plate. */}
                <span className={`flex items-baseline justify-between gap-1 px-0.5 font-display text-sm font-bold leading-tight sm:gap-2 sm:px-1 sm:text-base lg:text-lg ${colours.plate ? `${colours.plate} !px-1.5 !py-0.5 text-fokak-purple` : colours.title}`}>
                  <span className="truncate">{name}</span>
                  {/* The count is the live catalogue's, never a hard-coded number. */}
                  <span aria-hidden="true" className={`shrink-0 text-xs font-extrabold ${colours.plate ? 'text-fokak-purple' : colours.body}`}>
                    {category.products.length}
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

/** The picture for a category: its first photo, a sauce pot for sauces, else the branded stand-in. */
export function CategoryPicture({ category, name }: { category: MenuCategory; name: string }) {
  if (category.image) {
    return (
      <img
        src={category.image.src}
        alt=""
        decoding="async"
        className={category.image.cutout ? 'h-full w-full object-contain p-3' : 'h-full w-full object-cover'}
      />
    );
  }
  const first = category.products[0];
  if (first && category.slug === 'sauces') {
    const pot = saucePotFor(first);
    return (
      <span aria-hidden="true" className="absolute inset-[12%]">
        <SauceCup colour={pot.colour} swirl={pot.swirl} flakes={pot.flakes} className="h-full w-full" />
      </span>
    );
  }
  return <ProductImagePlaceholder name={name} categorySlug={first?.category?.slug} compact className="h-full w-full" />;
}
