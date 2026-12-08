import { whatsappLink } from '@fokak/shared';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import Blob from '../ui/Blob';
import BrandCoin from '../ui/BrandCoin';
import BrandSmiley from '../ui/BrandSmiley';
import Cross from '../ui/Cross';
import DotCluster from '../ui/DotCluster';
import SectionWave, { WAVE_HEIGHT } from '../ui/SectionWave';
import Smiley from '../ui/Smiley';
import Sparkle from '../ui/Sparkle';
import StorefrontBackdrop from '../ui/StorefrontBackdrop';
import HoverFill from '../ui/HoverFill';
import WelcomeMascot from '../../features/onboarding/WelcomeMascot';
import MascotBuddy from '../ui/MascotBuddy';
import { useLanguage } from '../../i18n/provider';
import { usePublicSettings } from '../../lib/usePublicSettings';
import { useAccountsAvailable } from '../../lib/useAccountsAvailable';
import { useBoxesSellable } from '../../lib/useBoxEntry';
import { useNavTone, type NavTone } from '../../lib/navTone';
import { useLangInProductUrl } from '../../lib/useLangInProductUrl';
import { useCart } from '../../stores/cart';
import { useCustomerAuth } from '../../stores/customerAuth';
import { IconCart, IconClose, IconMenu } from '../ui/icons';
import { TONE_STYLE, type Tone } from '../../lib/bands';
import { FooterSeamContext } from './footerSeam';
import { isQuickView } from '../../lib/quickView';

// The header links carry the signature hover: each link paints its OWN background in the nav's colour (the reveal is an
// absolute layer, and the label must measure against the link, not the header), invisible at rest, thinning to show a
// pill of the pattern on hover. Uppercase, the body face bold — Montserrat in English; Arabic keeps Cairo and has no
// case. THE NAV IS YELLOW OR PURPLE PER PAGE (lib/navTone.ts): purple labels on the yellow nav (8.1:1, reveal
// `yellow-purple`), yellow labels on the purple nav (8.1:1, reveal `purple-yellow`); both floors are measured.
// SIZE (2026-11-28, owner: "the font may be small"): 15px from lg (was 14), with more padding. md (768–1023) stays at
// 13px: five links, the badge, the cart and the language switch fill the bar there (14px pushed it to 801px wide at
// 768 — the browser audit caught it).
const NAV_LINK_BASE =
  // px-1.5 below lg (2026-11-30): with MENU added first, the md bar had 45px too little room at 768 in English.
  'group relative isolate whitespace-nowrap rounded-full px-1.5 py-2 font-sans text-[13px] font-bold uppercase lg:px-3.5 lg:text-[15px]';
const NAV_LINK_CLASS: Record<NavTone, string> = {
  yellow: `${NAV_LINK_BASE} bg-fokak-yellow text-fokak-purple`,
  purple: `${NAV_LINK_BASE} bg-fokak-purple text-fokak-yellow`,
};

/** Everything else in the bar that changes with the nav's colour — one table, so the two looks cannot drift. */
const NAV_TONE_CLASS: Record<NavTone, { bar: string; icon: string; toggle: string; count: string }> = {
  yellow: {
    bar: 'border-fokak-purple bg-fokak-yellow',
    icon: 'text-fokak-purple hover:bg-fokak-purple/10',
    toggle: 'border-fokak-purple text-fokak-purple hover:bg-fokak-purple/10',
    count: 'bg-fokak-purple text-fokak-cream',
  },
  purple: {
    bar: 'border-fokak-yellow bg-fokak-purple',
    icon: 'text-fokak-yellow hover:bg-fokak-yellow/15',
    toggle: 'border-fokak-yellow text-fokak-yellow hover:bg-fokak-yellow/15',
    count: 'bg-fokak-yellow text-fokak-purple',
  },
};

function NavLabel({ children, tone }: { children: ReactNode; tone: NavTone }) {
  return (
    <>
      <HoverFill surface={tone === 'purple' ? 'purple-yellow' : 'yellow-purple'} />
      <span className="relative z-10">{children}</span>
    </>
  );
}

