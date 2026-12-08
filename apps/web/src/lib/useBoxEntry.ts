import { useEffect, useState } from 'react';
import { boxesAreSellable, type BoxListResponse, type BoxSizeSummary } from '@fokak/shared';
import { apiGet } from './apiClient';

// The active box sizes, shared by everything that decides whether to OFFER Build a Box: the header
// link and the mobile nav (on every page), the mascot buddy's menu, and the catalog band. They all ask
// the same question through `boxesAreSellable` (packages/shared/src/lib/boxes.ts), and they share ONE
// in-flight request, refreshed only when it is more than a minute old.
//
// Supplementary: while loading, or if the request fails, this is `[]` and nothing offers a box — it
// must never put an error on a page, and a box that cannot be shown to be priced is not offered.
const FRESH_MS = 60_000;
let cached: { at: number; promise: Promise<BoxSizeSummary[]> } | null = null;

export function fetchBoxSizes(): Promise<BoxSizeSummary[]> {
  if (!cached || Date.now() - cached.at > FRESH_MS) {
    cached = {
      at: Date.now(),
      promise: apiGet<BoxListResponse>('/boxes')
        .then((data) => data.items)
        .catch(() => []),
    };
  }
  return cached.promise;
}

/** For tests: forget the shared response. */
export function resetBoxSizesCache() {
  cached = null;
}

export function useBoxSizes(): BoxSizeSummary[] {
  const [boxes, setBoxes] = useState<BoxSizeSummary[]>([]);
  useEffect(() => {
    let cancelled = false;
    void fetchBoxSizes().then((items) => {
      if (!cancelled) setBoxes(items);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return boxes;
}

/** Whether any entry point should offer Build a Box: at least one box size is priced. */
export function useBoxesSellable(): boolean {
  return boxesAreSellable(useBoxSizes());
}
