import type { NavigateFunction } from 'react-router-dom';
import { fly, waitFor } from '../../lib/flight';
import { categoryHref } from '../../lib/menuCategories';

// CHOOSING A CATEGORY, AS ONE MOVING OBJECT (owner, 2026-11-29): the chosen tile's photo lifts out, flies to the centre
// of the screen and grows, then settles onto that category's product card in the grid — the card showing the same photo
// when there is one, else the first. The ring (from lg) and the category row (below it, on a tap) both use it. It lands
// per the arrival rule: the section heading visible, the box card whole (`#menu`, ProductGrid). Reduced motion, or no
// animation support: the page simply changes and scrolls (lib/flight.ts).

/** The card in the grid the photo settles on: its photo matching the category's picture, else the first card's. */
export function landingCard(slug: string, photo: string | null): HTMLElement | null {
  const grid = document.querySelector<HTMLElement>(`[data-product-grid="${CSS.escape(slug)}"]`);
  if (!grid) return null;
  const medias = [...grid.querySelectorAll<HTMLElement>('[data-card-media]')];
  const same = photo ? medias.find((media) => media.querySelector('img')?.getAttribute('src') === photo) : undefined;
  return same ?? medias[0] ?? null;
}

/** Scroll the menu to its arrival point at once (the heading under the header; ProductGrid's scroll margin). */
export function landOnMenu() {
  document.getElementById('menu')?.scrollIntoView({ block: 'start', behavior: 'instant' as ScrollBehavior });
}

export function goToCategory(navigate: NavigateFunction, slug: string, from: HTMLElement | null) {
  const href = `${categoryHref(slug)}#menu`;
  const photo = from?.querySelector('img')?.getAttribute('src') ?? null;
  const update = async () => {
    navigate(href, { preventScrollReset: true });
    // Wait until the grid shows THIS category (a timer, not animation frames — see lib/flight.ts), then land.
    await waitFor(() => document.querySelector(`[data-product-grid="${CSS.escape(slug)}"]`));
    landOnMenu();
  };
  if (!from) {
    void update();
    return;
  }
  void fly({ name: 'fokak-photo', from, update, findTarget: () => landingCard(slug, photo), viaCentre: true, mode: 'box' });
}

/** A plain left click or tap (not a new-tab / modified click): the only kind the flight takes over. */
export function isPlainClick(event: { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }) {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}
