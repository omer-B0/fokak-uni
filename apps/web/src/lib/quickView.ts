// THE QUICK VIEW'S URL (owner, 2026-11-29): opening a product from the menu goes to that product's REAL URL
// (/products/:slug) — shareable, and "back" closes it — but carries this state, so the menu stays where it was underneath
// and the product comes forward over it. Arriving at the same URL any other way has no such state: the menu then opens
// at the product's own category with its quick view already open (CatalogPage). There is no separate product page.
export type QuickViewState = { quickView: true; fromSearch: string; fromHash: string };

export function isQuickView(state: unknown): state is QuickViewState {
  return typeof state === 'object' && state !== null && (state as { quickView?: unknown }).quickView === true;
}
