import { zoneFlatRateProvider } from './adapters/zoneFlatRate.js';
import type { ShippingProvider } from './provider.js';

const shippingProviders = {
  ZONE_FLAT_RATE: zoneFlatRateProvider,
} as const satisfies Record<'ZONE_FLAT_RATE', ShippingProvider>;

// Only one shipping method exists in V1 — no per-order selection field yet,
// so callers always ask for ZONE_FLAT_RATE. The registry still exists (not
// just a bare function call) so a second method later doesn't require
// touching every call site.
export function getShippingProvider(type: 'ZONE_FLAT_RATE'): ShippingProvider {
  return shippingProviders[type];
}
