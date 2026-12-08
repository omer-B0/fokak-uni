import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import type { BoxSizeSummary, ProductSummary } from '@fokak/shared';
import EmptyState from '../../components/ui/EmptyState';
import ErrorState from '../../components/ui/ErrorState';
import Skeleton from '../../components/ui/Skeleton';
import TeamMascot from '../../components/mascots/TeamMascot';
import MarqueeStrip from '../../components/ui/MarqueeStrip';
import { useFooterSeam } from '../../components/layout/footerSeam';
import { useLanguage } from '../../i18n/provider';
import { apiGet } from '../../lib/apiClient';
import { boxEntrySizes } from '../../lib/boxSizes';
import { CATEGORY_PARAM, menuCategories, MORE_SLUG, selectedCategory } from '../../lib/menuCategories';
import { fetchBoxSizes } from '../../lib/useBoxEntry';
import { useTeam } from '../../stores/team';
import BoxEntryBand from './BoxEntryBand';
import CategorySelector from './CategorySelector';
import LandingHero from './LandingHero';
import ProductGrid from './ProductGrid';
import StickyCategoryTabs from './StickyCategoryTabs';
import ProductQuickView from './ProductQuickView';
import { isQuickView } from '../../lib/quickView';
import { cardTones } from '../../lib/cardTone';

// THE LANDING PAGE IS THE MENU (owner, 2026-11-27 — Helmy's restructure). Top to bottom:
//
//   1. the nav (Layout) · 2. the hero (LandingHero) — FROM lg ITS RING OF CATEGORIES IS THE NAVIGATION ·
//   3. the CATEGORY SELECTOR row (below lg only, where a ring of six would be too small to tap)
//   4. the PRODUCT GRID (`#menu`: every product in the selected category — the ONLY product list; the carousel that
//      duplicated it was deleted 2026-11-28) · 5. the Build-a-Box band, directly after the grid · 6. the marquee, last
//   · then the footer, the buddy and the first-visit greeting (Layout).
//
// It REPLACED the per-category bands (Cookies … Drinks, the "More from FOKAK" band, the FOKAK ribbon across the
// Fries→Sauces seam, the mascots perched on the tiles, the pattern windows and doodles that hung off the bands). The
// uncategorised products are a category of their own in the selector ("More from FOKAK").
//
// SELECTION IS THE URL (`?category=<slug>`, lib/menuCategories.ts): filtered in place (same route, new query — no
// navigation, no scroll to the top), linkable, crawlable, and a cold deep link lands on it. Cookies when the URL names
// nothing.

type ListState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; items: ProductSummary[]; boxes: BoxSizeSummary[] };

function CardSkeleton() {
  return (
    <div className="w-full max-w-[20rem] rounded-[24px] bg-fokak-purple/15 p-2.5">
      <Skeleton className="aspect-square w-full rounded-[20px]" />
      <Skeleton className="mt-3 h-5 w-2/3" />
      <Skeleton className="mt-2 h-10 w-full rounded-full" />
    </div>
  );
}

