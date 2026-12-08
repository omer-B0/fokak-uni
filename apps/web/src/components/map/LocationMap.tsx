import { useCallback, useEffect, useRef, useState } from 'react';
import { mapStartFor, roundCoordinate, type Pin, type PinArea } from '@fokak/shared';
import { useLanguage } from '../../i18n/provider';
import { useMapProvider, type MapHandle, type MapMarkerHandle } from './provider';

// ONE MAP, read-only or editable (maps stage 1, owner 2026-11-28). It draws through the MAP PROVIDER SEAM (provider.ts):
// Mapbox in the app (mapboxProvider.ts, loaded lazily), a fake in the tests — this file never imports a map library.
//
//   - Starts on the chosen governorate's box (mapStartFor), or on the pin; panning is
//     bounded to that box (shared lib/location.ts pinAreaFor, the rule the server checks).
//   - LABELS IN THE SITE'S LANGUAGE (Arabic on the Arabic site).
//   - EDITABLE: a tap puts the pin there, and the pin can be dragged; every move reports a rounded pin (`onPick`).
//   - NEVER BROKEN: with no token (the provider is unavailable), no WebGL, or a style that fails to load, it shows
//     `fallback` (the caller's "map unavailable" state) instead of a blank or crashed map.
export type MapState = 'loading' | 'ready' | 'unavailable';

/** A map that has not drawn within this long is given up on (owner, 2026-12-01). Seen live: ~13% of cold loads in
 *  headless Chromium, the TLS handshake to api.mapbox.com got no answer and the style never arrived — no error, so
 *  without this the customer saw a loading pulse forever (docs/open-items.md, "The map's stalled first load"). */
export const MAP_LOAD_TIMEOUT_MS = 12_000;

