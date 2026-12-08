import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Round five (owner, 2026-11-29): the box card set apart, the shapes underneath, one typographic voice, less black,
// and a livelier smiley. Source-level checks; the browser audit and the screenshots cover what is painted.
const src = resolve(process.cwd(), 'src');
const read = (path: string) => readFileSync(resolve(src, path), 'utf8');
const css = read('styles/index.css');
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return ['__tests__', 'admin', 'pos'].includes(name) ? [] : files(path);
    return name.endsWith('.tsx') ? [path] : [];
  });

describe('E — the box card is a different kind of thing', () => {
  const grid = read('features/catalog/ProductGrid.tsx');
  it('is not in the grid at all, and spans the whole column (a banner, 2026-11-30)', () => {
    const list = grid.slice(grid.indexOf('<ul data-stagger-grid'), grid.indexOf('</ul>'));
    expect(list).not.toMatch(/<BoxCard/);
    expect(grid).toMatch(/\{withBoxCard && <BoxCard products=\{products\} \/>\}/);
    expect(grid).toMatch(/data-box-card\s+className="[^"]*\bw-full\b[^"]*items-center/);
    expect(grid).toMatch(/<li key=\{product\.id\} className="flex w-full sm:max-w-\[20rem\]"/);
  });
  it('keeps the four-up photo tray until the real box photo arrives', () => {
    expect(grid).toMatch(/Array\.from\(\{ length: 4 \}/);
  });
});

describe('F — the shapes underneath', () => {
  const grid = read('features/catalog/ProductGrid.tsx');
  const builder = read('features/box-builder/BoxBuilderPage.tsx');
  const shapes = read('components/ui/EdgeShapes.tsx');
  // Round 7 (2026-11-29): the shapes are placed from the section's MEASURED height (placeShapes; roundSeven.test.tsx
  // checks the geometry). Here: still behind the content, still bleeding from the side edges, still full strength.
  it('large shapes per page, behind the content (z-0 under z-10), never taking a click', () => {
    expect(shapes).toMatch(/pointer-events-none absolute inset-0 z-0/);
    expect(grid).toMatch(/<EdgeShapes preset="menu" \/>/);
    expect(grid).toMatch(/className="relative z-10 mx-auto max-w-6xl/);
    expect(builder).toMatch(/<EdgeShapes preset="builder" \/>\s*<div className="relative z-10 mx-auto max-w-4xl px-4">/);
  });
  it('bleed from the SIDE edges only, at full strength, never random', () => {
    expect(shapes).toMatch(/export const STRENGTH = 1;/);
    expect(shapes).toMatch(/insetInlineStart: offset/);
    expect(shapes).toMatch(/insetInlineEnd: offset/);
    expect(shapes).not.toMatch(/Math\.random/);
    expect(grid).toMatch(/overflow-x-clip bg-fokak-cream/);
  });
  it('cards carry the sticker edge — PURPLE since ink went (2026-11-30) — so a card never dissolves into a same-coloured shape', () => {
    const card = read('features/catalog/ProductCard.tsx');
    expect(card).toMatch(/product-card relative [^`]*border-\[3px\] border-fokak-purple shadow-\[6px_6px_0_#241F3A\]/);
    expect(card).not.toMatch(/product-card[^`]*(border-fokak-navy|bg-white)/);
  });
});

describe('G — one voice', () => {
  it('Baloo 2 (font-brand) appears only on page H1s and the hero headline', () => {
    for (const file of files(src)) {
      const text = readFileSync(file, 'utf8');
      for (const match of text.matchAll(/font-brand/g)) {
        const before = text.slice(Math.max(0, match.index! - 200), match.index);
        expect(before, file).toMatch(/<h1\b[^>]*$|<h1\s*\n\s*className=\{?`?$/);
      }
    }
  });
  it('in English the display class is the body face; Arabic keeps Baloo Bhaijaan 2 for both', () => {
    expect(css).toMatch(/html:not\(\[lang='ar'\]\) \{\s*--font-display: var\(--font-sans\);/);
    expect(css).toMatch(/--font-brand: 'Baloo 2', var\(--font-sans\);/);
    expect(css).toMatch(/html\[lang='ar'\] \{[\s\S]*?--font-display: 'Baloo Bhaijaan 2'[\s\S]*?--font-brand: 'Baloo Bhaijaan 2'/);
  });
});

describe('the follow-ups (owner, 2026-11-29)', () => {
  it('main is ALWAYS cream; a page ending on a band extends that band with a filler, never by painting main', () => {
    const layout = read('components/layout/Layout.tsx');
    expect(layout).toMatch(/<main ref=\{mainRef\} id="main-content" className="relative flex flex-1 flex-col bg-fokak-cream">/);
    expect(layout).toMatch(/data-page-end-fill className=\{`flex-1 \$\{footerSeam \? TONE_STYLE\[footerSeam\]\.bg : pageEnd!\.bg\}`\}/);
  });
  it('the product’s name in its quick view is the body face, like every other product name (the page is gone, 2026-12-02)', () => {
    const view = read('features/catalog/ProductQuickView.tsx');
    expect(view).toMatch(/<h2 id="quick-view-name" className=\{`font-display /);
    expect(view).not.toMatch(/font-brand/);
  });
});

describe('B2 — less black', () => {
  it('the pattern keeps only small ink accents (two shapes, was seven)', () => {
    const svg = readFileSync(resolve(process.cwd(), 'public/patterns/fokak-pattern.svg'), 'utf8');
    expect(svg.match(/fill="#241F3A"/g)).toHaveLength(2);
  });
  it('no category, band or picked size is an ink surface', () => {
    expect(read('lib/bands.ts')).toMatch(/sauces: 'purple'/);
    expect(read('features/catalog/CatalogPage.tsx')).toMatch(/<BoxEntryBand sizes=\{boxSizes\} band=\{\{ tone: 'purple' \}\} \/>/);
    expect(read('features/box-builder/BoxBuilderPage.tsx')).toMatch(/const surface = selected \? 'purple' : 'cream';/);
  });
});

describe('C — the hero ring', () => {
  const hero = read('features/catalog/LandingHero.tsx');
  it('the smiley’s shadow is subtle, and the items are bigger', () => {
    expect(hero).not.toMatch(/drop-shadow-\[/); // no soft shadow at all (2026-11-29): a clean outline instead
    // Item size is per category since 2026-11-30 (RING_LAYOUT): the two heroes are still at least the old 27%.
    expect(hero).toMatch(/cookies: \{ x: \d+, y: \d+, size: (2[7-9]|3\d)/);
  });
  it('three moments, each once per cause, none looping, all inside no-preference', () => {
    const block = css.slice(css.indexOf('THE SMILEY REACTS'));
    const reacts = block.slice(block.indexOf('@media (prefers-reduced-motion: no-preference) {'));
    const body = reacts.slice(0, reacts.indexOf('\n}\n'));
    expect(body).toMatch(/\[data-smiley-lively\] \.smiley-wink \{\s*animation: smiley-wink 440ms ease-in-out 1000ms 1 both;/);
    expect(body).toMatch(/\[data-hero-smiley\]\[data-smiley-interested\] \{\s*rotate: var\(--look-tilt, 0deg\);\s*translate: var\(--lean-x, 0%\) var\(--lean-y, 0%\);/);
    expect(body).toMatch(/\[data-hero-smiley\]\[data-smiley-yum='0'\] \{\s*animation: smiley-yum-a 560ms ease-out 1 both;/);
    expect(css.slice(css.indexOf('THE SMILEY REACTS'))).not.toMatch(/smiley-[a-z-]+ [^;]*infinite/);
  });
});
