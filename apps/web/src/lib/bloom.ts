// The checkout -> confirmation "bloom" needs to know where the customer pressed Place Order, but the
// confirmation page is reached through router state that already carries the order. So the origin
// travels separately, through sessionStorage, and is CONSUMED on read: that is what makes the bloom
// play exactly once per order — a refresh, a back-navigation or a second visit finds nothing to take.
const KEY = 'fokak.bloom';

export interface BloomOrigin {
  x: number;
  y: number;
}

/** Remember where the bloom should start (viewport pixels). Never throws: it is only decoration. */
export function armBloom(origin: BloomOrigin): void {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(origin));
  } catch {
    /* storage blocked: no bloom, nothing else affected */
  }
}

/** Take the armed origin, if any, clearing it. `null` when none, or when it is malformed. */
export function takeBloom(): BloomOrigin | null {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (raw === null) return null;
    window.sessionStorage.removeItem(KEY);
    const value = JSON.parse(raw) as Partial<BloomOrigin>;
    return Number.isFinite(value.x) && Number.isFinite(value.y) ? { x: value.x!, y: value.y! } : null;
  } catch {
    return null;
  }
}
