import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import type { ProductDetail, ProductSummary } from '@fokak/shared';
import { IconBox, IconClose } from '../../components/ui/icons';
import { useLanguage } from '../../i18n/provider';
import { apiGet } from '../../lib/apiClient';
import { boxSeedHref } from '../../lib/boxSeed';
import { buttonVars, CARD_TONE_CLASS, type CardTone } from '../../lib/cardTone';
import { fly, waitFor } from '../../lib/flight';
import { isQuickView } from '../../lib/quickView';
import { useBoxesSellable } from '../../lib/useBoxEntry';
import { ProductMedia } from './CatalogCard';
import SizeChooser from './SizeChooser';
import { SECOND_ACTION_CLASS } from './ProductCard';

// THE QUICK VIEW (owner, 2026-11-29): a card clicked in the grid COMES FORWARD — it grows and moves to the centre (the
// same flight as the category zoom, lib/flight.ts), the page behind dims and steps back a little (no blur), and the
// product shows bigger: the photo, the name, its full description, its sizes and prices, Add to cart, Build your box.
//
//   - The URL is the product's own (/products/:slug): shareable, and BACK closes it. THERE IS NO OTHER PRODUCT PAGE
//     (owner, 2026-12-02): a cold load, new tab, bookmark or shared link of that URL is the menu with this open over it
//     (CatalogPage; the link preview's tags are written by functions/products/[slug].ts on Cloudflare).
//   - Close with the ✕, Escape, or a click outside: it flies back into its place in the grid.
//   - On a phone it is full screen. In Arabic it is mirrored — the ✕ sits at the logical END, top left.
//   - The purchase happens HERE: SizeChooser (the product page's own size list, free-sauce pickers and paid extras), through
//     the existing `addProductLine` — nothing new in the cart.
// Rendered into <body> (a portal) so the page behind can be scaled without moving the overlay with it.

/**
 * The page behind steps back while the quick view is open: #root scales a little about the middle of the screen. And it
 * keeps its place: going BACK to the menu's history entry makes the browser restore that entry's OLD scroll position
 * (where the menu was when the entry was made, not where the visitor had scrolled since — measured), so the position at
 * opening is put back once the quick view has gone, however it closed.
 */
export const openedAt = { y: 0 };
export function restoreMenuScroll() {
  const y = openedAt.y;
  window.scrollTo(0, y);
  requestAnimationFrame(() => window.scrollTo(0, y));
  window.setTimeout(() => window.scrollTo(0, y), 60);
}
function useStepBack(arrived: boolean) {
  useEffect(() => {
    const root = document.getElementById('root');
    const html = document.documentElement;
    // ARRIVED AT THE PRODUCT'S URL (not opened from the menu): the menu behind starts at the product GRID, so closing
    // lands on the products — the card this came from is there.
    const menu = arrived ? document.getElementById('menu') : null;
    if (menu) {
      const margin = parseFloat(getComputedStyle(menu).scrollMarginTop) || 0;
      window.scrollTo(0, Math.max(0, menu.getBoundingClientRect().top + window.scrollY - margin));
    }
    openedAt.y = window.scrollY;
    if (!root) return undefined;
    root.style.transformOrigin = `50% ${window.scrollY + window.innerHeight / 2}px`;
    root.setAttribute('data-stepped-back', '');
    html.style.overflow = 'hidden';
    return () => {
      root.removeAttribute('data-stepped-back');
      html.style.overflow = '';
      restoreMenuScroll(); // the browser's own BACK button closes it too
    };
    // Once, on opening: `arrived` cannot change while it is open.
  }, []);
}

