import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contrastRatio, deltaE } from '../palette';
import { BOX_BUTTON, CARD_TONE_CLASS, CARD_TONE_HEX, CARD_TONES, CART_BUTTON, CATEGORY_LABEL_TONE, PHOTO_CAST, tonesForPhoto, cardTones, toneRatios, tonePreference, type CardTone } from '../cardTone';

// EVERY FLAVOUR HAS A COLOUR (owner — Omar, 2026-11-29). From the product's id, like the tilt; legible; neighbours never
// match in any of the grid's layouts.
const ids = (n: number, prefix = 'p') => Array.from({ length: n }, (_, i) => `${prefix}-${i}-${(i * 7919) % 1000}`);

describe('the four card colours and their words', () => {
  it.each(CARD_TONES)('%s: title ≥ 3:1 (large), body ≥ 4.5:1 on what it sits on, the name’s hover colour ≥ 3:1', (tone) => {
    const r = toneRatios(tone);
    expect(r.title).toBeGreaterThanOrEqual(3);
    expect(r.body).toBeGreaterThanOrEqual(4.5);
    expect(r.titleHover).toBeGreaterThanOrEqual(3);
  });

  it('navy carries the words on teal and coral, with NO plate (2026-11-30)', () => {
    expect(toneRatios('purple').title).toBeCloseTo(8.13, 1);
    expect(toneRatios('teal').title).toBeCloseTo(4.68, 1);
    expect(toneRatios('orange').title).toBeCloseTo(6.47, 1); // navy on orange #FF851A
    expect(toneRatios('yellow').title).toBeCloseTo(8.13, 1);
    expect(toneRatios('teal').body).toBeCloseTo(4.68, 1);
    expect(toneRatios('orange').body).toBeCloseTo(6.47, 1);
    for (const tone of CARD_TONES) expect(CARD_TONE_CLASS[tone].plate).toBe('');
    for (const tone of CARD_TONES) expect(JSON.stringify(CARD_TONE_CLASS[tone])).not.toMatch(/fokak-ink|#08070C/i);
  });
});

describe('a product’s colour comes from its id', () => {
  it('each id has a fixed order of preference over all four colours', () => {
    for (const id of ids(50)) {
      const pref = tonePreference(id);
      expect(new Set(pref).size).toBe(4);
      expect(tonePreference(id)).toEqual(pref);
    }
  });

  it('is stable across loads, and adding a product at the end never changes any other card', () => {
    const seven = ids(7);
    const before = cardTones(seven);
    expect(cardTones(seven)).toEqual(before);
    expect(cardTones([...seven, 'brand-new-product']).slice(0, 7)).toEqual(before);
  });

  it('NEIGHBOURS NEVER MATCH in any layout: one column, two (the card before and the one above), three', () => {
    for (let n = 1; n <= 40; n += 1) {
      const tones = cardTones(ids(n, `grid${n}`));
      for (const cols of [1, 2, 3]) {
        tones.forEach((tone: CardTone, i) => {
          if (i % cols !== 0) expect(tone).not.toBe(tones[i - 1]); // left
          if (i >= cols) expect(tone).not.toBe(tones[i - cols]); // above
        });
      }
    }
  });

  it('every grid uses the colours (no one colour takes over)', () => {
    expect(new Set(cardTones(ids(12))).size).toBe(4);
  });
});

describe('the category labels', () => {
  it('each category has one of the four colours, never ink, and ring neighbours never match', () => {
    const ring = ['cookies', 'brownies', 'bites', 'cookie-fries', 'sauces', 'drinks'];
    const tones = ring.map((slug) => CATEGORY_LABEL_TONE[slug]!);
    for (const tone of tones) expect(CARD_TONES).toContain(tone);
    tones.forEach((tone, i) => expect(tone).not.toBe(tones[(i + 1) % tones.length]));
  });

  // The hero ring's tiles are coloured by what sits BEHIND them (2026-11-29, LandingHero ringTileTone); the row below lg
  // (on cream) keeps the category colours.
  it('the category row wears them', () => {
    const read = (p: string) => readFileSync(resolve(process.cwd(), 'src', p), 'utf8');
    expect(read('features/catalog/CategorySelector.tsx')).toMatch(/const colours = CARD_TONE_CLASS\[categoryLabelTone\(category\.slug\)\]/);
    expect(read('features/catalog/CategorySelector.tsx')).not.toMatch(/bg-white/);
  });
});

// THE CARD'S BUTTONS, STATE BY STATE (owner, 2026-11-30): on a purple card the cart button's hover equalled its rest.
describe('every card button: rest, hover and press each look different, legible, and never like the card', () => {
  it.each(CARD_TONES)('%s card', (tone) => {
    for (const table of [CART_BUTTON, BOX_BUTTON]) {
      const { rest, hover, press } = table[tone];
      const surface = CARD_TONE_HEX[tone].bg;
      for (const state of [rest, hover, press]) {
        expect(contrastRatio(state.bg, state.fg), `${tone} words`).toBeGreaterThanOrEqual(4.5);
        expect(deltaE(state.bg, surface), `${tone} state vs card`).toBeGreaterThanOrEqual(20);
      }
      expect(deltaE(hover.bg, rest.bg), `${tone} hover vs rest`).toBeGreaterThanOrEqual(20);
      expect(deltaE(press.bg, hover.bg), `${tone} press vs hover`).toBeGreaterThanOrEqual(20);
    }
  });
  it('the purple card no longer hovers yellow-on-yellow (the bug)', () => {
    expect(CART_BUTTON.purple.hover.bg).not.toBe(CART_BUTTON.purple.rest.bg);
  });
});

// A CARD'S COLOUR MUST CONTRAST WITH ITS PHOTO (owner, 2026-11-30, round 8).
describe('the photo rule', () => {
  it('a photo dominated by a warm colour never sits in a warm card, and takes TEAL first', () => {
    for (const id of ids(40, 'warm')) {
      const options = tonesForPhoto(id, '/products/cookie_bites.webp');
      expect(options[0]).toBe('teal');
      expect(options).not.toContain('orange');
      expect(options).not.toContain('yellow');
    }
  });
  it('a photo on a purple backdrop never sits in a purple card', () => {
    for (const id of ids(40, 'cool')) expect(tonesForPhoto(id, '/products/fries.webp')).not.toContain('purple');
  });
  it('holds in a real grid even where it costs a repeated neighbour — the photo wins', () => {
    const photos = ['/products/cookie.webp', '/products/cookie.webp', '/products/cookie.webp'];
    const tones = cardTones(['a', 'b', 'c'], photos);
    for (const tone of tones) expect(['teal', 'purple']).toContain(tone);
  });
  it('a photo with no measured cast sets no constraint', () => {
    expect(tonesForPhoto('x', null)).toEqual(tonePreference('x'));
    expect(PHOTO_CAST['/products/cookie_bites.webp']).toBe('warm');
  });
});
