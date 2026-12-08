import { describe, expect, it } from 'vitest';
import { LOGO_ARABIC, LOGO_LATIN } from '../logoArt';
import { PALETTE } from '../palette';
import transitionsSource from '../transitions.ts?raw';
import {
  DESTINATION_TRANSITION,
  DIVE_POINT,
  INTRO,
  introGeometry,
  SLAT_SETS,
  slatSetsAreSeamSafe,
  slatsFor,
  transitionFor,
} from '../transitions';

describe('which transition a navigation gets', () => {
  it('is fixed by destination: the same page always arrives the same way', () => {
    for (const path of ['/', '/about', '/products/3ady', '/some/unlisted/page']) {
      expect(transitionFor(path)).toBe(transitionFor(path));
      expect(slatsFor(path)).toBe(slatsFor(path));
    }
  });

  it('never calls Math.random', () => {
    expect(transitionsSource.replace(/\/\/.*$/gm, '')).not.toMatch(/Math\.random/);
  });

  it('alternates along the header order, so neighbouring pages tend to alternate', () => {
    const header = ['/', '/build-a-box', '/orders/lookup', '/about', '/contact'];
    header.forEach((path, i) => i > 0 && expect(transitionFor(path)).not.toBe(transitionFor(header[i - 1]!)));
  });

  it('uses the pattern iris as the default: the menu, and most listed pages', () => {
    expect(transitionFor('/')).toBe('iris');
    const all = Object.values(DESTINATION_TRANSITION);
    expect(all.filter((t) => t === 'iris').length).toBeGreaterThanOrEqual(all.filter((t) => t === 'slats').length);
  });

  it('a product page arrives by slats (the menu it comes from is iris); order pages by iris', () => {
    expect(transitionFor('/products/anything')).toBe('slats');
    expect(transitionFor('/orders/receipt/abc')).toBe('iris');
  });
});

describe('the slats', () => {
  it('neighbouring bars clear the same seam floor as neighbouring bands', () => {
    expect(slatSetsAreSeamSafe()).toBe(true);
  });

  it('are five palette colours per set, and the sets between them use the palette widely', () => {
    for (const set of SLAT_SETS) {
      expect(set).toHaveLength(5);
      // `ink` is a band TONE that paints navy (toneHex) — the palette itself has no ink since round 8.
      for (const tone of set) expect([...Object.keys(PALETTE), 'ink']).toContain(tone);
    }
    expect(new Set(SLAT_SETS.flat()).size).toBeGreaterThanOrEqual(5);
  });
});

describe('the intro', () => {
  it('keeps its three beats in order and stays short (it plays once per session)', () => {
    expect(INTRO.hold).toBeGreaterThan(0);
    expect(INTRO.hold).toBeLessThan(INTRO.diveEnd);
    expect(INTRO.irisStart).toBeLessThan(INTRO.end);
    expect(INTRO.end).toBeLessThanOrEqual(600);
  });

  it('dives at a point inside each lettering box (re-measure it when lib/logoArt.ts changes)', () => {
    for (const [art, point] of [[LOGO_LATIN, DIVE_POINT.en], [LOGO_ARABIC, DIVE_POINT.ar]] as const) {
      expect(point.x - point.r).toBeGreaterThanOrEqual(0);
      expect(point.x + point.r).toBeLessThanOrEqual(art.width);
      expect(point.y - point.r).toBeGreaterThanOrEqual(0);
      expect(point.y + point.r).toBeLessThanOrEqual(art.height);
    }
  });

  it('scales far enough that the letter covers the farthest corner, on a desktop and on a phone, in both languages', () => {
    for (const [art, point] of [[LOGO_LATIN, DIVE_POINT.en], [LOGO_ARABIC, DIVE_POINT.ar]] as const) {
      for (const [vw, vh] of [[1440, 900], [390, 844], [768, 1024]] as const) {
        const g = introGeometry(art, point, vw, vh);
        const radiusAtEnd = point.r * (g.width / art.width) * g.scale;
        const corner = Math.max(...[[0, 0], [vw, 0], [0, vh], [vw, vh]].map(([x, y]) => Math.hypot(x! - g.originX, y! - g.originY)));
        expect(radiusAtEnd).toBeGreaterThan(corner);
        expect(g.width).toBeLessThanOrEqual(vw);
      }
    }
  });
});
