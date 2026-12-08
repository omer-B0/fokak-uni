import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PATTERN_TONES } from '../bands';
import { PATTERN_SRC } from '../pattern';
import { ARTWORK, allCrops, heroLogoCrop, windowCrop } from '../patternCrops';
import { LOGO_ARABIC, LOGO_LATIN } from '../logoArt';
import shapeData from '../brandShapes.json';
import cropData from '../patternCrops.json';
import {
  BRAND_SHAPES,
  mirrorWindows,
  outlineFor,
  outlineMarkup,
  shapeMaskUrl,
  WINDOW_PRESETS,
  windowPictureStyle,
  type PatternWindow,
} from '../patternWindows';

describe('windowPictureStyle: each window shows its own chosen crop', () => {
  const window: PatternWindow = { shape: 'coin', x: 100, y: 0, size: 14 };
  const style = windowPictureStyle(window, 'teal');
  const crop = windowCrop('coin', 'teal');

  it('scales the artwork so the chosen crop exactly fills the window', () => {
    const k = 14 / crop.size;
    expect(style.backgroundImage).toContain(PATTERN_SRC);
    expect(style.backgroundSize).toBe(`${ARTWORK.width * k}rem ${ARTWORK.height * k}rem`);
    expect(style.backgroundPosition).toBe(`${-crop.x * k}rem ${-crop.y * k}rem`);
    expect(style.backgroundRepeat).toBe('no-repeat');
  });

  it('masks the picture to the shape, with the prefixed properties older Safari needs', () => {
    expect(style.maskImage).toBe(shapeMaskUrl('coin'));
    expect(style.WebkitMaskImage).toBe(style.maskImage);
    expect(style.maskSize).toBe('100% 100%');
  });

  it('a different host colour gets a different crop, because the crops are chosen per host', () => {
    expect(windowCrop('coin', 'teal')).not.toEqual(windowCrop('coin', 'purple'));
  });

  it('every shape is a real, decodable SVG silhouette', () => {
    for (const shape of BRAND_SHAPES) {
      const svg = decodeURIComponent(shapeMaskUrl(shape).replace(/^url\("data:image\/svg\+xml,/, '').replace(/"\)$/, ''));
      expect(svg).toMatch(/^<svg [^>]*viewBox="0 0 100 100"/);
      expect(svg).toMatch(/<(circle|path|g)/);
    }
  });

  it('every shape has an outline that grows by the amount asked', () => {
    for (const shape of BRAND_SHAPES) {
      expect(outlineMarkup(shape, '#123456', 6)).toContain('#123456');
    }
    expect(outlineMarkup('coin', '#000', 6)).toContain('stroke-width="6"');
  });

  // Owner, 2026-10-01: the pattern-filled asterisk read as a petalled rosette and is wanted nowhere. Removed from the
  // shape data, the type and the chosen crops, so it cannot come back through a preset or a crop re-run by accident.
  it('has no asterisk window: not a shape, not in any preset, not in the chosen crops', () => {
    expect(BRAND_SHAPES).toEqual(['coin', 'spark', 'smiley']);
    expect(Object.keys(shapeData.shapes).sort()).toEqual([...BRAND_SHAPES].sort());
    expect(Object.keys(cropData.crops.windows).sort()).toEqual([...BRAND_SHAPES].sort());
    const placed = [...WINDOW_PRESETS.cut.flat(), ...WINDOW_PRESETS.hero, ...WINDOW_PRESETS.gutters];
    for (const window of placed) expect(BRAND_SHAPES).toContain(window.shape);
  });

  it('outlines are ink, except on purple where ink is invisible: there a cream ring with a yellow shadow', () => {
    for (const host of ['teal', 'cream'] as const) expect(outlineFor(host)).toEqual({ ring: '#241F3A', shadow: '#241F3A' });
    expect(outlineFor('purple')).toEqual({ ring: '#FDEBDB', shadow: '#FFD400' });
  });
});

