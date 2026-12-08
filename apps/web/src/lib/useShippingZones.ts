import { useCallback, useEffect, useState } from 'react';
import type { PublicShippingZone } from '@fokak/shared';
import { apiGet } from './apiClient';

export type ShippingZonesState =
  | { status: 'loading'; retry: () => void }
  | { status: 'error'; retry: () => void }
  | { status: 'ready'; zones: PublicShippingZone[]; retry: () => void };

// Backs the checkout (and cart shipping-estimate) governorate <select> — the
// customer can only ever pick a governorate that resolves to a real zone,
// which is the primary UX half of the delivery-area guarantee (the server
// still rejects an unserviceable governorate as a backstop either way).
// `retry` re-runs the fetch (a plain counter bump re-triggers the effect
// below), same pattern as useCatalog's own retry — so a failed fetch isn't
// a dead end for the governorate field.
export function useShippingZones(): ShippingZonesState {
  const [status, setStatus] = useState<'loading' | 'error' | 'ready'>('loading');
  const [zones, setZones] = useState<PublicShippingZone[] | null>(null);
  const [attempt, setAttempt] = useState(0);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    apiGet<{ items: PublicShippingZone[] }>('/shipping-zones')
      .then((res) => {
        if (!cancelled) {
          setZones(res.items);
          setStatus('ready');
        }
      })
      .catch(() => {
        if (!cancelled) setStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  if (status === 'ready' && zones) {
    return { status: 'ready', zones, retry };
  }
  return { status: status === 'ready' ? 'loading' : status, retry };
}

export function flattenGovernorates(zones: PublicShippingZone[]): string[] {
  const set = new Set<string>();
  for (const zone of zones) {
    for (const governorate of zone.governorates) set.add(governorate);
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}
