import { MAP_STYLE, mapboxToken } from '../../lib/maps';
import type { MapHandle, MapProvider } from './provider';

// THE MAPBOX IMPLEMENTATION of the map seam (provider.ts). The ONLY file that loads Mapbox GL JS, and it loads it LAZILY
// (a dynamic import of the library and its stylesheet): the ~1 MB library is its own chunk, fetched only when a map is
// actually shown — never part of the storefront's first load.
//   - The token is read at call time (lib/maps.ts): a build without one simply reports `available() === false`.
//   - Mapbox Standard style; labels follow `language` (GL JS 3.33+ shapes Arabic itself — no RTL plugin).
//   - Attribution stays on: Mapbox's terms require it.
export const mapboxProvider: MapProvider = {
  available: () => Boolean(mapboxToken()),
  async create(options) {
    const token = mapboxToken();
    if (!token) throw new Error('No Mapbox token');
    const [{ default: mapboxgl }] = await Promise.all([import('mapbox-gl'), import('mapbox-gl/dist/mapbox-gl.css')]);
    const map = new mapboxgl.Map({
      container: options.container,
      accessToken: token,
      style: MAP_STYLE,
      center: [options.center.lng, options.center.lat],
      zoom: options.zoom,
      maxBounds: [
        [options.bounds[0].lng, options.bounds[0].lat],
        [options.bounds[1].lng, options.bounds[1].lat],
      ],
      language: options.language,
      interactive: options.interactive,
      attributionControl: true,
      cooperativeGestures: false,
    });
    const handle: MapHandle = {
      on(event, listener) {
        if (event === 'error') map.on('error', (e) => listener({ message: e.error?.message }));
        else map.on('load', () => listener());
      },
      onClick(listener) {
        map.on('click', (e) => listener({ lng: e.lngLat.lng, lat: e.lngLat.lat }));
      },
      isStyleLoaded: () => Boolean(map.isStyleLoaded()),
      setCenter: (at) => map.setCenter([at.lng, at.lat]),
      setLanguage: (language) => map.setLanguage(language),
      addMarker(element, at, draggable) {
        const marker = new mapboxgl.Marker({ element, draggable, anchor: 'bottom' }).setLngLat([at.lng, at.lat]).addTo(map);
        return {
          setLngLat: (next) => void marker.setLngLat([next.lng, next.lat]),
          getLngLat: () => {
            const p = marker.getLngLat();
            return { lng: p.lng, lat: p.lat };
          },
          onDragEnd: (listener) => void marker.on('dragend', listener),
          remove: () => void marker.remove(),
        };
      },
      remove: () => map.remove(),
    };
    return handle;
  },
};
