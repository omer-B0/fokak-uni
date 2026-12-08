// ORGANIZED RANDOMNESS (owner, 2026-11-28; pushed 2026-11-29): each card in a grid carries a tilt, between −3° and +3°, DERIVED FROM
// ITS ID — the same card tilts the same way on every load, on every device, forever. Never Math.random, never the
// card's position (a filter or a new product would re-tilt its neighbours): a card that moves between renders is a bug,
// not personality. One of eight steps, none of them zero, so every card is visibly hand-placed.
// PUSHED (owner, 2026-11-29: "too timid"): −3°…+3°, was −2°…+2°.
export const TILT_STEPS = [-3, -2.25, -1.5, -0.75, 0.75, 1.5, 2.25, 3] as const;

/** FNV-1a: a small, stable string hash (the same everywhere JavaScript runs). */
function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  return h;
}

/** The card's tilt in degrees, from its stable key (a product id; a fixed string for a card that has none). */
export function cardTilt(key: string): number {
  return TILT_STEPS[hash(key) % TILT_STEPS.length]!;
}

/** Its own vertical displacement (px), on top of its column's drop — from the id too, with a different salt so it does
 *  not simply follow the tilt (2026-11-29: larger and more varied offsets, so cards clearly sit over the shapes). */
export const OFFSET_STEPS = [-24, 0, 24, 48] as const; // was −12…32 (2026-11-29: "too polite")
export function cardOffset(key: string): number {
  return OFFSET_STEPS[hash(`offset:${key}`) % OFFSET_STEPS.length]!;
}