export default function LocationMap({
  pin,
  area,
  editable = false,
  onPick,
  onState,
  fallback,
  className = '',
}: {
  pin: Pin | null;
  /** The chosen governorate's pin box: the map starts on it and cannot leave it (pinAreaFor). */
  area: PinArea;
  editable?: boolean;
  onPick?: (pin: Pin) => void;
  /** Told when the map becomes usable or unavailable, so the caller can adapt (e.g. explain a disabled "Save"). `retry`
   *  builds a NEW map — a new connection — and is null when retrying cannot help (the provider is unavailable). */
  onState?: (state: MapState, retry: (() => void) | null) => void;
  /** Shown in place of the map whenever it cannot be drawn. */
  fallback: React.ReactNode;
  className?: string;
}) {
  const { language } = useLanguage();
  const provider = useMapProvider();
  const available = provider.available();
  const areaKey = `${area.west},${area.south},${area.east},${area.north}`;
  // The real provider never sets this, so the site always waits MAP_LOAD_TIMEOUT_MS; the tests' fake shortens it.
  const loadTimeoutMs = provider.loadTimeoutMs ?? MAP_LOAD_TIMEOUT_MS;
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapHandle | null>(null);
  const markerRef = useRef<MapMarkerHandle | null>(null);
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;
  const [state, setState] = useState<MapState>(available ? 'loading' : 'unavailable');
  // Each retry is a new ATTEMPT: the build effect below depends on it, so the old map is removed and a new one built.
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => {
    setState('loading');
    setAttempt((n) => n + 1);
  }, []);

  // A block, not an expression: whatever the caller's callback returns must never reach React as a "cleanup".
  useEffect(() => {
    onState?.(state, available ? retry : null);
  }, [state, onState, available, retry]);

  // Build the map once per mount (and again only if the provider or editability changes).
  useEffect(() => {
    if (!available || !containerRef.current) return undefined;
    let cancelled = false;
    let loaded = false;
    let map: MapHandle | null = null;
    // Giving up on this attempt: take the map down (its pending requests are cancelled with it) and show the fallback.
    const giveUp = () => {
      cancelled = true;
      window.clearTimeout(timer);
      markerRef.current = null;
      map?.remove();
      map = null;
      mapRef.current = null;
      setState('unavailable');
    };
    // THE LOAD TIMEOUT: started before the library is even fetched, so a hung chunk, style or handshake all end here.
    const timer = window.setTimeout(() => {
      if (cancelled || loaded) return;
      console.warn(`[maps] the map did not load within ${loadTimeoutMs / 1000}s — showing "map unavailable" with a retry`);
      giveUp();
    }, loadTimeoutMs);
    (async () => {
      try {
        const created = await provider.create({
          container: containerRef.current!,
          center: pin ? { lng: pin.longitude, lat: pin.latitude } : { lng: mapStartFor(area).longitude, lat: mapStartFor(area).latitude },
          zoom: pin ? 15 : mapStartFor(area).zoom,
          bounds: [
            { lng: area.west, lat: area.south },
            { lng: area.east, lat: area.north },
          ],
          language,
          interactive: editable,
        });
        if (cancelled) {
          created.remove();
          return;
        }
        map = created;
        mapRef.current = map;
        map.on('error', (detail) => {
          // A failed style or tile request with nothing drawn yet means the map is not usable (a bad or revoked token
          // lands here). Errors after it has drawn (one missing tile) are not worth taking the map away for.
          console.warn('[maps] map error:', detail?.message ?? detail);
          if (!map?.isStyleLoaded() && !cancelled) giveUp();
        });
        map.on('load', () => {
          if (cancelled) return;
          loaded = true;
          window.clearTimeout(timer);
          setState('ready');
        });
        if (editable) {
          map.onClick((at) => {
            const next = { latitude: roundCoordinate(at.lat), longitude: roundCoordinate(at.lng) };
            placeMarker(next);
            onPickRef.current?.(next);
          });
        }
        if (pin) placeMarker(pin);
      } catch (error) {
        // No WebGL, a blocked chunk, or a constructor error: show the fallback, never a crash.
        console.warn('[maps] the map could not be shown:', error);
        if (!cancelled) giveUp();
      }
    })();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      markerRef.current = null;
      map?.remove();
      mapRef.current = null;
    };
    // `pin` and `language` are applied by the effects below after the first build; rebuilding for them would flash.
    // A different governorate is a different box: rebuild for it (areaKey), as for a retry.
  }, [available, provider, editable, attempt, areaKey]);

  function placeMarker(next: Pin) {
    const map = mapRef.current;
    if (!map) return;
    const at = { lng: next.longitude, lat: next.latitude };
    if (!markerRef.current) {
      // A wrapper the provider can position (it sets the element's own `transform`), holding the rotated teardrop.
      const element = document.createElement('div');
      element.setAttribute('data-map-pin', '');
      element.className = 'fokak-map-pin-wrap';
      element.appendChild(document.createElement('span')).className = 'fokak-map-pin';
      markerRef.current = map.addMarker(element, at, editable);
      if (editable) {
        markerRef.current.onDragEnd(() => {
          const dropped = markerRef.current!.getLngLat();
          onPickRef.current?.({ latitude: roundCoordinate(dropped.lat), longitude: roundCoordinate(dropped.lng) });
        });
      }
    } else {
      markerRef.current.setLngLat(at);
    }
  }

  // The pin moved from outside (saved, reset): follow it.
  useEffect(() => {
    if (!mapRef.current) return;
    if (pin) {
      placeMarker(pin);
      if (!editable) mapRef.current.setCenter({ lng: pin.longitude, lat: pin.latitude });
    } else {
      markerRef.current?.remove();
      markerRef.current = null;
    }
  }, [pin?.latitude, pin?.longitude]);

  // The site's language changed: relabel the map.
  useEffect(() => {
    mapRef.current?.setLanguage(language);
  }, [language]);

  if (state === 'unavailable') return <>{fallback}</>;
  return (
    <div className={`relative ${className}`} data-location-map={editable ? 'editable' : 'preview'}>
      {/* The map container FILLS an absolutely placed wrapper; it is never positioned itself. Mapbox's stylesheet (loaded
          after ours) sets `.mapboxgl-map { position: relative }` on the container, which overrode `absolute inset-0` there:
          the container collapsed to 0px, Mapbox fell back to a 300px canvas, and the dialog showed a strip while the
          checkout preview showed nothing (found 2026-11-30, the first time the map ran with a real token). */}
      <div className="absolute inset-0">
        <div ref={containerRef} data-map-container className="h-full w-full" />
      </div>
      {/* Loading: a TEAL pulse inside the purple frame — never cream on the cream page (2026-11-30). */}
      {state === 'loading' && <div aria-hidden="true" data-map-loading className="absolute inset-0 animate-pulse bg-fokak-teal/40 motion-reduce:animate-none" />}
    </div>
  );
}
