import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import type { ProductSummary } from '@fokak/shared';
import { LanguageProvider } from '../../../i18n/provider';
import type { MenuCategory } from '../../../lib/menuCategories';
import { SMILEY_PARTS } from '../../../lib/logoArt';
import { ProductMedia, secondImageFor } from '../CatalogCard';
import LandingHero from '../LandingHero';

// Round six (owner, 2026-11-29): the ring's items as one outlined blob tile coloured for what is behind it, the smiley's
// halo gone and its resting state defined, the second photo on hover, and the shapes never cut.
const read = (path: string) => readFileSync(resolve(process.cwd(), 'src', path), 'utf8');
const css = read('styles/index.css');
const cats = (): MenuCategory[] =>
  ['cookies', 'brownies', 'bites', 'cookie-fries', 'sauces', 'drinks'].map((slug, index) => ({ slug, nameEn: slug, nameAr: slug, sortOrder: index, products: [] })) as unknown as MenuCategory[];
const hero = () => {
  window.localStorage.setItem('fokak.language', 'en');
  return render(
    <MemoryRouter>
      <LanguageProvider>
        <LandingHero categories={cats()} selected="cookies" />
      </LanguageProvider>
    </MemoryRouter>,
  );
};
afterEach(() => window.localStorage.clear());

