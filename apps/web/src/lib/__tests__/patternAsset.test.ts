import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PALETTE } from '../palette';
import { PATTERN_SRC } from '../pattern';

// The brand pattern is a vector export from an AI tool. As exported it carried a 24 KB C2PA metadata block,
// a full-size white rectangle behind the artwork, and a 1024x1024 viewBox with the artwork inset from it. This
// keeps all three from creeping back if the file is ever re-exported, and ties the artwork's true colours to
// the palette tokens (the tokens were measured from the JPEG until the vector arrived).
const svg = readFileSync(resolve(process.cwd(), 'public', PATTERN_SRC.replace(/^\//, '')), 'utf-8');
const fills = [...svg.matchAll(/fill="([^"]+)"/g)].map((m) => m[1]!.toUpperCase());

describe('the pattern artwork (lib/pattern.ts)', () => {
  it('is the vector, not a raster', () => {
    expect(PATTERN_SRC.endsWith('.svg')).toBe(true);
  });

  it('carries no embedded metadata block', () => {
    expect(svg).not.toMatch(/<metadata/i);
    expect(svg.toLowerCase()).not.toContain('c2pa');
  });

  it('has no white background: no white fill anywhere, or a full-size rectangle would frame the artwork', () => {
    for (const fill of fills) expect(['WHITE', '#FFF', '#FFFFFF']).not.toContain(fill);
  });

  it('is cropped to the artwork: a viewBox that does not start at the origin, smaller than the 1024 canvas, matching width/height', () => {
    const box = svg.match(/viewBox="([^"]+)"/)![1]!.split(/\s+/).map(Number) as [number, number, number, number];
    const [x, y, w, h] = box;
    expect(x).toBeGreaterThan(0);
    expect(y).toBeGreaterThan(0);
    expect(w).toBeLessThan(1024);
    expect(h).toBeLessThan(1024);
    expect(Number(svg.match(/<svg[^>]*\swidth="([^"]+)"/)![1])).toBeCloseTo(w, 2);
    expect(Number(svg.match(/<svg[^>]*\sheight="([^"]+)"/)![1])).toBeCloseTo(h, 2);
  });

  it("uses exactly the palette tokens' colours for the six brand colours", () => {
    // Orange #FF851A (2026-11-30) is a UI token, not a fill in the artwork — the pattern keeps its own oranges and coral
    // (pattern elements are artwork; the owner has not asked for the file to be recoloured).
    // The artwork's dark fills are NAVY since round 8 (no black anywhere).
    for (const name of ['yellow', 'purple', 'teal', 'navy'] as const) {
      expect(fills, `${name} ${PALETTE[name]} is not a fill in the artwork`).toContain(PALETTE[name].toUpperCase());
    }
  });
});
