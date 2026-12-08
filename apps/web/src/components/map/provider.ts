import { createContext, useContext } from 'react';
import { mapboxProvider } from './mapboxProvider';

// THE MAP PROVIDER SEAM (maps stage 1, 2026-11-30): LocationMap draws through THIS interface, never through a map library
// directly. Mapbox GL JS is one implementation (mapboxProvider.ts, loaded lazily); the tests use a fake one
// (__tests__/fakeMapProvider.ts) — no token, no tiles, no network. Another provider (MapLibre, Google) would be one more
// implementation of these few methods, with no change to LocationMap, PinMiniMap, checkout or the account page.
//
// The interface is deliberately SMALL: only what stage 1 uses — a map you can centre, relabel and tap, and one pin.
export type LngLat = { lng: number; lat: number };

export interface MapMarkerHandle {
  setLngLat(at: LngLat): void;
  getLngLat(): LngLat;
  /** Called when the customer lets go of a dragged pin. */
  onDragEnd(listener: () => void): void;
  remove(): void;
}

export interface MapHandle {
  /** `load`: the map is drawn and usable. `error`: a style, tile or token failure (with a message when there is one). */
  on(event: 'load' | 'error', listener: (detail?: { message?: string }) => void): void;
  /** A tap or click on the map, at that point. */
  onClick(listener: (at: LngLat) => void): void;
  isStyleLoaded(): boolean;
  setCenter(at: LngLat): void;
  setLanguage(language: string): void;
  /** One pin, drawn with `element` (the brand teardrop), its TIP at `at`. */
  addMarker(element: HTMLElement, at: LngLat, draggable: boolean): MapMarkerHandle;
  remove(): void;
}

export interface MapOptions {
  container: HTMLElement;
  center: LngLat;
  zoom: number;
  /** Panning stays inside these: [south-west, north-east]. */
  bounds: [LngLat, LngLat];
  /** The site's language — the map's labels follow it. */
  language: string;
  interactive: boolean;
}

export interface MapProvider {
  /** Whether this provider can draw at all (Mapbox: only with a token). False → the caller's "map unavailable". */
  available(): boolean;
  create(options: MapOptions): Promise<MapHandle>;
  /** TESTS ONLY: give up on a map that has not drawn after this many ms. Unset = LocationMap's MAP_LOAD_TIMEOUT_MS. */
  loadTimeoutMs?: number;
}

export const MapProviderContext = createContext<MapProvider>(mapboxProvider);
export const useMapProvider = () => useContext(MapProviderContext);