const MOBILE_NAV_LINK_CLASS =
  'font-display text-4xl font-extrabold text-white transition-colors hover:text-fokak-yellow sm:text-5xl';

// Sparkle/cross/dot-cluster carry the footer strip now — the smiley (last
// slot) is the one "occasional punctuation" instance, not the whole strip
// (the project's design notes §1: "the smiley reserved as an occasional punctuation mark,
// not a background texture").
const FOOTER_STRIP: Array<{ shape: 'sparkle' | 'cross' | 'dots' | 'smiley'; color: string }> = [
  { shape: 'sparkle', color: 'text-fokak-yellow' },
  { shape: 'cross', color: 'text-fokak-orange' },
  { shape: 'dots', color: 'text-fokak-teal' },
  { shape: 'smiley', color: '' },
];

export default function Layout({
  children,
  // The Team Cookie vs Team Brownie score — the mascot buddy in the corner (MascotBuddy), the ONE score
  // display at every width (the desktop header chip was removed 2026-09-28: two showed at once). On by default, so it rides
  // along on every storefront page rather than only the catalog, the way
  // the pull-out drawer it replaces did.
  //
  // It is NOT gated on `decor` below: that flag means "does Layout supply
  // the backdrop", and the catalog turns it off precisely because it draws
  // its own — the catalog is the last page that should lose the score.
  score = true,
  // Off only for checkout — the one storefront page that needs to stay
  // clean and unambiguous while a customer is entering payment/address
  // details (same reasoning docs/brand.md already gives for keeping
  // checkout calmer than Build-a-Box). Every other customer-facing route
  // renders through this same `Layout`, so this single flag is enough to
  // keep the admin panel and POS excluded too — neither ever renders
  // `Layout` at all (separate route trees, `router.tsx`), so they were
  // never in scope to begin with.
  decor = true,
  // A quiet backdrop — no blobs, no squiggles — on the cart only (2026-09-28): they sat under and across its text.
  quietBackdrop = false,
  // The colour a page ENDS on, when one `useFooterSeam` tone can't say it because it changes with the width:
  // `main` is painted `bg` (so a page shorter than the screen shows that colour, not a strip of cream, down to the
  // footer) and the footer drips `drip`. The product page only (2026-09-29): cream on a phone, yellow from `md`.
  // It is the FALLBACK: a page that declares a `useFooterSeam` tone wins over it (2026-10-01: the product page's "More
  // {section}" band does, in the section's colour; without that row the page still ends on its pattern's base colour).
  pageEnd,
}: {
  children: ReactNode;
  decor?: boolean;
  quietBackdrop?: boolean;
  score?: boolean;
  pageEnd?: { bg: string; drip: string };
}) {
  const { t, language, setLanguage } = useLanguage();
  // A product's address always carries the language on screen (?lang=), so a shared link opens in it.
  useLangInProductUrl();
  // Build a Box is offered only while a box size is priced (the one shared rule, packages/shared/src/lib/boxes.ts).
  const boxesSellable = useBoxesSellable();
  // Only changes the LABEL on one link. Nothing in the header is gated on it, and `loading` shows
  // the signed-out label rather than a spinner — a nav link that flickers is worse than one that
  // settles a beat later.
  const { state: accountState } = useCustomerAuth();
  const { itemCount } = useCart();
  // The colour of the band directly above the footer, when the page ends on one (footerSeam.ts).
  const [footerSeam, setFooterSeam] = useState<Tone | null>(null);
  const location = useLocation();
  const publicSettings = usePublicSettings();
  // Sign-in is HIDDEN while the API has no way to deliver a one-time code (lib/useAccountsAvailable.ts).
  // Someone already signed in keeps their link: hiding the way IN must never log anyone OUT.
  const accountsAvailable = useAccountsAvailable();
  const showAccountLink = accountsAvailable === 'available' || accountState.status === 'signed-in';
  const [menuOpen, setMenuOpen] = useState(false);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  // Reaction when adding to cart: bump the header's cart badge whenever
  // itemCount goes up, regardless of which page triggered the add — the
  // cart store is shared context, so this works without any extra
  // plumbing from ProductDetailPage/BoxBuilderPage. Only reacts to an
  // increase (not a removal on CartPage), and reuses the same
  // `animate-fokak-bump` class/duration as the box-builder stepper.
  const prevItemCountRef = useRef(itemCount);
  const [justBumped, setJustBumped] = useState(false);
  useEffect(() => {
    if (itemCount > prevItemCountRef.current) {
      setJustBumped(true);
      const timeout = window.setTimeout(() => setJustBumped(false), 220);
      prevItemCountRef.current = itemCount;
      return () => window.clearTimeout(timeout);
    }
    prevItemCountRef.current = itemCount;
  }, [itemCount]);

  // Close the mobile menu on navigation and on Escape — a menu that stays
  // open after a link is clicked, or that can't be dismissed from the
  // keyboard, is a real usability/accessibility gap on a small screen.
  useEffect(() => setMenuOpen(false), [location.pathname]);
  // React Router's client-side navigation doesn't reset scroll position on
  // its own (unlike a real page load) — without this, clicking a link low
  // on a long, scrolled page (e.g. a product tile near the bottom of the
  // catalog) opens the next page still scrolled to that same pixel
  // position instead of at the top.
  // NOT for the quick view (2026-11-29): opening a product over the menu, and closing it again, change the path but
  // leave the menu exactly where it was underneath.
  // The brand cursor is the storefront's (styles/index.css "THE BRAND CURSOR"): on while a storefront page is mounted.
  useEffect(() => {
    document.documentElement.classList.add('brand-cursor');
    return () => document.documentElement.classList.remove('brand-cursor');
  }, []);
  const lastState = useRef<unknown>(location.state);
  useEffect(() => {
    const quickViewMove = isQuickView(location.state) || isQuickView(lastState.current);
    lastState.current = location.state;
    if (!quickViewMove) window.scrollTo(0, 0);
  }, [location.pathname]);

  // THE HEADER'S REAL HEIGHT, as `--header-h` on <html> (2026-10-23). Every section's scroll margin is built from it
  // (`.scroll-mt-header`), so a chip tap lands the section just below the header rather than under it — the old
  // hard-coded 64px landed it 4px under the 68px phone header and 16px under the 80px desktop one. styles/index.css
  // gives the same two values for the first paint. The category row hangs below the header (absolute), so it is not
  // part of this box; sections on the menu add it themselves (`--catnav-h`).
  const headerRef = useRef<HTMLElement>(null);
  // Yellow, or purple where the page opens on yellow — decided by the page's top section, per page (lib/navTone.ts).
  const mainRef = useRef<HTMLElement>(null);
  const navTone = useNavTone(mainRef, location.pathname);
  const tone = NAV_TONE_CLASS[navTone];
  useEffect(() => {
    const header = headerRef.current;
    if (!header || typeof ResizeObserver === 'undefined') return undefined;
    const publish = () => document.documentElement.style.setProperty('--header-h', `${header.offsetHeight}px`);
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(header);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!menuOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setMenuOpen(false);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [menuOpen]);
  // Full-screen overlay: lock background scroll while it's open, move focus
  // into it (to the close button) so keyboard/screen-reader users land
  // somewhere sensible, and return focus to the hamburger button that
  // opened it once it closes — guarded by hasOpenedRef so this doesn't
  // steal focus to the hamburger button on the page's very first render,
  // only after the menu has actually been opened and closed once.
  const hasOpenedRef = useRef(false);
  // Set by handleMobileNavClick (below) when the tapped link is the current
  // route — a same-route tap fires no navigation at all, so location.pathname
  // never changes and the effect above never runs; the drawer used to just
  // sit there. The actual scroll happens in the effect below, once body
  // overflow is back to normal, rather than synchronously in the click
  // handler, since body scroll is still locked at that point.
  const scrollToTopOnCloseRef = useRef(false);
  useEffect(() => {
    if (menuOpen) {
      hasOpenedRef.current = true;
      document.body.style.overflow = 'hidden';
      closeButtonRef.current?.focus();
    } else {
      document.body.style.overflow = '';
      if (hasOpenedRef.current) menuButtonRef.current?.focus();
      if (scrollToTopOnCloseRef.current) {
        scrollToTopOnCloseRef.current = false;
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [menuOpen]);

  function handleMobileNavClick(to: string) {
    if (to === location.pathname) scrollToTopOnCloseRef.current = true;
    setMenuOpen(false);
  }

  // THE CURRENT PAGE IS VISIBLE IN THE NAV (owner, 2026-11-30: "On Track Order, the Track Order nav item should be
  // visibly current"). Every item, every page, both languages, desktop and phone menu: the current one is a filled pill
  // in the bar's OTHER colour (yellow words on purple on the yellow bar, purple on yellow on the purple bar — 8.13:1 both
  // ways), and `aria-current="page"`. On the phone menu (purple) it is a yellow pill with purple words. A page's own
  // sub-pages count: an order's tracking page is Track Order, a product page is the Menu.
  const isCurrent = (to: string) => {
    const path = location.pathname;
    if (to === '/#menu') return path === '/' || path.startsWith('/products/');
    if (to === '/orders/lookup') return path.startsWith('/orders');
    if (to === '/account') return path.startsWith('/account');
    return path === to || path.startsWith(`${to}/`);
  };
  // NOT ON THE MENU ITSELF — FROM lg ONLY (owner, 2026-12-02, narrowed 2026-12-04): on the landing page (and a product's
  // URL, the same menu with a product open over it) the ring of coins is the way into the menu from 1024px, so the bar's
  // MENU is hidden there (`lg:hidden`). BELOW lg the coins are not drawn — nothing else leads to the menu — so MENU
  // stays: in the phone drawer always, and in the bar from 768 to 1023. Every other page keeps it first at every width.
  const onMenuPage = isCurrent('/#menu');
  const navLinkClass = (to: string) =>
    isCurrent(to)
      ? `${NAV_LINK_BASE} ${navTone === 'yellow' ? 'bg-fokak-purple text-fokak-yellow' : 'bg-fokak-yellow text-fokak-purple'}`
      : NAV_LINK_CLASS[navTone];
  // The current item's label wears the OTHER tone's hover fill, or the fill would paint the pill's own colour over it.
  const labelTone = (to: string): NavTone => (isCurrent(to) ? (navTone === 'yellow' ? 'purple' : 'yellow') : navTone);
  const mobileNavLinkClass = (to: string) =>
    isCurrent(to) ? `${MOBILE_NAV_LINK_CLASS} rounded-full bg-fokak-yellow px-6 py-1 !text-fokak-purple` : MOBILE_NAV_LINK_CLASS;

  const navLinks = (
    <>
      {/* MENU FIRST, ON EVERY PAGE BUT THE MENU ITSELF (owner, 2026-11-30; 2026-12-02): a way back to the products from
          anywhere — deep in Build a Box included. It goes to the menu itself (/#menu: the category heading, CatalogPage
          lands it); the logo still goes to the top of /. */}
      <Link
        to="/#menu"
        data-nav-menu
        aria-current={onMenuPage ? 'page' : undefined}
        className={`${navLinkClass('/#menu')}${onMenuPage ? ' lg:hidden' : ''}`}
      >
        <NavLabel tone={labelTone('/#menu')}>{t('nav.menu')}</NavLabel>
      </Link>
      {boxesSellable && (
        <Link to="/build-a-box" aria-current={isCurrent('/build-a-box') ? 'page' : undefined} className={navLinkClass('/build-a-box')}>
          <NavLabel tone={labelTone('/build-a-box')}>{t('nav.boxBuilder')}</NavLabel>
        </Link>
      )}
      <Link to="/orders/lookup" aria-current={isCurrent('/orders/lookup') ? 'page' : undefined} className={navLinkClass('/orders/lookup')}>
        <NavLabel tone={labelTone('/orders/lookup')}>{t('nav.orderLookup')}</NavLabel>
      </Link>
      {/* About and Contact come AFTER Build a Box and Track Order. The
          first two are the ordering journey — the reason someone is on the
          site — and the informational pages should not sit in front of
          them. */}
      <Link to="/about" aria-current={isCurrent('/about') ? 'page' : undefined} className={navLinkClass('/about')}>
        <NavLabel tone={labelTone('/about')}>{t('nav.about')}</NavLabel>
      </Link>
      <Link to="/contact" aria-current={isCurrent('/contact') ? 'page' : undefined} className={navLinkClass('/contact')}>
        <NavLabel tone={labelTone('/contact')}>{t('nav.contact')}</NavLabel>
      </Link>
      {/* LAST, deliberately. An account is optional and adds nothing to buying, so it must not sit
          in front of the ordering journey. It is also the same link whether or not anyone is signed
          in: /account offers the way in rather than redirecting, so the header never has to know. */}
      {showAccountLink && (
        <Link to="/account" aria-current={isCurrent('/account') ? 'page' : undefined} className={navLinkClass('/account')}>
          <NavLabel tone={labelTone('/account')}>{accountState.status === 'signed-in' ? t('account.navLabel') : t('account.signIn.title')}</NavLabel>
        </Link>
      )}
    </>
  );

  return (
    <FooterSeamContext.Provider value={setFooterSeam}>
    <div className="flex min-h-screen flex-col bg-fokak-cream">
      <a
        href="#main-content"
        className="sr-only focus-visible:not-sr-only focus-visible:fixed focus-visible:start-4 focus-visible:top-4 focus-visible:z-50 focus-visible:rounded-full focus-visible:bg-fokak-yellow focus-visible:px-4 focus-visible:py-2 focus-visible:text-sm focus-visible:font-bold focus-visible:text-fokak-purple"
      >
        {t('a11y.skipToContent')}
      </a>

      {/* Full-bleed colour block, not a tinted cream bar — see the project's design notes §8's
          "colour blocking" requirement. YELLOW since 2026-11-26 (the designer's mock; it was purple): the badge,
          purple links centred, then the red smiley, the cart and the language switch. From `md` it is a three-column
          grid so the links sit in the true centre of the bar whatever the two ends measure.
          PER PAGE, YELLOW OR PURPLE (owner, 2026-11-28; lib/navTone.ts): where the page opens on yellow the bar goes
          purple — a yellow bar on a yellow section read as one block, and the 2px rule alone was not enough. Decided by
          the page's top section, never by route and never by scroll position. The 2px rule stays, in the other colour
          (purple under the yellow bar, yellow under the purple one). */}
      <header ref={headerRef} data-nav-tone={navTone} className={`sticky top-0 z-40 border-b-2 ${tone.bar}`}>
        {/* SCALE (2026-11-28): wider than the page column (max-w-6xl, was 5xl) so the links are not squeezed at 1024–1440,
            and more air top and bottom from lg (py-4, was py-3) — the bar read cramped against the hero. */}
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-3 md:grid md:grid-cols-[1fr_auto_1fr] lg:px-6 lg:py-4">
          <div className="flex items-center gap-3">
            <button
              ref={menuButtonRef}
              type="button"
              onClick={() => setMenuOpen((open) => !open)}
              aria-expanded={menuOpen}
              aria-controls="mobile-nav"
              aria-label={menuOpen ? t('nav.closeMenu') : t('nav.openMenu')}
              className={`rounded-full p-2 md:hidden ${tone.icon}`}
            >
              <IconMenu className="h-6 w-6" />
            </button>
            {/* THE LOCKUP IS THE SAME IN BOTH LANGUAGES (owner, 2026-11-28): one coin, nothing beside it — the Arabic
                wordmark is gone. The coin inverts with the bar from the same per-page rule (components/ui/BrandCoin.tsx). */}
            <Link to="/" aria-label={t('app.name')} className="hover-grow flex items-center rounded-full" data-home-lockup>
              <BrandCoin language={language} tone={navTone} className="h-11 w-11 sm:h-14 sm:w-14 lg:h-16 lg:w-16" />
            </Link>
          </div>

          <nav className="hidden items-center gap-0.5 md:flex lg:gap-1.5">{navLinks}</nav>

          <div className="flex items-center gap-1.5 sm:gap-2 md:justify-self-end">
            <BrandSmiley className="h-8 w-8 sm:h-9 sm:w-9" />
            <Link
              to="/cart"
              data-cart-link
              aria-label={itemCount > 0 ? t('nav.cartWithCount').replace('{count}', String(itemCount)) : t('nav.cart')}
              aria-current={isCurrent('/cart') ? 'page' : undefined}
              // Current on the cart page too: the icon in a filled circle of the bar's other colour.
              className={`relative rounded-full p-2 ${isCurrent('/cart') ? (navTone === 'yellow' ? 'bg-fokak-purple text-fokak-yellow' : 'bg-fokak-yellow text-fokak-purple') : tone.icon}`}
            >
              <IconCart className="h-6 w-6" />
              {itemCount > 0 && (
                <span
                  aria-hidden="true"
                  className={`absolute -end-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] font-extrabold ${tone.count} ${
                    justBumped ? 'animate-fokak-bump' : ''
                  }`}
                >
                  {itemCount}
                </span>
              )}
            </Link>
            <button
              type="button"
              onClick={() => setLanguage(language === 'ar' ? 'en' : 'ar')}
              // The label is the OTHER language's own name, so it is marked as that language (a screen reader says it
              // properly) and never machine-translated: a browser translating the page must not turn العربية into
              // "Arbia" (owner, 2026-11-28).
              lang={language === 'ar' ? 'en' : 'ar'}
              translate="no"
              className={`whitespace-nowrap rounded-full border-2 px-3 py-1.5 text-xs font-bold lg:px-3.5 lg:text-sm ${tone.toggle}`}
            >
              {t('language.toggle')}
            </button>
          </div>
        </div>
      </header>

      {/* Full-screen takeover, not a thin strip under the header — solid
          brand colour, oversized links, room to breathe. */}
      {menuOpen && (
        <div
          id="mobile-nav"
          className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-fokak-purple md:hidden"
        >
          <Blob variant="a" className="pointer-events-none absolute -end-16 -top-20 h-64 w-64 text-fokak-yellow/25" />
          <Blob variant="b" className="pointer-events-none absolute -bottom-24 -start-20 h-56 w-56 text-fokak-orange/20" />

          <div className="relative flex items-center justify-between px-4 py-3">
            {/* The drawer is PURPLE, so its coin is the purple-bar coin: yellow, purple lettering. Same lockup in both
                languages. */}
            <Link
              to="/"
              aria-label={t('app.name')}
              className="flex items-center rounded-full"
              onClick={() => handleMobileNavClick('/')}
            >
              <BrandCoin language={language} tone="purple" className="h-11 w-11" />
            </Link>
            <button
              ref={closeButtonRef}
              type="button"
              onClick={() => setMenuOpen(false)}
              aria-label={t('nav.closeMenu')}
              className="rounded-full p-2 text-white hover:bg-white/15"
            >
              <IconClose className="h-7 w-7" />
            </button>
          </div>

          <nav className="relative flex flex-1 flex-col items-center justify-center gap-8 px-6 py-10 text-center">
            {/* MENU first here too (owner, 2026-11-30): to the menu itself, not the top of the page. ALWAYS here, on the
                menu page too (owner, 2026-12-04): below lg there are no coins, so nothing else leads to the menu. */}
            <Link to="/#menu" data-nav-menu aria-current={onMenuPage ? 'page' : undefined} className={mobileNavLinkClass('/#menu')} onClick={() => setMenuOpen(false)}>
              {t('nav.menu')}
            </Link>
            {boxesSellable && (
              <Link to="/build-a-box" aria-current={isCurrent('/build-a-box') ? 'page' : undefined} className={mobileNavLinkClass('/build-a-box')} onClick={() => handleMobileNavClick('/build-a-box')}>
                {t('nav.boxBuilder')}
              </Link>
            )}
            <Link to="/cart" aria-current={isCurrent('/cart') ? 'page' : undefined} className={mobileNavLinkClass('/cart')} onClick={() => handleMobileNavClick('/cart')}>
              {t('nav.cart')}
              {itemCount > 0 && (
                <span
                  aria-hidden="true"
                  className={`ms-3 inline-flex h-8 min-w-8 items-center justify-center rounded-full bg-fokak-yellow px-2 align-middle text-lg text-fokak-purple ${
                    justBumped ? 'animate-fokak-bump' : ''
                  }`}
                >
                  {itemCount}
                </span>
              )}
            </Link>
            <Link to="/orders/lookup" aria-current={isCurrent('/orders/lookup') ? 'page' : undefined} className={mobileNavLinkClass('/orders/lookup')} onClick={() => handleMobileNavClick('/orders/lookup')}>
              {t('nav.orderLookup')}
            </Link>
            <Link to="/about" aria-current={isCurrent('/about') ? 'page' : undefined} className={mobileNavLinkClass('/about')} onClick={() => handleMobileNavClick('/about')}>
              {t('nav.about')}
            </Link>
            <Link to="/contact" aria-current={isCurrent('/contact') ? 'page' : undefined} className={mobileNavLinkClass('/contact')} onClick={() => handleMobileNavClick('/contact')}>
              {t('nav.contact')}
            </Link>
            {showAccountLink && (
              <Link to="/account" aria-current={isCurrent('/account') ? 'page' : undefined} className={mobileNavLinkClass('/account')} onClick={() => handleMobileNavClick('/account')}>
                {accountState.status === 'signed-in' ? t('account.navLabel') : t('account.signIn.title')}
              </Link>
            )}
          </nav>

          <div className="relative flex flex-col items-center gap-4 px-6 pb-10">
            <Smiley face="#FFD400" features="#471E87" className="h-9 w-9" />
            <button
              type="button"
              onClick={() => setLanguage(language === 'ar' ? 'en' : 'ar')}
              // The label is the OTHER language's own name, so it is marked as that language (a screen reader says it
              // properly) and never machine-translated: a browser translating the page must not turn العربية into
              // "Arbia" (owner, 2026-11-28).
              lang={language === 'ar' ? 'en' : 'ar'}
              translate="no"
              className="rounded-full border-2 border-white/40 px-4 py-2 text-sm font-bold text-white hover:border-white hover:bg-white/10"
            >
              {t('language.toggle')}
            </button>
          </div>
        </div>
      )}

      {/* MAIN IS ALWAYS CREAM (owner, 2026-11-29): a page's default background is what you would want to see if every
          section vanished. It used to be painted the colour of the band a page ENDS on (ink on the landing page,
          ~1440×3119, hidden behind the sections), so that on a page shorter than the screen the space the layout
          stretches to fill was the band's colour, not a strip of cream between the band and the footer's drip.
          That job is now the FILLER below: after the page's content, in the end band's colour, taking only the
          height left over — zero on a tall page, the rest of the screen on a short one. The cream backdrop scatter
          is for cream pages and stays off on a page that ends on a band. */}
      <main ref={mainRef} id="main-content" className="relative flex flex-1 flex-col bg-fokak-cream">
        {decor && !footerSeam && !pageEnd && <StorefrontBackdrop quiet={quietBackdrop} />}
        <div className="relative">{children}</div>
        {(footerSeam || pageEnd) && (
          <div aria-hidden="true" data-page-end-fill className={`flex-1 ${footerSeam ? TONE_STYLE[footerSeam].bg : pageEnd!.bg}`} />
        )}
        {/* The first-visit greeting. Gated on `score` for the same reason the score pill is: that
            flag means "this is an ordinary storefront page", and it is off on /checkout — the one
            page kept deliberately calm. It is never a wall (see WelcomeMascot). */}
        {score && <WelcomeMascot />}
        {/* The mascot buddy in the bottom-left corner, on every ordinary storefront page. */}
        {score && <MascotBuddy />}
      </main>

      {/* The COMPACT footer (owner, 2026-09-29, option A): one row on wide screens, a short stack on a phone —
          332 -> 124px at 1280, 308 -> 178px at 390. Navy for now; purple is a one-class flip the owner may make.
          ROOM FOR THE MASCOT BUDDY, which is fixed bottom-LEFT (physical) at every width: while it is on, the
          content is padded clear of it on the LEFT — physical, not inline-start, because the buddy does not
          mirror in Arabic — so its score bubble never touches the copyright line (it did in the mockup). On a
          phone the stack sits to its right; from `sm` the centred row is padded on both sides so it stays centred. */}
      <footer
        // NAVY, the floor (owner, 2026-11-30): the palette's dark colour — cream 13.57, yellow 11.01.
        className={`relative overflow-hidden bg-fokak-navy pb-[0.875rem] pt-[4.75rem] sm:pb-4 text-fokak-cream sm:pt-[5.5rem] ${
          score ? 'pl-[9rem] pr-4 text-start sm:px-[9rem] sm:text-center' : 'px-4 text-center'
        }`}
        data-footer
      >
        {/* The colour above DRIPS into the footer — the one seam that is always the same shape. */}
        <SectionWave
          flip
          className={`pointer-events-none absolute inset-x-0 top-0 w-full ${WAVE_HEIGHT} ${footerSeam ? TONE_STYLE[footerSeam].wave : (pageEnd?.drip ?? 'text-fokak-cream')}`}
        />
        <div
          className={`relative mx-auto flex max-w-5xl flex-col gap-y-1.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-center sm:gap-x-5 ${
            score ? 'items-start' : 'items-center'
          }`}
        >
          <p className="font-display text-2xl font-extrabold leading-tight tracking-tight text-fokak-yellow">{t('footer.tagline')}</p>
          <div className="flex items-center gap-3" aria-hidden="true">
            {FOOTER_STRIP.map((s, i) =>
              s.shape === 'smiley' ? (
                <Smiley key={i} face="#FDEBDB" features="#471E87" blink className="h-7 w-7 sm:h-8 sm:w-8" />
              ) : (
                <span key={i} className={`h-6 w-6 sm:h-7 sm:w-7 ${s.color}`}>
                  {s.shape === 'sparkle' && <Sparkle className="h-full w-full" />}
                  {s.shape === 'cross' && <Cross className="h-full w-full" />}
                  {s.shape === 'dots' && <DotCluster className="h-full w-full" />}
                </span>
              ),
            )}
          </div>
          {publicSettings.status === 'ready' && publicSettings.settings.whatsappNumber && (
            <a
              href={whatsappLink(publicSettings.settings.whatsappNumber)}
              target="_blank"
              rel="noopener noreferrer"
              className="link-pop inline-block text-sm font-bold text-fokak-yellow [--link-hover:#FDEBDB]"
            >
              {t('footer.whatsapp')}
            </a>
          )}
          {/* The four legal-page links are removed, not just left pointing
              at a route that no longer resolves — all four still serve
              placeholder "not reviewed" text (the project's design notes §9), so there is
              nothing here to link to yet. Restore alongside re-adding the
              routes in router.tsx once real copy exists. */}
          {/* (Its one other link, "My Cookie vs Brownie Score", went with that page on 2026-10-25.) */}
          <p className="text-sm latin:font-medium text-fokak-cream/60">
            © {new Date().getFullYear()} {t('app.name')}
          </p>
        </div>
      </footer>
    </div>
    </FooterSeamContext.Provider>
  );
}
