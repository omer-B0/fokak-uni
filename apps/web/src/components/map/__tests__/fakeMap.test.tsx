import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mapStartFor } from '@fokak/shared';
import { LanguageProvider, useLanguage } from '../../../i18n/provider';
import LocationMap, { MAP_LOAD_TIMEOUT_MS } from '../LocationMap';
import { mapboxProvider } from '../mapboxProvider';
import PinMiniMap from '../PinMiniMap';
import { MapProviderContext } from '../provider';
import { fakeMapProvider } from './fakeMapProvider';

// Giza's box as the owner entered it (2026-12-08); a box comes only from a zone now, never built in.
const GIZA_AREA = { west: 30.55, south: 29.55, east: 31.55, north: 30.4 };

// THE MAP THROUGH ITS SEAM (maps stage 1, 2026-11-30): every test here drives a FAKE provider — no Mapbox token, no
// tiles, no WebGL, no network. They pin what LocationMap and PinMiniMap ask of a map, so a provider change (or a Mapbox
// upgrade) cannot quietly break the pin.
const GIZA = { latitude: 30.01234, longitude: 31.20987 };
let fetchSpy: ReturnType<typeof vi.fn>;
beforeEach(() => {
  window.localStorage.clear();
  // NO NETWORK: any request from the map code would land here and fail the test.
  fetchSpy = vi.fn(() => Promise.reject(new Error('the map tests must not use the network')));
  vi.stubGlobal('fetch', fetchSpy);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function withProvider(node: React.ReactNode, provider = fakeMapProvider().provider) {
  return render(
    <LanguageProvider>
      <MapProviderContext.Provider value={provider}>{node}</MapProviderContext.Provider>
    </LanguageProvider>,
  );
}
const lastMap = async (maps: ReturnType<typeof fakeMapProvider>['maps']) => {
  await waitFor(() => expect(maps.length).toBeGreaterThan(0));
  return maps[maps.length - 1]!;
};

describe('LocationMap through the provider seam', () => {
  it('a preview: centred on the pin, bounded to the service area, labelled in the site language, not interactive', async () => {
    const fake = fakeMapProvider();
    withProvider(<LocationMap area={GIZA_AREA} pin={GIZA} fallback={<p>fallback</p>} />, fake.provider);
    const map = await lastMap(fake.maps);
    expect(map.options.center).toEqual({ lng: GIZA.longitude, lat: GIZA.latitude });
    expect(map.options.zoom).toBe(15);
    expect(map.options.bounds).toEqual([
      { lng: GIZA_AREA.west, lat: GIZA_AREA.south },
      { lng: GIZA_AREA.east, lat: GIZA_AREA.north },
    ]);
    expect(map.options.language).toBe('en');
    expect(map.options.interactive).toBe(false);
    // The container the map library takes over is never positioned itself — it fills an absolute wrapper. (Mapbox's CSS
    // sets position: relative on it, which beat `absolute inset-0` and collapsed it to 0px.)
    expect(map.options.container.className).not.toMatch(/\b(absolute|fixed|relative|inset-0)\b/);
    expect(map.options.container.className).toMatch(/\bh-full\b/);
    expect(map.options.container.parentElement!.className).toMatch(/\babsolute\b.*\binset-0\b/);
    // Loading until the map says it is drawn — a teal pulse, never cream on cream.
    expect(document.querySelector('[data-map-loading]')!.className).toMatch(/bg-fokak-teal/);
    act(() => map.fire('load'));
    await waitFor(() => expect(document.querySelector('[data-map-loading]')).toBeNull());
    expect(map.markers).toHaveLength(1);
    expect(map.markers[0]!.at).toEqual({ lng: GIZA.longitude, lat: GIZA.latitude });
    expect(map.markers[0]!.element.hasAttribute('data-map-pin')).toBe(true);
    expect(map.markers[0]!.draggable).toBe(false);
  });

  it('another governorate\'s box: the map starts on ITS middle and cannot leave it (migration 0021)', async () => {
    const cairo = { west: 31.15, south: 29.8, east: 31.85, north: 30.2 };
    const fake = fakeMapProvider();
    withProvider(<LocationMap area={cairo} pin={null} editable fallback={null} />, fake.provider);
    const map = await lastMap(fake.maps);
    expect(map.options.bounds).toEqual([{ lng: 31.15, lat: 29.8 }, { lng: 31.85, lat: 30.2 }]);
    expect(map.options.center).toEqual({ lng: 31.5, lat: 30 });
    expect(map.options.zoom).toBe(mapStartFor(cairo).zoom);
  });

  it('with no pin it starts on the middle of the box, Giza like any other', async () => {
    const fake = fakeMapProvider();
    withProvider(<LocationMap area={GIZA_AREA} pin={null} editable fallback={null} />, fake.provider);
    const map = await lastMap(fake.maps);
    expect(map.options.center).toEqual({ lng: 31.05, lat: 29.975 });
    expect(map.options.zoom).toBe(mapStartFor(GIZA_AREA).zoom);
  });

  it('editable: a tap places the pin and reports it ROUNDED to five decimals; a drag reports where it was dropped', async () => {
    const fake = fakeMapProvider();
    const onPick = vi.fn();
    withProvider(<LocationMap area={GIZA_AREA} pin={null} editable onPick={onPick} fallback={null} />, fake.provider);
    const map = await lastMap(fake.maps);
    act(() => map.fire('load'));
    act(() => map.tap({ lng: 31.2098765, lat: 30.0123456 }));
    expect(onPick).toHaveBeenLastCalledWith({ latitude: 30.01235, longitude: 31.20988 });
    expect(map.markers).toHaveLength(1);
    expect(map.markers[0]!.draggable).toBe(true);
    act(() => map.markers[0]!.drag({ lng: 31.1111149, lat: 30.0000049 }));
    expect(onPick).toHaveBeenLastCalledWith({ latitude: 30, longitude: 31.11111 });
  });

  it('a failure BEFORE it draws shows the fallback; a failure after (one missing tile) keeps the map', async () => {
    const early = fakeMapProvider();
    const view = withProvider(<LocationMap area={GIZA_AREA} pin={GIZA} fallback={<p>map unavailable</p>} />, early.provider);
    const map = await lastMap(early.maps);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    act(() => map.fire('error', { message: 'bad token' }));
    await screen.findByText('map unavailable');
    view.unmount();

    const late = fakeMapProvider();
    withProvider(<LocationMap area={GIZA_AREA} pin={GIZA} fallback={<p>map unavailable</p>} />, late.provider);
    const drawn = await lastMap(late.maps);
    act(() => drawn.fire('load'));
    act(() => drawn.fire('error', { message: 'one tile' }));
    expect(screen.queryByText('map unavailable')).toBeNull();
  });

  it('an unavailable provider (no token) shows the fallback and never creates a map', () => {
    const fake = fakeMapProvider({ available: false });
    withProvider(<LocationMap area={GIZA_AREA} pin={GIZA} fallback={<p>map unavailable</p>} />, fake.provider);
    expect(screen.getByText('map unavailable')).toBeTruthy();
    expect(fake.maps).toHaveLength(0);
  });

  it('follows the pin from outside, relabels with the language, and is removed with the component', async () => {
    const fake = fakeMapProvider();
    let setLang: (l: 'en' | 'ar') => void = () => undefined;
    function Harness({ pin }: { pin: typeof GIZA }) {
      const { setLanguage } = useLanguage();
      setLang = setLanguage;
      return <LocationMap area={GIZA_AREA} pin={pin} fallback={null} />;
    }
    const view = withProvider(<Harness pin={GIZA} />, fake.provider);
    const map = await lastMap(fake.maps);
    act(() => map.fire('load'));
    view.rerender(
      <LanguageProvider>
        <MapProviderContext.Provider value={fake.provider}>
          <Harness pin={{ latitude: 30.1, longitude: 31.1 }} />
        </MapProviderContext.Provider>
      </LanguageProvider>,
    );
    await waitFor(() => expect(map.markers[0]!.at).toEqual({ lng: 31.1, lat: 30.1 }));
    expect(map.centre).toEqual({ lng: 31.1, lat: 30.1 });
    act(() => setLang('ar'));
    await waitFor(() => expect(map.language).toBe('ar'));
    view.unmount();
    expect(map.removed).toBe(true);
  });
});

describe('the load timeout and retry (2026-12-01)', () => {
  it('the site waits 12 s — the real provider never shortens it', () => {
    expect(MAP_LOAD_TIMEOUT_MS).toBe(12_000);
    expect(mapboxProvider.loadTimeoutMs).toBeUndefined();
  });

  it('a map that never draws is TAKEN DOWN at the timeout and the fallback shown; retry builds a NEW map', async () => {
    const fake = fakeMapProvider({ loadTimeoutMs: 60 });
    const states: string[] = [];
    let retry: (() => void) | null = null;
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    withProvider(
      <LocationMap
        pin={GIZA}
        area={GIZA_AREA}
        fallback={<p>map unavailable</p>}
        onState={(state, again) => {
          states.push(state);
          retry = again;
        }}
      />,
      fake.provider,
    );
    const first = await lastMap(fake.maps);
    await screen.findByText('map unavailable');
    expect(first.removed).toBe(true);
    // The state is REPORTED by an effect after the fallback paints: wait for it rather than read it once (a race seen
    // under a loaded gate, 2026-12-02).
    await waitFor(() => expect(states.at(-1)).toBe('unavailable'));
    expect(retry).toBeTypeOf('function');

    fake.provider.loadTimeoutMs = 60_000; // the retry must not race the fast first timeout (see the dialog test)
    act(() => retry!());
    await waitFor(() => expect(fake.maps).toHaveLength(2));
    const second = fake.maps[1]!;
    expect(second).not.toBe(first);
    act(() => second.fire('load'));
    await waitFor(() => expect(screen.queryByText('map unavailable')).toBeNull());
    await waitFor(() => expect(states.at(-1)).toBe('ready'));
    // A map that DID draw is never taken down by the timer.
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(second.removed).toBe(false);
    expect(screen.queryByText('map unavailable')).toBeNull();
  });

  it('an error before the map draws takes it down too (not left mounted behind the fallback)', async () => {
    const fake = fakeMapProvider();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    withProvider(<LocationMap area={GIZA_AREA} pin={GIZA} fallback={<p>map unavailable</p>} />, fake.provider);
    const map = await lastMap(fake.maps);
    act(() => map.fire('error', { message: 'bad token' }));
    await screen.findByText('map unavailable');
    expect(map.removed).toBe(true);
  });

  it('no retry is offered when retrying cannot help (no token)', () => {
    const fake = fakeMapProvider({ available: false });
    let retry: (() => void) | null | undefined;
    withProvider(<LocationMap area={GIZA_AREA} pin={GIZA} fallback={<p>map unavailable</p>} onState={(_, again) => (retry = again)} />, fake.provider);
    expect(retry).toBeNull();
  });

  it('the dialog SAYS why Save is off — loading, gave up (with Try again), no pin yet — and the Save button points at it', async () => {
    // NO TIMING: the map keeps the real 12 s timeout, and "gave up" is reached deterministically through the other path
    // into it — an error before the map draws. (A 60 ms test timeout raced these intermediate checks on a loaded
    // machine, 2026-12-02; the timer path is covered by its own outcome-only test above.)
    const fake = fakeMapProvider();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    withProvider(<PinMiniMap area={GIZA_AREA} pin={null} addressText="x" onSave={vi.fn()} />, fake.provider);
    fireEvent.click(screen.getByRole('button', { name: 'Add a pin' }));
    const save = (await screen.findByRole('button', { name: 'Save pin' })) as HTMLButtonElement;
    const hint = () => document.querySelector('[data-pin-save-hint]')!.textContent;
    expect(save.disabled).toBe(true);
    expect(hint()).toMatch(/still loading/);
    expect(save.getAttribute('aria-describedby')).toBe('pin-save-hint');
    expect(document.querySelector('[data-pin-save-hint]')!.getAttribute('aria-live')).toBe('polite');

    const first = await lastMap(fake.maps);
    act(() => first.fire('error', { message: 'style failed' }));
    const tryAgain = await screen.findByRole('button', { name: 'Try again' });
    expect(save.disabled).toBe(true);
    expect(hint()).toMatch(/didn't load.*enough to order/);
    fireEvent.click(tryAgain);
    await waitFor(() => expect(fake.maps).toHaveLength(2));
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(hint()).toMatch(/still loading/);
    act(() => fake.maps[1]!.fire('load'));
    await waitFor(() => expect(hint()).toMatch(/Tap the map/));
    expect(save.disabled).toBe(true);
    act(() => fake.maps[1]!.tap({ lng: 31.2, lat: 30.01 }));
    await waitFor(() => expect(save.disabled).toBe(false));
    expect(hint()).toBe('');
    expect(save.getAttribute('aria-describedby')).toBeNull();
  });
});

describe('PinMiniMap through the provider seam', () => {
  it('no pin: a TEAL "Add a pin" surface; the dialog saves only once the map is ready and a pin is placed', async () => {
    const fake = fakeMapProvider();
    const onSave = vi.fn();
    withProvider(<PinMiniMap area={GIZA_AREA} pin={null} addressText="12 Tahrir St, Dokki" onSave={onSave} />, fake.provider);
    const opener = screen.getByRole('button', { name: 'Add a pin' });
    expect(opener.querySelector('.bg-fokak-teal')).not.toBeNull();
    fireEvent.click(opener);
    const dialog = await screen.findByRole('dialog');
    // Cream with a purple edge — never white; the dimming layer is navy.
    expect(dialog.className).toMatch(/bg-fokak-cream/);
    expect(dialog.className).not.toMatch(/bg-white/);
    expect(dialog.parentElement!.className).toMatch(/bg-fokak-navy\/50/);
    const save = screen.getByRole('button', { name: 'Save pin' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    const map = await lastMap(fake.maps);
    act(() => map.fire('load'));
    act(() => map.tap({ lng: 31.2, lat: 30.01 }));
    await waitFor(() => expect(save.disabled).toBe(false));
    fireEvent.click(save);
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ latitude: 30.01, longitude: 31.2 }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(opener);
  });

  it('the "Open the map" label sits in a TOP corner — the bottom corners belong to Mapbox\'s attribution and wordmark', async () => {
    const fake = fakeMapProvider();
    withProvider(<PinMiniMap area={GIZA_AREA} pin={GIZA} addressText="x" />, fake.provider);
    const label = document.querySelector('[data-open-map-label]')!;
    expect(label.className).toMatch(/\btop-2\b/);
    expect(label.className).not.toMatch(/\bbottom-/);
  });

  it('Escape closes the dialog without saving', async () => {
    const fake = fakeMapProvider();
    const onSave = vi.fn();
    withProvider(<PinMiniMap area={GIZA_AREA} pin={GIZA} addressText="x" onSave={onSave} />, fake.provider);
    fireEvent.click(screen.getByRole('button', { name: 'Open the map' }));
    await screen.findByRole('dialog');
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(onSave).not.toHaveBeenCalled();
  });

  it('with no provider available the address shows on a TEAL "map unavailable" surface, with nothing to open', () => {
    const fake = fakeMapProvider({ available: false });
    withProvider(<PinMiniMap area={GIZA_AREA} pin={GIZA} addressText="12 Tahrir St, Dokki" />, fake.provider);
    const box = document.querySelector('[data-map-unavailable]')!;
    expect(box.className).toMatch(/bg-fokak-teal/);
    expect(box.className).toMatch(/text-fokak-navy/);
    expect(screen.getByText('12 Tahrir St, Dokki')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('touched the network not once across all of the above', () => {
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
