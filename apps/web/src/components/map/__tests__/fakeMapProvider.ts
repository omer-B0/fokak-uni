import type { LngLat, MapHandle, MapMarkerHandle, MapOptions, MapProvider } from '../provider';

// A FAKE MAP for the tests (maps stage 1, 2026-11-30): it implements the provider seam (provider.ts) in memory — no token,
// no tiles, no WebGL, no network. Each map it creates is recorded, and the test drives it: `fire('load')`, `tap(at)`,
// `drag(to)`, and reads back what LocationMap asked of it (centre, language, the pin).
export type FakeMarker = MapMarkerHandle & { element: HTMLElement; at: LngLat; draggable: boolean; removed: boolean; drag(to: LngLat): void };
export type FakeMap = MapHandle & {
  options: MapOptions;
  centre: LngLat;
  language: string;
  styleLoaded: boolean;
  removed: boolean;
  markers: FakeMarker[];
  fire(event: 'load' | 'error', detail?: { message?: string }): void;
  tap(at: LngLat): void;
};

export function fakeMapProvider({ available = true, loadTimeoutMs }: { available?: boolean; loadTimeoutMs?: number } = {}) {
  const maps: FakeMap[] = [];
  const provider: MapProvider = {
    available: () => available,
    ...(loadTimeoutMs !== undefined ? { loadTimeoutMs } : {}),
    async create(options) {
      const listeners: Record<string, ((detail?: { message?: string }) => void)[]> = { load: [], error: [] };
      const clicks: ((at: LngLat) => void)[] = [];
      const map: FakeMap = {
        options,
        centre: options.center,
        language: options.language,
        styleLoaded: false,
        removed: false,
        markers: [],
        on: (event, listener) => void listeners[event]!.push(listener),
        onClick: (listener) => void clicks.push(listener),
        isStyleLoaded: () => map.styleLoaded,
        setCenter: (at) => void (map.centre = at),
        setLanguage: (language) => void (map.language = language),
        addMarker(element, at, draggable) {
          const dragEnds: (() => void)[] = [];
          const marker: FakeMarker = {
            element,
            at,
            draggable,
            removed: false,
            setLngLat: (next) => void (marker.at = next),
            getLngLat: () => marker.at,
            onDragEnd: (listener) => void dragEnds.push(listener),
            remove: () => void (marker.removed = true),
            drag(to) {
              marker.at = to;
              dragEnds.forEach((listener) => listener());
            },
          };
          map.markers.push(marker);
          return marker;
        },
        remove: () => void (map.removed = true),
        fire(event, detail) {
          if (event === 'load') map.styleLoaded = true;
          listeners[event]!.forEach((listener) => listener(detail));
        },
        tap: (at) => clicks.forEach((listener) => listener(at)),
      };
      maps.push(map);
      return map;
    },
  };
  return { provider, maps };
}
