import { describe, expect, it } from 'vitest';
import type { SectionKey } from '../bands';
import rhythmSource from '../rhythm.ts?raw';
import { bandCuts, CUT_AMP, CUT_PAD_BOTTOM } from '../rhythm';

const ALL: SectionKey[] = ['cookies', 'box', 'brownies', 'bites', 'cookie-fries', 'sauces', 'drinks', 'other'];

describe('the cut rhythm', () => {
  it('is deterministic: the same sections always give the same shapes', () => {
    expect(bandCuts(ALL)).toEqual(bandCuts([...ALL]));
  });

  it('never calls Math.random (a re-rolled shape would change on every load)', () => {
    // Comments may mention it; code may not.
    expect(rhythmSource.replace(/\/\/.*$/gm, '')).not.toMatch(/Math\.random/);
  });

  it('alternates direction band to band, whichever sections are present', () => {
    for (let mask = 1; mask < 1 << ALL.length; mask++) {
      const keys = ALL.filter((_, i) => mask & (1 << i));
      const cuts = bandCuts(keys);
      cuts.forEach((cut, i) => i > 0 && expect(cut.up).toBe(!cuts[i - 1]!.up));
    }
  });

  it('a band keeps its own depth when another section is missing', () => {
    expect(bandCuts(['brownies', 'bites'])[0]!.amp).toBe(CUT_AMP.brownies);
    expect(bandCuts(['cookies', 'brownies', 'bites'])[1]!.amp).toBe(CUT_AMP.brownies);
  });

  it("leaves each band room for the next band's diagonal, and none after the last", () => {
    const cuts = bandCuts(ALL);
    cuts.forEach((cut, i) => expect(cut.nextAmp).toBe(i < ALL.length - 1 ? CUT_AMP[ALL[i + 1]!] : 0));
  });

  it('keeps every depth in a sane range, so no band is a triangle or a rectangle', () => {
    for (const key of ALL) {
      expect(CUT_AMP[key]).toBeGreaterThanOrEqual(3);
      expect(CUT_AMP[key]).toBeLessThanOrEqual(10);
      expect(CUT_PAD_BOTTOM[key]).toBeGreaterThanOrEqual(3);
    }
  });
});