export default function ProductQuickView({
  product,
  tone = 'purple',
  arrived = false,
  backTo = '/',
}: {
  product: ProductSummary | null;
  tone?: CardTone;
  /** Reached at the product's URL directly (cold load, shared link, a plain link) rather than from the menu. */
  arrived?: boolean;
  /** Where closing goes when there is no menu entry to go BACK to: the menu at this product's category. */
  backTo?: string;
}) {
  const { language, t } = useLanguage();
  const navigate = useNavigate();
  const location = useLocation();
  const boxesSellable = useBoxesSellable();
  const panel = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [details, setDetails] = useState<string | null>(null);
  const closing = useRef(false);
  useStepBack(arrived);

  // The fuller "What is it?" text lives on the product's detail only; shown when it exists (it ships empty).
  useEffect(() => {
    if (!product) return undefined;
    let cancelled = false;
    apiGet<ProductDetail>(`/products/${product.slug}`)
      .then((detail) => {
        if (!cancelled) setDetails((language === 'ar' ? detail.detailsAr : detail.detailsEn)?.trim() || null);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [product, language]);

  const close = () => {
    if (closing.current) return;
    closing.current = true;
    const state = isQuickView(location.state) ? location.state : null;
    const back = async () => {
      // A page of this site before it in this tab (the menu it was opened from, or the cart that linked here): BACK.
      // Otherwise — a cold load, a shared link — the menu at this product's category (none: the menu's first).
      const index = (window.history.state as { idx?: number } | null)?.idx ?? 0;
      if (index > 0) navigate(-1);
      else if (state) navigate(`/${state.fromSearch}${state.fromHash}`, { replace: true });
      else navigate(product ? backTo : '/', { replace: true });
      // Once it has gone, the menu back exactly where it was — BEFORE the flight measures where the card is.
      await waitFor(() => (document.querySelector('[data-quick-view-panel]:not([data-flight-copy])') ? null : true));
      restoreMenuScroll();
    };
    if (!product || !panel.current) return void back();
    const card = () => document.querySelector<HTMLElement>(`[data-product-card][data-product-id="${CSS.escape(product.id)}"]`);
    void fly({
      name: 'fokak-card',
      from: panel.current,
      update: back,
      findTarget: () => (document.querySelector('[data-quick-view-panel]:not([data-flight-copy])') ? null : card()),
      mode: 'scale',
    }).then(() => card()?.querySelector<HTMLElement>('[data-card-name] a')?.focus({ preventScroll: true }));
  };

  useEffect(() => {
    closeButton.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // A PRODUCT THE MENU DOES NOT HAVE (a shared link to something since taken off sale, a mistyped address): said plainly,
  // in the same window, with the menu behind it — never a blank page and never a 404.
  if (!product) {
    return createPortal(
      <div data-quick-view data-quick-view-missing className="fixed inset-0 z-[70] flex items-center justify-center p-4 md:p-6">
        <button type="button" aria-label={t('common.close')} tabIndex={-1} onClick={close} className="quick-view-backdrop absolute inset-0 cursor-default bg-fokak-navy/45" />
        <div role="dialog" aria-modal="true" aria-labelledby="quick-view-missing" data-quick-view-panel className="relative w-full max-w-md rounded-[28px] border-[3px] border-fokak-purple bg-fokak-cream p-7 pt-16 text-fokak-purple shadow-[8px_8px_0_#241F3A] rtl:shadow-[-8px_8px_0_#241F3A]">
          <button ref={closeButton} type="button" onClick={close} aria-label={t('common.close')} className="sticker absolute end-3 top-3 grid h-11 w-11 place-items-center bg-fokak-cream text-fokak-purple [@media(hover:hover)]:hover:bg-fokak-yellow">
            <IconClose className="h-5 w-5" strokeWidth={2.5} />
          </button>
          <p id="quick-view-missing" className="text-lg font-bold latin:font-bold">
            {t('product.notFound')}
          </p>
        </div>
      </div>,
      document.body,
    );
  }
  const colours = CARD_TONE_CLASS[tone];
  const name = language === 'ar' ? product.nameAr : product.nameEn;
  const subtitle = language === 'ar' ? product.subtitleAr : product.subtitleEn;
  const tagline = language === 'ar' ? product.descriptionAr : product.descriptionEn;
  const withBox = product.isBoxEligible && boxesSellable;

  return createPortal(
    <div data-quick-view className="fixed inset-0 z-[70] flex items-center justify-center md:p-6">
      {/* The page behind, dimmed; a click on it closes. */}
      <button type="button" aria-label={t('common.close')} tabIndex={-1} onClick={close} className="quick-view-backdrop absolute inset-0 cursor-default bg-fokak-navy/45" />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="quick-view-name"
        data-quick-view-panel
        data-card-tone={tone}
        style={buttonVars(tone)}
        // The card's own colour, like the card it grew from (round 4: the menu cards keep their colours).
        className={`relative h-full w-full overflow-y-auto border-fokak-purple ${colours.bg} ${colours.body} md:h-auto md:max-h-[88vh] md:w-[min(60rem,92vw)] md:rounded-[28px] md:border-[3px] md:shadow-[8px_8px_0_#241F3A] rtl:md:shadow-[-8px_8px_0_#241F3A]`}
      >
        <button
          ref={closeButton}
          type="button"
          onClick={close}
          aria-label={t('common.close')}
          className="sticker absolute end-3 top-3 z-10 grid h-11 w-11 place-items-center bg-fokak-cream text-fokak-purple [@media(hover:hover)]:hover:bg-fokak-yellow"
        >
          <IconClose className="h-5 w-5" strokeWidth={2.5} />
        </button>
        <div className="grid gap-6 p-4 pt-16 md:grid-cols-2 md:gap-8 md:p-7">
          <div className="relative aspect-square overflow-hidden rounded-[22px] border-[3px] border-fokak-purple bg-fokak-cream">
            <ProductMedia product={product} name={name} />
          </div>
          <div className="flex flex-col">
            <h2 id="quick-view-name" className={`font-display text-3xl font-extrabold uppercase leading-tight md:text-4xl ${colours.title}`}>
              {name}
            </h2>
            {/* The teal rule: on teal and coral the smaller words sit on a cream plate. */}
            {(subtitle || tagline || details) && (
              <div className={`mt-2 ${colours.plate ? `${colours.plate} !px-3 !py-2.5` : ''}`}>
                {subtitle && <p className="text-base font-medium uppercase">{subtitle}</p>}
                {tagline && <p className="mt-2 text-lg font-bold latin:font-medium">{tagline}</p>}
                {/* "What is it?" — the fuller text. It ships EMPTY and is hidden when it is (blank or whitespace renders
                    nothing, not a heading over a blank); only this language's own text, never the other's as a fallback. */}
                {details && (
                  <section data-product-details className="mt-3">
                    <h3 className="font-display text-sm font-extrabold uppercase tracking-wide">{t('product.detailsHeading')}</h3>
                    <p className="mt-1 whitespace-pre-line text-base latin:font-medium">{details}</p>
                  </section>
                )}
              </div>
            )}
            {/* THE SIZES, CHOSEN HERE (owner, 2026-12-01): the product page's own size list, free-sauce pickers and paid extra
                sauces (SizeChooser) — so "Choose size" / "Choose sauce" finishes the purchase in this view. No link out to
                "every size and option": nothing is left there that this cannot do. */}
            {product.variants.length > 0 && (
              <div className="mt-5">
                <SizeChooser product={product} />
              </div>
            )}
            {withBox && (
              <div className="mt-6 flex flex-wrap items-center gap-3">
                <Link to={boxSeedHref(product)} data-card-box className={SECOND_ACTION_CLASS.replace('mt-3 ', '')}>
                  <IconBox className="h-4 w-4 shrink-0" strokeWidth={2.5} />
                  {t('catalog.boxCta.button')}
                </Link>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