describe('A — each category is ONE outlined blob tile', () => {
  it('photo and name inside one clipped blob, with an ink outline and a hard ink shadow; never a circle', () => {
    const { container } = hero();
    const tile = container.querySelector('[data-ring-category="cookies"] [data-ring-tile]')!;
    expect(tile.querySelector('[style*="clip-path"]')!.textContent).toContain('cookies');
    expect(tile.querySelectorAll('path.stroke-fokak-purple').length).toBeGreaterThan(0); // ink is out (2026-11-30)
    expect(tile.querySelector('path.fill-fokak-purple')).not.toBeNull();
    expect(container.querySelectorAll('clipPath[id^="ring-blob-"]').length).toBeGreaterThanOrEqual(3);
    expect(read('features/catalog/LandingHero.tsx')).not.toMatch(/rounded-full[^"]*hero-ring-pic|hero-ring-pic[^"]*rounded-full/);
  });

  // FINAL ROUND (owner, 2026-11-29): the outline makes every tile its own object, so each wears its CATEGORY'S colour,
  // its name in that colour's pairing (teal/coral → ink, purple → yellow, yellow → purple); ring neighbours never match.
  it('each tile wears its category colour, and no two neighbours match', () => {
    const { container } = hero();
    const tones = [...container.querySelectorAll('[data-ring-tile]')].map((t) => t.getAttribute('data-ring-tile'));
    expect(tones).toEqual(['teal', 'orange', 'purple', 'orange', 'purple', 'yellow']);
    tones.forEach((tone, i) => expect(tone).not.toBe(tones[(i + 1) % tones.length]));
    const label = (slug: string) => container.querySelector(`[data-ring-category="${slug}"] [data-ring-label]`)!.className;
    expect(label('cookies')).toMatch(/text-fokak-navy/); // navy on teal (2026-11-30)
    expect(label('bites')).toMatch(/text-fokak-yellow/);
    expect(label('drinks')).toMatch(/text-fokak-purple/);
  });

  it('the tiles are bigger again (27% of the ring) — the heroes still are, since sizes went per category (2026-11-30)', () => {
    expect(read('features/catalog/LandingHero.tsx')).toMatch(/brownies: \{ x: \d+, y: \d+, size: (2[7-9]|3\d)/);
  });
});

describe('B — the smiley', () => {
  it('the purple halo is gone: the face is the disc — with a clean ink OUTLINE, no soft shadow — the eyes and the smile', () => {
    const svg = hero().container.querySelector('[data-hero-ring-box] [data-hero-smiley]')!;
    const paths = [...svg.querySelectorAll('path')].map((p) => p.getAttribute('d'));
    expect(paths).not.toContain(SMILEY_PARTS.ring);
    expect(svg.querySelectorAll('circle')).toHaveLength(1);
    const face = svg.querySelector('circle')!;
    expect(face.getAttribute('class')).toMatch(/stroke-fokak-purple/);
    expect(face.getAttribute('vector-effect')).toBe('non-scaling-stroke');
    expect(svg.getAttribute('class') ?? '').not.toMatch(/drop-shadow/);
  });

  it('rests with its eyes CENTRED, and comes home when the pointer leaves the hero or the window', () => {
    const tsx = read('features/catalog/LandingHero.tsx');
    expect(tsx).toMatch(/AT REST outside the hero[\s\S]*?node\.style\.setProperty\('--eye-x', '0px'\)/);
    expect(tsx).toMatch(/document\.addEventListener\('pointerout', away\)/);
    expect(css).toMatch(/\.smiley-eyes \{\s*transform: translate\(var\(--eye-x, 0px\), var\(--eye-y, 0px\)\);/);
  });

  it('interest replaces the growing smile: wide eyes and a lean, all inside no-preference', () => {
    expect(css).not.toMatch(/\.smiley-smile \{|data-smile-happy/);
    const block = css.slice(css.indexOf('THE SMILEY REACTS'));
    const body = block.slice(block.indexOf('@media (prefers-reduced-motion: no-preference) {'));
    expect(body.slice(0, body.indexOf('\n}\n'))).toMatch(/\[data-smiley-interested\] \.smiley-eye \{\s*transform: scale\(1\.12, 1\.35\);/);
  });
});

describe('C — the headline is a step bigger', () => {
  it('desktop up to 6.4rem (was 4.6), the brand line up to 1.2rem (was 0.9)', () => {
    const tsx = read('features/catalog/LandingHero.tsx');
    expect(tsx).toMatch(/lg:text-\[clamp\(3\.6rem,6\.2vw,6\.4rem\)\]/);
    expect(tsx).toMatch(/lg:text-\[clamp\(1rem,1\.2vw,1\.2rem\)\]/);
  });
});

describe('H — the second photo', () => {
  const product = (over: Partial<ProductSummary & { secondImageUrl: string | null }> = {}) =>
    ({ id: 'p', slug: 'p', nameEn: 'P', nameAr: 'P', imageUrl: '/products/cookie.webp', imageIsCutout: false, category: null, variants: [], ...over }) as unknown as ProductSummary;

  it('WITHOUT a second image the card draws exactly one photo — nothing to flicker, nothing empty', () => {
    const { container } = render(<ProductMedia product={product()} name="P" />);
    expect(container.querySelectorAll('img')).toHaveLength(1);
    expect(container.querySelector('[data-second-photo]')).toBeNull();
    expect(secondImageFor(product({ secondImageUrl: '' }))).toBeNull();
    expect(secondImageFor(product({ secondImageUrl: '/products/cookie.webp' }))).toBeNull(); // the same photo twice
  });

  it('WITH one, it is stacked over the first and crossfades in on a hovering pointer only', () => {
    const { container } = render(<ProductMedia product={product({ secondImageUrl: '/products/cookie_bites.webp' })} name="P" />);
    const second = container.querySelector('[data-second-photo]')!;
    expect(second.getAttribute('src')).toBe('/products/cookie_bites.webp');
    expect(second.className).toMatch(/absolute inset-0/);
    expect(css).toMatch(/\[data-second-photo\] \{\s*opacity: 0;\s*transition: opacity 220ms ease-out;/);
    const hoverBlocks = css.match(/@media \(hover: hover\) \{([\s\S]*?)\n\}/g)?.join('\n') ?? '';
    expect(hoverBlocks).toMatch(/\.product-card:hover \[data-second-photo\] \{\s*opacity: 1;/);
  });
});

describe('F — no shape is cut by a section edge', () => {
  it('the hero star is small and high enough to clear the divider', () => {
    expect(read('lib/patternWindows.ts')).toMatch(/hero: \[\{ shape: 'spark', x: 100, y: 8, size: 11,/);
  });
});

describe('the final round (owner, 2026-11-29)', () => {
  it('the lean is the same share of the face in every direction, so it works up and down too', () => {
    const tsx = read('features/catalog/LandingHero.tsx');
    expect(tsx).toMatch(/'--lean-x': `\$\{\(Math\.cos\(lookAt\) \* LEAN\)\.toFixed\(2\)\}%`/);
    expect(tsx).toMatch(/'--lean-y': `\$\{\(Math\.sin\(lookAt\) \* LEAN\)\.toFixed\(2\)\}%`/);
    expect(tsx).toMatch(/const LEAN = 4;/);
  });
  // Round 7 (2026-11-29): #menu starts at the HEADING again — on production's short lists the product-list target hid
  // the heading and sliced the box card (roundSeven.test.ts holds the rule now).
  it('#menu holds the heading, the box card and the products', () => {
    const grid = read('features/catalog/ProductGrid.tsx');
    expect(grid).toMatch(/id="menu"\s+data-product-grid=\{slug\}/);
    expect(grid.indexOf('id="menu"')).toBeLessThan(grid.indexOf('<h2 id="menu-heading"'));
  });
  it('the box option is a straight banner, not a card: no tilt, no cart-style sticker, and no card rises beside it (2026-11-30)', () => {
    const grid = read('features/catalog/ProductGrid.tsx');
    const box = grid.slice(grid.indexOf('function BoxCard'));
    expect(box).not.toMatch(/rotate/);
    expect(box).not.toMatch(/data-group-sticker|className="sticker/);
    expect(box).toMatch(/data-box-card-go/);
    expect(grid).not.toMatch(/data-lift-first=/);
  });
  it('figure and ground: Build a Box rows are WHITE on the cream page, soft purple shadow, no black outline (2026-11-30)', () => {
    // Superseded "no pure white … depth, not hue" (2026-11-29) by the owner's figure-and-ground rule (2026-11-30).
    expect(read('components/ui/Card.tsx')).toMatch(/const STOREFRONT_NEUTRAL =\s*'border-2 border-fokak-purple bg-fokak-cream text-fokak-purple shadow-\[4px_4px_0_#241F3A\]/);
    const builder = read('features/box-builder/BoxBuilderPage.tsx');
    expect(builder).toMatch(/backgroundColor: quantity > 0 && !isSoldOut \? HOVER_FILL\.yellow\.hex : '#FFFFFF'/);
    expect(builder).toMatch(/lift-soft relative isolate flex items-center/);
    expect(builder).not.toMatch(/border-\[3px\] border-fokak-(ink|purple) shadow-\[6px_6px_0_#(08070C|471E87)\]/);
    expect(builder).not.toMatch(/PALETTE\.teal/);
  });
});
