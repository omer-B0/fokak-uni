import type { Pin } from '@fokak/shared';

// MAPS STAGE 1 (owner, 2026-11-28): the customer's delivery pin, drawn with Mapbox GL JS.
//
// THE TOKEN is Mapbox's PUBLIC token (pk.…), from `VITE_MAPBOX_TOKEN`. Like every VITE_ value it is INLINED AT BUILD
// TIME — set it on Cloudflare Pages and REBUILD; setting it without a rebuild changes nothing. It is public by design
// (it ships in the page); restrict it in the Mapbox account to fokak.net. Read at CALL time, not at module load, so a
// build without it (local dev, a fresh clone) simply shows "map unavailable" and nothing breaks.
//
// NO GEOCODING. Nothing here turns text into a coordinate or a coordinate into text: the pin is where the customer put
// it (owner: Egyptian addresses are informal, and a stored geocoded point is billable "permanent geocoding").
export function mapboxToken(): string | null {
  const token = import.meta.env.VITE_MAPBOX_TOKEN;
  return typeof token === 'string' && token.trim() ? token.trim() : null;
}

/**
 * Mapbox Standard, the default style of GL JS v3: clean, and its labels follow the map's `language` (Arabic on the Arabic
 * site). A BRANDED style (the FOKAK palette on roads, water and land) would be a Mapbox Studio style made in the owner's
 * Mapbox account and published; its `mapbox://styles/<account>/<id>` URL would replace this one. Not done in stage 1.
 */
export const MAP_STYLE = 'mapbox://styles/mapbox/standard';

/** A link that opens the pin in Google Maps — for the admin, to hand a driver. A link only: no API is called. */
export function googleMapsLink(pin: Pin): string {
  return `https://www.google.com/maps/search/?api=1&query=${pin.latitude},${pin.longitude}`;
}