describe('the chosen crops (scripts/choose-pattern-crops.mjs)', () => {
  it('every crop fits inside ONE copy of the artwork, so none wraps and shows a seam', () => {
    for (const { key, crop, aspect } of allCrops()) {
      expect(crop.x, key).toBeGreaterThanOrEqual(0);
      expect(crop.y, key).toBeGreaterThanOrEqual(0);
      expect(crop.x + crop.size, key).toBeLessThanOrEqual(ARTWORK.width + 0.5);
      expect(crop.y + crop.size * aspect, key).toBeLessThanOrEqual(ARTWORK.height + 0.5);
    }
    for (const [language, art] of [['en', LOGO_LATIN], ['ar', LOGO_ARABIC]] as const) {
      const crop = heroLogoCrop(language);
      expect(crop.x + crop.size).toBeLessThanOrEqual(ARTWORK.width + 0.5);
      expect(crop.y + (crop.size * art.height) / art.width).toBeLessThanOrEqual(ARTWORK.height + 0.5);
    }
  });

  it('every window crop stays balanced: little ink (it would merge with the outline), little yellow, little of the host colour', () => {
    for (const shape of BRAND_SHAPES) {
      for (const host of ['teal', 'purple', 'cream'] as const) {
        for (let variant = 0; variant < 3; variant++) {
          const mix = (windowCrop(shape, host, variant) as unknown as { mix: Record<string, number> }).mix;
          const label = `${shape}/${host}/${variant}`;
          expect(mix.ink, label).toBeLessThanOrEqual(0.15);
          expect(mix.yellow, label).toBeLessThanOrEqual(0.31);
          expect(mix.clear, label).toBe(0);
          if (host !== 'cream') expect(mix[host], label).toBeLessThanOrEqual(0.12);
        }
      }
    }
  });
});

describe('the window presets', () => {
  const all: Array<[string, PatternWindow[]]> = [
    ...WINDOW_PRESETS.cut.map((set, i) => [`cut[${i}]`, set] as [string, PatternWindow[]]),
    ['gutters', WINDOW_PRESETS.gutters],
  ];

  it('use real brand shapes and stay inside the container (0-100%)', () => {
    for (const [name, preset] of all) {
      for (const w of preset) {
        expect(BRAND_SHAPES, name).toContain(w.shape);
        for (const v of [w.x, w.y]) expect(v >= 0 && v <= 100, `${name}: ${v}`).toBe(true);
      }
    }
  });

  it('differ from one cut band to the next, so consecutive bands do not repeat one arrangement', () => {
    const sets = WINDOW_PRESETS.cut;
    sets.forEach((set, i) => expect(set[0]!.shape).not.toBe(sets[(i + 1) % sets.length]![0]!.shape));
  });

  it('all four brand shapes are used somewhere', () => {
    const used = new Set(all.flatMap(([, preset]) => preset.map((w) => w.shape)));
    expect([...used].sort()).toEqual([...BRAND_SHAPES].sort());
  });
});

describe('right-to-left', () => {
  it('mirrors every window horizontally, and only horizontally', () => {
    const mirrored = mirrorWindows([{ shape: 'spark', x: 100, y: 30, size: 9 }, { shape: 'coin', x: 8, y: 100, size: 15 }]);
    expect(mirrored).toEqual([{ shape: 'spark', x: 0, y: 30, size: 9 }, { shape: 'coin', x: 92, y: 100, size: 15 }]);
  });

  it('is its own inverse', () => {
    expect(mirrorWindows(mirrorWindows(WINDOW_PRESETS.gutters))).toEqual(WINDOW_PRESETS.gutters);
  });
});

describe('where the pattern may sit', () => {
  it('is never windowed onto yellow (a third of the artwork would vanish), ink or orange', () => {
    for (const tone of ['yellow', 'ink', 'orange'] as const) expect(PATTERN_TONES).not.toContain(tone);
    expect([...PATTERN_TONES].sort()).toEqual(['purple', 'teal']);
  });
});

describe('swapping the pattern file is a one-line change', () => {
  // The requirement: point PATTERN_SRC at a better original and nothing else changes. That only holds
  // while no other source file hard-codes the path, so fail if one does.
  const root = resolve(process.cwd(), 'src');
  const sources: string[] = [];
  (function walk(dir: string) {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        if (entry !== '__tests__') walk(full);
      } else if (/\.(ts|tsx|css)$/.test(entry)) sources.push(full);
    }
  })(root);

  it('only lib/pattern.ts names the file', () => {
    const naming = sources.filter((file) => readFileSync(file, 'utf-8').includes('fokak-pattern')).map((f) => f.slice(root.length + 1));
    expect(naming).toEqual(['lib/pattern.ts']);
  });
});
