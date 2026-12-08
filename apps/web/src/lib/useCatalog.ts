import { useCallback, useEffect, useState } from 'react';
import type { BoxSizeSummary, ProductSummary } from '@fokak/shared';
import { apiGet } from './apiClient';

export type CatalogState =
  | { status: 'loading'; retry: () => void }
  | { status: 'error'; retry: () => void }
  | { status: 'ready'; products: ProductSummary[]; boxSizes: BoxSizeSummary[]; retry: () => void };

// Shared by every page that needs to display or edit box/product names —
// cart, checkout, and the box builder all need the same product/box-size
// data, so it's fetched once from here instead of three separate copies.
// `retry` re-runs the fetch (a plain counter bump re-triggers the effect
// below) — added so a page like BoxBuilderPage can offer a real retry
// button on catalog-load failure instead of a dead-end error.
export function useCatalog(): CatalogState {
  const [status, setStatus] = useState<'loading' | 'error' | 'ready'>('loading');
  const [data, setData] = useState<{ products: ProductSummary[]; boxSizes: BoxSizeSummary[] } | null>(null);
  const [attempt, setAttempt] = useState(0);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    Promise.all([
      apiGet<{ items: ProductSummary[] }>('/products'),
      apiGet<{ items: BoxSizeSummary[] }>('/boxes'),
    ])
      .then(([productsRes, boxesRes]) => {
        if (!cancelled) {
          setData({ products: productsRes.items, boxSizes: boxesRes.items });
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

  if (status === 'ready' && data) {
    return { status: 'ready', products: data.products, boxSizes: data.boxSizes, retry };
  }
  return { status: status === 'ready' ? 'loading' : status, retry };
}
