import { z } from 'zod';

// THE DELIVERY PIN — maps stage 1 (owner, 2026-11-28). One place for every rule about a pin, read by the API (it
// validates) and the web app (the map's bounds and its starting view), so the two can never disagree.
//
// A PIN IS WHAT THE CUSTOMER PLACED: a point dropped with their own finger on the map. It is NEVER obtained from a
// geocoding API — none is called anywhere (owner: Egyptian addresses are informal and often will not geocode to a usable
// point, and storing a geocoded coordinate is "permanent geocoding" under Mapbox's terms, with no free tier). The typed
// address stays exactly as it is; the pin is ADDITIVE and OPTIONAL — an address with no pin is complete, and nothing a
// customer must do waits on one.
//
// WHERE A PIN IS OFFERED (owner, 2026-12-01 — supersedes "Giza only"): **if we deliver to a governorate, the customer
// can drop a pin in it.** Each governorate has its OWN box, stored with its delivery zone (`shipping_zones.pin_areas`,
// migration 0021, entered in Admin → Shipping zones) — never one global rectangle: Alexandria is 200 km from Cairo, and
// one box covering both would be mostly desert and mean nothing. A pin is valid only inside the box of the governorate
// the customer picked, checked by the same function in the browser and on the server.
//
// THE STORED BOX GOVERNS, FOR EVERY ZONE (owner, 2026-12-08 — supersedes "Giza's fallback"): a governorate is offered a
// pin exactly when the zone delivering it has a saved box for it. There is NO built-in box for any governorate, Giza
// included: adding a zone, or a governorate to a zone, needs a box typed in Admin → Shipping zones and no code change.
// A governorate with no saved box is offered no pin (the typed address is still complete).

export type PinArea = { west: number; south: number; east: number; north: number };
/** Per governorate, as stored on a zone: `{ "Cairo": {…}, "Giza": {…} }`. Keys spelled as the zone's governorates. */
export type PinAreas = Record<string, PinArea>;

/** Egypt, generously (24.6–37.0 E, 21.9–31.8 N): a box or a pin outside it is refused outright — a swapped or
 *  mistyped coordinate lands far outside it. */
export const EGYPT_BOUNDS: PinArea = { west: 24.6, south: 21.9, east: 37.0, north: 31.8 };

/** No governorate box may be wider or taller than this many degrees (~220 km). Real ones are about 1 degree. */
export const MAX_PIN_AREA_SPAN = 2;

/** Five decimals of a degree is ~1.1 m here — finer than a finger on a map, and what the columns store (numeric(7,5)). */
export const PIN_DECIMALS = 5;

export type Pin = { latitude: number; longitude: number };

export function roundCoordinate(value: number): number {
  const factor = 10 ** PIN_DECIMALS;
  return Math.round(value * factor) / factor;
}

export function inPinArea(pin: Pin, area: PinArea): boolean {
  return pin.latitude >= area.south && pin.latitude <= area.north && pin.longitude >= area.west && pin.longitude <= area.east;
}

const norm = (governorate: string | null | undefined) => (governorate ?? '').trim().toLowerCase();

/** What a zone contributes to the rule: which governorates it delivers to, and their boxes. */
export type PinZone = { governorates: readonly string[]; pinAreas?: PinAreas | null };

/**
 * THE RULE, in one place: the box a pin for this governorate must fall in, or null when no pin is offered there.
 * A governorate's box comes from the zone that delivers to it, and from nowhere else: no saved box → null.
 * Matched as the zones spell them, case and outer spaces ignored (the same way checkout resolves a zone).
 */
export function pinAreaFor(governorate: string | null | undefined, zones: readonly PinZone[]): PinArea | null {
  const wanted = norm(governorate);
  if (!wanted) return null;
  for (const zone of zones) {
    if (!zone.governorates.some((g) => norm(g) === wanted)) continue;
    const key = Object.keys(zone.pinAreas ?? {}).find((k) => norm(k) === wanted);
    if (key) return zone.pinAreas![key]!;
  }
  return null;
}

/** Is a pin on offer for this governorate, given the zones we deliver to? */
export function pinOffered(governorate: string | null | undefined, zones: readonly PinZone[]): boolean {
  return pinAreaFor(governorate, zones) !== null;
}

/** Where the map opens for an area: on its middle, zoomed to show the whole of it. */
export function mapStartFor(area: PinArea): { latitude: number; longitude: number; zoom: number } {
  const span = Math.max(area.east - area.west, (area.north - area.south) * 1.2, 0.05);
  const zoom = Math.min(12, Math.max(8, Math.round(Math.log2(360 / span))));
  return { latitude: (area.south + area.north) / 2, longitude: (area.west + area.east) / 2, zoom };
}

/** A pin on the wire: two finite numbers INSIDE EGYPT, rounded to what is stored. Whether it is inside the CHOSEN
 *  governorate's box needs the zones, so the server checks that where it has them (orders and account addresses). */
