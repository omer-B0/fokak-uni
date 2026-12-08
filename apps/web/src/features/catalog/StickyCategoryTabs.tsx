import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { useLanguage } from '../../i18n/provider';
import { categoryHref, type MenuCategory } from '../../lib/menuCategories';
import { categoryName } from './CategorySelector';
import { goToCategory, isPlainClick } from './categoryFlight';

// "YOU ARE IN THE MENU" (owner, 2026-11-30): once the menu section reaches the top of the screen, a slim bar PINS directly
// under the nav with every category — the main four first, then the add-ons — the current one unmistakably ACTIVE (a
// raised TEAL sticker, navy words: 4.68:1 — more teal, 2026-11-30). It says you are in the menu, which category, and lets you jump without
// scrolling. It unpins (slides away) when you scroll back into the hero. Reduced motion: it appears and goes, no slide.
//
// TAB_BAR_HEIGHT is published as --catnav-h while the menu page is mounted, so the menu's arrival point (#menu's scroll
// margin) clears the bar as well as the nav: the heading is never hidden under it.
//
// Rendered into <body> (a portal): it is fixed page chrome like the header, not a strip of the page — inside <main> it
// would sit between the bands (the browser audit's seam rule).
export const TAB_BAR_HEIGHT = 62; // 56 until 2026-11-30: the padded capsule (6 + 55px) needs 61
/**
 * THE BAR'S TREATMENT — THE OWNER CHOOSES (2026-11-30: "it looks lazy… show me two or three treatments rather than
 * picking one yourself"). All three are centred, and none has a full-width ruled line (styles/index.css "THE STICKY
 * CATEGORY TABS"):
 *   'capsule' — no bar: the tabs sit in a floating white capsule with a soft navy shadow, centred under the nav.
 *   'pills'   — a cream bar lifted by a soft navy shadow; every tab is a pill, the inactive ones outlined in purple.
 *   'band'    — a purple band; inactive tabs in cream words, the current one a YELLOW sticker.
 * 'capsule' ships until the owner picks; changing it is this one line.
 */
export type TabStyle = 'capsule' | 'pills' | 'band';
export const TAB_STYLE: TabStyle = 'capsule';
const ADDONS = ['sauces', 'drinks'];

/** The tab order: everything that is not an add-on, in menu order, then the add-ons (drinks before sauces, as asked). */
export function tabOrder(categories: readonly MenuCategory[]): MenuCategory[] {
  const mains = categories.filter((category) => !ADDONS.includes(category.slug));
  const addons = ['drinks', 'sauces'].map((slug) => categories.find((category) => category.slug === slug)).filter((c): c is MenuCategory => Boolean(c));
  return [...mains, ...addons];
}

export default function StickyCategoryTabs({ categories, selected }: { categories: readonly MenuCategory[]; selected: string }) {
  const { t, language } = useLanguage();
  const navigate = useNavigate();
  const [pinned, setPinned] = useState(false);

  useEffect(() => {
    const html = document.documentElement;
    html.style.setProperty('--catnav-h', `${TAB_BAR_HEIGHT}px`);
    let frame = 0;
    const check = () => {
      frame = 0;
      const section = document.querySelector('[data-menu-section]');
      const header = document.querySelector('header');
      if (!section || !header) return setPinned(false);
      const top = header.getBoundingClientRect().bottom;
      const box = section.getBoundingClientRect();
      // Pinned once the menu section reaches the bar's own place under the nav (arriving at #menu leaves exactly that
      // room above the heading), and while it is still on screen beneath the bar.
      setPinned(box.top <= top + TAB_BAR_HEIGHT + 1 && box.bottom > top + TAB_BAR_HEIGHT);
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(check);
    };
    check();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (frame) window.cancelAnimationFrame(frame);
      html.style.removeProperty('--catnav-h');
    };
  }, []);

  // The CURRENT tab is always in view (2026-11-30): on a phone the row scrolls inside the capsule, and picking Sauces
  // or Drinks left the filled pill off-screen. Scrolls only the row (block: 'nearest' leaves the page where it is).
  useEffect(() => {
    const tab = document.querySelector<HTMLElement>(`[data-category-tab="${CSS.escape(selected)}"]`);
    tab?.scrollIntoView?.({ block: 'nearest', inline: 'center' });
  }, [selected, pinned]);

  return createPortal(
    <nav
      aria-label={t('catalog.selector.label')}
      data-category-tabs
      data-pinned={pinned || undefined}
      data-tab-style={TAB_STYLE}
      aria-hidden={!pinned || undefined}
      className="category-tabs fixed inset-x-0 z-30"
      style={{ top: 'var(--header-h)', height: TAB_BAR_HEIGHT }}
    >
      {/* CENTRED (owner, 2026-11-30). `safe center`: centred while it fits, start-aligned (still scrollable) when not. */}
      <ul className="category-tabs-list mx-auto flex max-w-full items-center gap-1.5 overflow-x-auto px-3 [-ms-overflow-style:none] [justify-content:safe_center] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {tabOrder(categories).map((category) => {
          const active = category.slug === selected;
          return (
            <li key={category.slug} className="shrink-0">
              <Link
                to={`${categoryHref(category.slug)}#menu`}
                tabIndex={pinned ? undefined : -1}
                aria-current={active ? 'true' : undefined}
                data-category-tab={category.slug}
                onClick={(event) => {
                  if (!isPlainClick(event)) return;
                  event.preventDefault();
                  goToCategory(navigate, category.slug, null);
                }}
                data-active={active || undefined}
                className={`category-tab text-lift inline-flex min-h-[2.5rem] items-center whitespace-nowrap rounded-[10px] border-[2.5px] px-3.5 text-sm font-extrabold uppercase ${
                  active
                    ? 'border-fokak-purple bg-fokak-teal text-fokak-navy shadow-[3px_3px_0_#241F3A] rtl:shadow-[-3px_3px_0_#241F3A]'
                    : 'border-transparent text-fokak-purple'
                }`}
              >
                {categoryName(category, t('catalog.more'), language)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>,
    document.body,
  );
}
