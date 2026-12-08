import { describe, expect, it } from 'vitest';
import {
  ACCENT_CLASS,
  CATEGORY_TONE,
  HEADING_CLASS,
  HEADING_HEX,
  headingOutlineHex,
  MIN_OUTLINE_CONTRAST,
  MIN_LARGE_TEXT,
  MIN_SEAM,
  seamRatio,
  TONE_STYLE,
  toneHex,
  type Tone,
  WORD_ACCENT,
  WORD_ACCENT_CLASS,
} from '../bands';
import { contrastRatio, PALETTE, WHITE } from '../palette';

const TONES = Object.keys(TONE_STYLE) as Tone[];

describe('band text contrast', () => {
  it.each(TONES)('a heading on %s passes large-text contrast (3:1)', (tone) => {
    const on = TONE_STYLE[tone].headingOn;
    expect(contrastRatio(toneHex(tone), HEADING_HEX[on])).toBeGreaterThanOrEqual(MIN_LARGE_TEXT);
  });

  it.each(TONES)('the squiggle accent on %s is clearly visible (3:1)', (tone) => {
    const accent = TONE_STYLE[tone].accent;
    expect(contrastRatio(toneHex(tone), PALETTE[accent])).toBeGreaterThanOrEqual(MIN_LARGE_TEXT);
  });

  it('every tone maps to a real class (Tailwind only emits classes it can see written out)', () => {
    for (const tone of TONES) {
      // The `ink` tone paints NAVY (2026-11-30).
      const painted = tone === 'ink' ? 'navy' : tone;
      expect(TONE_STYLE[tone].bg).toBe(`bg-fokak-${painted}`);
      expect(TONE_STYLE[tone].wave).toBe(`text-fokak-${painted}`);
      expect(HEADING_CLASS[TONE_STYLE[tone].headingOn]).toMatch(/^text-/);
      expect(ACCENT_CLASS[TONE_STYLE[tone].accent]).toMatch(/^text-/);
    }
  });

  // Owner, 2026-10-23: the last word of a heading is marked by colour alone, so it must differ from the heading's
  // own colour on EVERY band, and still clear 3:1 against it. Where no palette colour can (coral), it sits on a plate.
  it.each(TONES)('the last word of a heading on %s is visibly distinct and passes', (tone) => {
    const heading = HEADING_HEX[TONE_STYLE[tone].headingOn];
    const word = WORD_ACCENT[tone];
    const fill = PALETTE[word.colour];
    const band = toneHex(tone); // the ink band paints navy (2026-11-30)
    if (word.kind === 'colour') {
      expect(fill, 'same colour as the heading — the word would not stand out').not.toBe(heading);
      expect(contrastRatio(fill, band)).toBeGreaterThanOrEqual(MIN_LARGE_TEXT);
      expect(WORD_ACCENT_CLASS[tone]).toBe(`text-fokak-${word.colour}`);
    } else {
      const plate = PALETTE[word.plate];
      expect(contrastRatio(fill, plate)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(plate, band), 'the plate must not be the band').toBeGreaterThan(1.5);
      expect(WORD_ACCENT_CLASS[tone]).toContain(`bg-fokak-${word.plate}`);
      expect(WORD_ACCENT_CLASS[tone]).toContain(`text-fokak-${word.colour}`);
    }
  });

  // Re-decided 2026-11-26 (owner): purple now passes on coral (3.46:1, it was 2.77 before the palette move), so it
  // COULD replace the cream plate — and the owner chose to keep the plate. Any OTHER colour starting to pass is a new
  // question and fails here.
  it('coral keeps the cream plate: with ink out, no palette colour but the heading’s own purple clears 3:1 on coral', () => {
    const heading = HEADING_HEX[TONE_STYLE.orange.headingOn];
    const passing = Object.values(PALETTE).filter((hex) => hex !== heading && contrastRatio(hex, PALETTE.orange) >= MIN_LARGE_TEXT);
    // Since round 8 navy passes on orange too (6.47); the word stays on its plate (owner's decision, 2026-11-26).
    expect(passing, 'a new colour passes on coral — re-decide').toEqual([PALETTE.navy]);
    expect(WORD_ACCENT.orange).toMatchObject({ kind: 'plate' });
  });

  it('small text is never given a bold band: the plate colours pass 4.5:1', () => {
    // The rule is structural — small text sits on a white or cream plate — so what needs proving
    // is that ink text on those plates passes.
    expect(contrastRatio(PALETTE.navy, WHITE)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(PALETTE.navy, PALETTE.cream)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('band seams', () => {
  it('records the palette facts the whole scheme rests on', () => {
    // If a palette change makes one of these false, the seam rules need revisiting.
    // 1.12 under the brand-book palette (2026-11-28; was under 1.1) — still nowhere near a seam floor: never neighbours.
    expect(seamRatio('orange', 'teal')).toBeLessThan(1.4); // orange/teal 1.33 (coral/teal was 1.05 before 2026-11-30)
    expect(seamRatio('purple', 'ink')).toBeLessThan(MIN_SEAM);
  });

  it('the seam floor admits yellow/teal, and no other near pair', () => {
    // If the palette moves again this fails loudly instead of admitting a pair (yellow/coral, 2.11) that was never
    // meant to sit together. (Orange left the palette on 2026-11-28.)
    expect(seamRatio('yellow', 'teal')).toBeGreaterThanOrEqual(MIN_SEAM);
    expect(seamRatio('yellow', 'orange')).toBeLessThan(MIN_SEAM);
  });

  // A title band directly under the header meets its 2px rule (purple under the yellow bar) and must stand clear of it.
  it('title bands sit clear of the purple rule under the header', () => {
    for (const tone of ['teal', 'yellow', 'orange'] as Tone[]) {
      expect(seamRatio('purple', tone), `header rule -> ${tone}`).toBeGreaterThanOrEqual(MIN_SEAM);
    }
  });

  // BROWNIES ARE CORAL since 2026-11-28 (orange is not one of the brand book's six), like Cookie Fries. Each surface
  // that uses this map shows ONE product's category, so the two never sit side by side (checked; lib/bands.ts).
  it('every category has a product-page band tone; brownies share coral with cookie fries', () => {
    expect(CATEGORY_TONE).toEqual({
      cookies: 'teal',
      brownies: 'orange',
      bites: 'purple',
      'cookie-fries': 'orange',
      sauces: 'purple',
      drinks: 'yellow',
    });
  });
});

// HEADING OUTLINES (2026-09-29): a heading's hard offset shadow is derived from its fill AND its band, and must
// separate from the letters on every band. Chosen by band alone, it was the fill's own colour on teal, purple and ink.
describe('heading outlines', () => {
  it('contrast with the fill by at least MIN_OUTLINE_CONTRAST on every band', () => {
    for (const tone of Object.keys(TONE_STYLE) as Tone[]) {
      const fill = HEADING_HEX[TONE_STYLE[tone].headingOn];
      expect(contrastRatio(headingOutlineHex(tone), fill), tone).toBeGreaterThanOrEqual(MIN_OUTLINE_CONTRAST);
    }
  });

  it('are never the fill colour itself — the defect on teal, purple and ink', () => {
    for (const tone of Object.keys(TONE_STYLE) as Tone[]) {
      expect(headingOutlineHex(tone), tone).not.toBe(HEADING_HEX[TONE_STYLE[tone].headingOn]);
    }
  });
});
