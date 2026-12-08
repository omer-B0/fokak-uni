import type { Team } from '../stores/team';

// WHICH MASCOT APPEARS WHERE — deterministic, never random (owner, 2026-09-27: "About always greets me
// with Cookie. Alternate Cookie and Brownie across pages and placements").
//
// Every page has a PRIMARY character, and the floating buddy is always the OTHER one, so both
// characters are on every page that has a buddy. Known pages are listed so the cast is balanced
// rather than whatever a hash happens to give; anything else falls back to a stable hash of the path,
// so an unlisted page still gets the same character on every visit.
//
// Deliberate exceptions, not handled here: the catalog's perches (Cookie on the Cookies plate,
// Brownie on the Brownies one) and anything showing the visitor's OWN chosen team.
export type Cast = Team;

const PRIMARY: Record<string, Cast> = {
  '/': 'cookie',
  '/about': 'brownie',
  '/contact': 'cookie',
  '/build-a-box': 'brownie',
  '/cart': 'cookie',
  '/orders/lookup': 'brownie',
  '/orders/track': 'brownie',
  '/account': 'brownie',
  '/account/sign-in': 'cookie',
};

function hash(text: string): number {
  // FNV-1a: tiny, stable across runs and browsers.
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/** The page's own character. */
export function primaryCast(pathname: string): Cast {
  const path = pathname.replace(/\/+$/, '') || '/';
  return PRIMARY[path] ?? (hash(path) % 2 === 0 ? 'cookie' : 'brownie');
}

/** The floating buddy: always the other character from the page's own. */
export function buddyCast(pathname: string): Cast {
  return primaryCast(pathname) === 'cookie' ? 'brownie' : 'cookie';
}