export default function CatalogPage() {
  const { language, t } = useLanguage();
  const { team } = useTeam();
  const [state, setState] = useState<ListState>({ status: 'loading' });
  const [retryToken, setRetryToken] = useState(0);
  const [searchParams] = useSearchParams();
  const location = useLocation();
  // While a product is open over the menu (the quick view), the URL is the PRODUCT's — the menu underneath keeps the
  // category it came from, carried in the navigation state (lib/quickView.ts).
  const quick = isQuickView(location.state) ? location.state : null;
  // THERE IS NO SEPARATE PRODUCT PAGE (owner, 2026-12-02): every /products/:slug is this menu with that product's quick
  // view open. Opened from the menu, the menu keeps the category it came from (the navigation state). Arriving any other
  // way — a cold load, a new tab, a bookmark, a link shared on WhatsApp, a plain link from the cart — the menu shows the
  // product's OWN category, so its card is there underneath and closing lands on it.
  const productSlug = location.pathname.startsWith('/products/') ? decodeURIComponent(location.pathname.slice('/products/'.length)) : null;

  // /products and /boxes together (in parallel): the box card and the Build-a-Box band depend on a priced box, and a
  // failed /boxes is an empty list (fetchBoxSizes), never a failed menu.
  const load = useCallback(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    Promise.all([apiGet<{ items: ProductSummary[] }>('/products'), fetchBoxSizes()])
      .then(([data, boxes]) => {
        if (!cancelled) setState({ status: 'ready', items: data.items, boxes });
      })
      .catch(() => {
        if (!cancelled) setState({ status: 'error' });
      });
    return () => {
      cancelled = true;
    };
  }, []);
  useEffect(() => load(), [load, retryToken]);

  const categories = useMemo(() => (state.status === 'ready' ? menuCategories(state.items) : []), [state]);
  const arrivedAt = productSlug && !quick && state.status === 'ready' ? state.items.find((item) => item.slug === productSlug) : undefined;
  const requested = quick
    ? new URLSearchParams(quick.fromSearch).get(CATEGORY_PARAM)
    : arrivedAt
      ? (categories.find((category) => category.products.includes(arrivedAt))?.slug ?? null)
      : searchParams.get(CATEGORY_PARAM);
  const quickSlug = productSlug;
  const selected = selectedCategory(categories, requested);
  const boxSizes = useMemo(() => (state.status === 'ready' ? boxEntrySizes(state.boxes, state.items) : []), [state]);

  // ARRIVING AT /#menu LANDS ON THE PRODUCTS — the path on the boxes' QR code (/links) and "See the menu". The browser's
  // own jump fires while the menu is still loading, so once it is ready this lands on the grid (it is `#menu`, and its
  // scroll margin clears the sticky header). Reduced motion is moot: it jumps.
  const { hash, key } = location;
  // Not when the quick view CLOSES (back to the menu's own entry): the menu is still exactly where the visitor left it.
  const previousState = useRef<unknown>(location.state);
  const closingQuickView = isQuickView(previousState.current) && !quick;
  useEffect(() => {
    previousState.current = location.state;
  });
  const landOnMenu = hash === '#menu' && state.status === 'ready';
  useEffect(() => {
    if (!landOnMenu || closingQuickView) return undefined;
    const menu = document.getElementById('menu');
    if (!menu) return undefined;
    const land = () => menu.scrollIntoView({ block: 'start' });
    land();
    // THE PAGE CAN STILL MOVE AFTER IT HAS LANDED: a late webfont or a line re-wrapping in the blocks above the grid
    // (measured: 4px off on a throttled Arabic cold load, after `document.fonts.ready` had already resolved). So for the
    // next few seconds, whenever the page changes size, land again — until the visitor does ANYTHING (a wheel, a touch,
    // a key, a pointer press): never fight a hand on the page. Their INPUT ends it, not a scroll event — the browser's own
    // scroll anchoring also moves the page when content above grows, and that must not count as the visitor.
    const main = menu.closest('main') ?? document.body;
    const resized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => land());
    resized?.observe(main);
    const INPUT = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;
    const stop = () => {
      resized?.disconnect();
      for (const type of INPUT) window.removeEventListener(type, stop);
      window.clearTimeout(timer);
    };
    for (const type of INPUT) window.addEventListener(type, stop, { passive: true });
    const timer = window.setTimeout(stop, 6000);
    return stop;
  }, [landOnMenu, key]);

  // The footer drips the colour of the last band above it: the marquee is ink.
  useFooterSeam(state.status === 'ready' && state.items.length > 0 ? 'ink' : null);

  const title = (category: NonNullable<typeof selected>) =>
    category.slug === MORE_SLUG || category.nameEn === null ? t('catalog.more') : language === 'ar' ? category.nameAr! : category.nameEn;

  return (
    <div>
      <LandingHero categories={categories} selected={selected?.slug ?? null} />
      {state.status === 'loading' && (
        <div className="bg-fokak-cream px-4 py-10">
          <div className="mx-auto grid max-w-6xl grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] justify-items-center gap-5">
            {Array.from({ length: 6 }).map((_, index) => (
              <CardSkeleton key={index} />
            ))}
          </div>
        </div>
      )}
      {state.status === 'error' && (
        <div className="mx-auto max-w-5xl px-4 py-8">
          <ErrorState message={t('catalog.error')} onRetry={() => setRetryToken((n) => n + 1)} retryLabel={t('common.retry')} />
        </div>
      )}
      {state.status === 'ready' && state.items.length === 0 && (
        <div className="mx-auto max-w-5xl px-4 py-8">
          <EmptyState
            message={t('catalog.empty')}
            icon={team ? <TeamMascot team={team} pose="shrugging" title={t(`team.${team}`)} className="h-12 w-12" /> : undefined}
          />
        </div>
      )}
      {state.status === 'ready' && selected && (
        <>
          <CategorySelector categories={categories} selected={selected.slug} />
          <StickyCategoryTabs categories={categories} selected={selected.slug} />
          <ProductGrid slug={selected.slug} title={title(selected)} products={selected.products} />
          {boxSizes.length > 0 && <BoxEntryBand sizes={boxSizes} band={{ tone: 'purple' }} />}
          {/* THE MARQUEE GOES LAST (owner): after the Build-a-Box band, above the footer. */}
          <MarqueeStrip />
        </>
      )}
      {state.status === 'ready' && quickSlug && (
        <ProductQuickView
          product={state.items.find((item) => item.slug === quickSlug) ?? null}
          arrived={!quick}
          backTo={`/?${CATEGORY_PARAM}=${selected?.slug ?? ''}`}
          // The panel wears the card's own colour (lib/cardTone.ts — the same rule the grid uses).
          tone={(() => {
            const list = selected?.products ?? [];
            const index = list.findIndex((item) => item.slug === quickSlug);
            return index >= 0 ? cardTones(list.map((item) => item.id), list.map((item) => item.imageUrl))[index] : undefined;
          })()}
        />
      )}
    </div>
  );
}
