import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { LanguageProvider } from '../../../i18n/provider';
import SauceCup, { DRIPS, POT_GEOMETRY } from '../../../components/ui/SauceCup';
import OUTLINES from '../../../lib/productOutlines.json';
import { GENERIC_POT, SAUCE_POT, saucePotFor } from '../../../lib/sauceArt';
import MarqueeStrip from '../../../components/ui/MarqueeStrip';


function wrap(node: React.ReactNode) {
  return render(
    <MemoryRouter>
      <LanguageProvider>{node}</LanguageProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => window.localStorage.clear());

describe('the sauce pots: colours and the Pot drawing field', () => {
  it('keeps the chocolates in order, dark to white, with milk and Nutella darker than they were', () => {
    const lum = (hex: string) => {
      const [r, g, b] = hex.match(/[0-9a-f]{2}/gi)!.map((h) => parseInt(h, 16) / 255);
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const L = (art: keyof typeof SAUCE_POT) => lum(SAUCE_POT[art].colour);
    expect(L('DARK_CHOCOLATE')).toBeLessThan(L('HAZELNUT'));
    expect(L('HAZELNUT')).toBeLessThan(L('MILK_CHOCOLATE'));
    expect(L('MILK_CHOCOLATE')).toBeLessThan(L('WHITE_CHOCOLATE'));
    expect(L('MILK_CHOCOLATE')).toBeLessThan(lum('#9A6235'));
    expect(L('HAZELNUT')).toBeLessThan(lum('#6B4326'));
    const cup = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../../components/ui/SauceCup.tsx'), 'utf-8');
    expect(cup).toMatch(/const light = mix\(colour, '#FFD9AE'/);
    expect(cup).not.toMatch(/const light(er)? = mix\(colour, '#FFFFFF'/i);
  });

  // The Kinder switch (2026-09-28): the drawing follows the explicit "Pot drawing" field, not the slug.
  it('draws a sauce from its Pot drawing field, whatever its slug says', () => {
    expect(saucePotFor({ slug: 'nawarha', sauceArt: 'KINDER' })).toBe(SAUCE_POT.KINDER);
    expect(saucePotFor({ slug: 'anything-at-all', sauceArt: 'DARK_CHOCOLATE' })).toBe(SAUCE_POT.DARK_CHOCOLATE);
    // Unset: the legacy table still covers the four original sauces, and anything else gets the fallback.
    expect(saucePotFor({ slug: 'nawarha', sauceArt: null })).toBe(SAUCE_POT.WHITE_CHOCOLATE);
    // An unset sauce outside the legacy four gets the neutral pot — never a named flavour it may not be.
    expect(saucePotFor({ slug: 'kinder', sauceArt: null })).toBe(GENERIC_POT);
    for (const pot of Object.values(SAUCE_POT)) expect(GENERIC_POT.colour).not.toBe(pot.colour);
    // Production today: all four sauces unset, every one drawn as its own flavour.
    expect(saucePotFor({ slug: 'ghamma2ha', sauceArt: null })).toBe(SAUCE_POT.DARK_CHOCOLATE);
    expect(saucePotFor({ slug: '3ala-hady', sauceArt: null })).toBe(SAUCE_POT.MILK_CHOCOLATE);
    expect(saucePotFor({ slug: 'ghara2ha', sauceArt: null })).toBe(SAUCE_POT.HAZELNUT);
    // The milky ribbon is drawn, in the swirl colour (SauceCup: the drawing every sauce card uses, CatalogCard).
    const pot = saucePotFor({ slug: 'kinder', sauceArt: 'KINDER' });
    const { container } = render(<SauceCup colour={pot.colour} swirl={pot.swirl} flakes={pot.flakes} />);
    expect([...container.querySelectorAll('path')].some((p) => p.getAttribute('fill') === SAUCE_POT.KINDER.swirl)).toBe(true);
  });

});

describe('the marquee', () => {
  it('says the sentence ONCE to assistive technology, however many copies scroll', () => {
    const { container } = wrap(<MarqueeStrip />);
    const copies = container.querySelectorAll('.marquee-track > span');
    expect(copies.length).toBeGreaterThan(1);
    const announced = [...copies].filter((node) => node.getAttribute('aria-hidden') !== 'true');
    expect(announced).toHaveLength(1);
  });
});

describe('the sauce pot is a plain transparent cup', () => {
  const potHtml = (colour = '#3A2317') => render(<SauceCup colour={colour} />).container.innerHTML;

  it('carries no printed band and no dots — the cup is only its outline and a glass tint', () => {
    const html = potHtml();
    // The yellow FOKAK band and its three purple dots were most of what you saw before.
    expect(html).not.toContain('#FFD400');
    expect(html).not.toContain('#471E87');
    // The cup's body is a tint, not a cream fill: nothing paints it #FDEBDB edge to edge.
    expect(html).not.toMatch(/<path d="M28 86[^>]*fill="#FDEBDB"/);
  });

  // Owner, 2026-10-02, second brief: "the cup looks like a drinking glass … make it a portion cup: small, squat,
  // clearly tapered … roughly two-thirds as tall as its top is wide" and "the sauce surface is a flat ellipse,
  // which reads as liquid in a glass. It should read thick".
  it('is a PORTION CUP: squat (about ⅔ as tall as its top is wide) and clearly tapered', () => {
    expect(POT_GEOMETRY.height / POT_GEOMETRY.rimWidth).toBeGreaterThan(0.6);
    expect(POT_GEOMETRY.height / POT_GEOMETRY.rimWidth).toBeLessThan(0.72);
    expect(POT_GEOMETRY.baseWidth / POT_GEOMETRY.rimWidth).toBeLessThanOrEqual(0.7);
  });

  it('the sauce is THICK — a dome, never a flat waterline ellipse', () => {
    const { container } = render(<SauceCup colour="#3A2317" />);
    const dome = container.querySelector('[data-sauce-dome]')!;
    expect(dome).not.toBeNull();
    expect(dome.tagName.toLowerCase()).toBe('path');
    expect(dome.getAttribute('d')).toMatch(/ C/);
  });

  // Owner, 2026-10-05: "Delete the fry from inside the sauce pot. Do not redraw it. Replace with sauce dripping over
  // the rim — two or three runs of different lengths, in the sauce's own colour … must read clearly at 390px."
  it('has NO fry: none drawn, none imported, no switch back to one', () => {
    const { container } = render(<SauceCup colour="#3A2317" />);
    expect(container.querySelector('[data-fry]')).toBeNull();
    expect(container.querySelector('[data-cookie-fry]')).toBeNull();
    const cup = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../../components/ui/SauceCup.tsx'), 'utf-8');
    expect(cup).not.toMatch(/import .*CookieFry/);
    expect(cup).not.toMatch(/\bconst FRY_|SaucePotForm|data-fry/);
  });

  // Owner, 2026-10-06: "Salted caramel … currently falls back to a plain brown pot. Draw it, matching the other three."
  it('draws SALTED CARAMEL as its own pot: golden, salt flakes on top — never the generic brown', () => {
    const caramel = SAUCE_POT.SALTED_CARAMEL;
    expect(caramel.colour).not.toBe(GENERIC_POT.colour);
    for (const [name, pot] of Object.entries(SAUCE_POT)) if (name !== 'SALTED_CARAMEL') expect(pot.colour).not.toBe(caramel.colour);
    const lum = (hex: string) => {
      const [r, g, b] = hex.match(/[0-9a-f]{2}/gi)!.map((h) => parseInt(h, 16) / 255);
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    // Lighter than milk chocolate (so the two never read as one), darker than white chocolate.
    expect(lum(caramel.colour)).toBeGreaterThan(lum(SAUCE_POT.MILK_CHOCOLATE.colour) + 0.1);
    expect(lum(caramel.colour)).toBeLessThan(lum(SAUCE_POT.WHITE_CHOCOLATE.colour));
    // Same drawing as the others (cup, dome, three drips), plus the flakes.
    const { container } = render(<SauceCup colour={caramel.colour} flakes={caramel.flakes} />);
    expect(container.querySelector('[data-sauce-dome]')).not.toBeNull();
    expect(container.querySelectorAll('[data-drips] [data-drip]')).toHaveLength(DRIPS.length);
    expect(container.querySelectorAll('[data-salt-flakes] path').length).toBeGreaterThanOrEqual(5);
    // The other sauces carry no flakes.
    expect(render(<SauceCup colour={SAUCE_POT.DARK_CHOCOLATE.colour} />).container.querySelector('[data-salt-flakes]')).toBeNull();
    // And a card draws it from the Pot drawing field, flakes included.
    const pot = saucePotFor({ slug: 'any-slug', sauceArt: 'SALTED_CARAMEL' });
    expect(render(<SauceCup colour={pot.colour} swirl={pot.swirl} flakes={pot.flakes} />).container.querySelector('[data-salt-flakes]')).not.toBeNull();
  });

  it('runs over the rim in three drips of DIFFERENT lengths, each in the sauce’s own colour', () => {
    expect(DRIPS.length).toBeGreaterThanOrEqual(2);
    expect(DRIPS.length).toBeLessThanOrEqual(3);
    expect(new Set(DRIPS.map((drip) => drip.length)).size).toBe(DRIPS.length);
    const { container } = render(<SauceCup colour="#3A2317" />);
    const drips = container.querySelectorAll('[data-drips] [data-drip]');
    expect(drips).toHaveLength(DRIPS.length);
    // Filled from the run gradient, which is built from the sauce's colour — never a fixed brown.
    const runId = [...drips].map((drip) => drip.querySelector('path[fill^="url(#run"]')?.getAttribute('fill'));
    expect(runId.every(Boolean)).toBe(true);
    const gradient = container.querySelector(`linearGradient[id="${runId[0]!.slice(5, -1)}"]`)!;
    expect(gradient.innerHTML).toContain('stop-color="#3A2317"');
  });

  // At 390px the pot is drawn ~90px (the "More Sauces" row) to ~150px (the menu) across its 200-unit box. A run 12
  // units wide is ~5px at the smallest — anything thinner turned into a hairline in the browser check.
  it('draws runs thick enough to read on a phone', () => {
    for (const drip of DRIPS) expect(drip.width).toBeGreaterThanOrEqual(12);
    expect(Math.max(...DRIPS.map((drip) => drip.length))).toBeGreaterThanOrEqual(0.5);
  });

  // Owner, 2026-10-05: "a visible line down the middle of the cup; it should read as one open vessel." What drew a
  // line through the mouth was a SEAM: the closed cup path's closing segment, stroked (halo + ink) straight across
  // the opening — and, on each drip, its closing edge across the top. Stroked outlines are now OPEN paths.
  it('strokes no closing seam: the cup and the drips are outlined as open paths', () => {
    const { container } = render(<SauceCup colour="#3A2317" />);
    const outlines = [...container.querySelectorAll('[data-cup-outline]')];
    expect(outlines.length).toBeGreaterThan(0);
    for (const outline of outlines) expect(outline.getAttribute('d')).not.toMatch(/Z\s*$/);
    for (const drip of container.querySelectorAll('[data-drip]')) {
      for (const path of drip.querySelectorAll('path[stroke="#241F3A"]')) expect(path.getAttribute('d')).not.toMatch(/Z\s*$/);
    }
  });

  it('the traced fry is BAKED, not pale: its fill is a mid-dark brown, from the photograph', () => {
    const [r, g, b] = OUTLINES.fry.fill.match(/[0-9a-f]{2}/gi)!.map((h) => parseInt(h, 16) / 255);
    const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    const luminance = 0.2126 * lin(r!) + 0.7152 * lin(g!) + 0.0722 * lin(b!);
    // The pale crinkle-cut fry this replaced was #E0A862 / #F6D29A (luminance 0.45–0.68).
    expect(luminance).toBeLessThan(0.3);
    expect(r! > g! && g! > b!).toBe(true); // a warm brown
  });

  it('keeps the highlights WARM — no pure-white gloss, which made dark chocolate look grey', () => {
    const html = potHtml();
    // The only #FFFFFF left is the cup's glass tint, at low opacity; no white stroke anywhere.
    expect(html).not.toMatch(/stroke="#FFFFFF"/);
  });

  it('outlines the cup so it reads on the INK Sauces band as well as on cream', () => {
    const html = potHtml();
    // A cream halo under the ink line: an ink outline alone vanished on the ink band.
    expect(html).toMatch(/stroke="#FDEBDB" stroke-width="9"/);
    expect(html).toMatch(/stroke="#241F3A" stroke-width="5"/);
  });
});