export const pinSchema = z
  .object({
    latitude: z.number().finite(),
    longitude: z.number().finite(),
  })
  .strict()
  .refine((pin) => inPinArea(pin, EGYPT_BOUNDS), { message: 'The pin is outside Egypt' })
  .transform((pin) => ({ latitude: roundCoordinate(pin.latitude), longitude: roundCoordinate(pin.longitude) }));

/**
 * ONE GOVERNORATE'S BOX, as the admin enters it — hard to get wrong (owner, 2026-12-01): four finite numbers, every
 * edge inside Egypt, west < east, south < north, and no side longer than MAX_PIN_AREA_SPAN. Messages say which edge.
 */
export const pinAreaSchema = z
  .object({
    west: z.number().finite(),
    south: z.number().finite(),
    east: z.number().finite(),
    north: z.number().finite(),
  })
  .strict()
  .superRefine((area, ctx) => {
    const issue = (path: keyof PinArea, message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
    for (const edge of ['west', 'east'] as const) {
      if (area[edge] < EGYPT_BOUNDS.west || area[edge] > EGYPT_BOUNDS.east) issue(edge, `${edge} (longitude) must be inside Egypt: between ${EGYPT_BOUNDS.west} and ${EGYPT_BOUNDS.east}`);
    }
    for (const edge of ['south', 'north'] as const) {
      if (area[edge] < EGYPT_BOUNDS.south || area[edge] > EGYPT_BOUNDS.north) issue(edge, `${edge} (latitude) must be inside Egypt: between ${EGYPT_BOUNDS.south} and ${EGYPT_BOUNDS.north}`);
    }
    if (!(area.west < area.east)) issue('east', 'east must be greater than west');
    if (!(area.south < area.north)) issue('north', 'north must be greater than south');
    if (area.east - area.west > MAX_PIN_AREA_SPAN) issue('east', `the box is more than ${MAX_PIN_AREA_SPAN} degrees wide`);
    if (area.north - area.south > MAX_PIN_AREA_SPAN) issue('north', `the box is more than ${MAX_PIN_AREA_SPAN} degrees tall`);
  });

/** A zone's boxes, keyed by governorate. `null` = no boxes (the zone offers no pin). */
export const pinAreasSchema = z.record(z.string().trim().min(1), pinAreaSchema);

/**
 * KNOWN POINTS each box must contain (owner, 2026-12-01: "a transposed digit in a longitude is invisible until a
 * customer cannot drop a pin"). Checked live in Admin → Shipping zones as a box is typed, and by
 * `npm run pins:verify` against what the API actually serves. Approximate centres, WGS84.
 */
export const PIN_LANDMARKS: Record<string, readonly { name: string; latitude: number; longitude: number }[]> = {
  // Centres from OpenStreetMap, checked 2026-12-08 (owner's list: Heliopolis, Maadi, New Cairo, Madinaty, Shorouk;
  // Mohandessin, Dokki, Sheikh Zayed, 6th of October).
  Cairo: [
    { name: 'Downtown Cairo', latitude: 30.0444, longitude: 31.2357 },
    { name: 'Heliopolis', latitude: 30.0911, longitude: 31.3225 },
    { name: 'Maadi', latitude: 29.9603, longitude: 31.2631 },
    { name: 'New Cairo', latitude: 30.0278, longitude: 31.4757 },
    { name: 'Madinaty', latitude: 30.0917, longitude: 31.6381 },
    { name: 'Shorouk', latitude: 30.1489, longitude: 31.6296 },
    { name: 'Nasr City', latitude: 30.0521, longitude: 31.3422 },
    { name: 'Helwan', latitude: 29.8500, longitude: 31.3333 },
  ],
  Giza: [
    { name: 'Mohandessin', latitude: 30.0580, longitude: 31.2015 },
    { name: 'Dokki', latitude: 30.0389, longitude: 31.2126 },
    { name: 'Sheikh Zayed', latitude: 30.0483, longitude: 30.9832 },
    { name: '6th of October', latitude: 29.9723, longitude: 30.9409 },
    { name: 'Pyramids / Haram', latitude: 29.9800, longitude: 31.1300 },
    { name: 'Hawamdeya', latitude: 29.8929, longitude: 31.2672 },
    { name: 'Warraq', latitude: 30.1130, longitude: 31.2287 },
  ],
  Alexandria: [
    { name: 'Central Alexandria (Raml Station)', latitude: 31.2010, longitude: 29.9010 },
    { name: 'Smouha', latitude: 31.2169, longitude: 29.9463 },
    { name: 'Montaza', latitude: 31.2876, longitude: 30.0182 },
    { name: 'Abu Qir', latitude: 31.3203, longitude: 30.0642 },
    { name: 'Agami', latitude: 31.1406, longitude: 29.7853 },
    { name: 'Borg El Arab', latitude: 30.8955, longitude: 29.5488 },
  ],
};

/** Each known point for this governorate, and whether the box contains it. Empty when no points are known for it. */
export function checkPinArea(governorate: string, area: PinArea): { name: string; inside: boolean }[] {
  const key = Object.keys(PIN_LANDMARKS).find((k) => norm(k) === norm(governorate));
  return (key ? PIN_LANDMARKS[key]! : []).map((point) => ({ name: point.name, inside: inPinArea(point, area) }));
}
