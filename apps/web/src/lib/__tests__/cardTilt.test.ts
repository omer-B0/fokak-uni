import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cardOffset, cardTilt, TILT_STEPS } from '../cardTilt';

// ORGANIZED RANDOMNESS, NEVER RANDOM (owner, 2026-11-28): the landing grid and Build a Box's step 2 stagger and tilt —
// deterministically. A card that moves between renders is a bug, not personality.
const src = resolve(process.cwd(), 'src');
const read = (path: string) => readFileSync(resolve(src, path), 'utf8');

describe('a card tilts by its own id', () => {
  it('between −3° and +3° (pushed 2026-11-29), never 0, always the same for the same id', () => {
    const ids = Array.from({ length: 200 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
    for (const id of ids) {
      const tilt = cardTilt(id);
      expect(tilt).toBeGreaterThanOrEqual(-3);
      expect(tilt).toBeLessThanOrEqual(3);
      expect(tilt).not.toBe(0);
      expect(cardTilt(id)).toBe(tilt);
    }
    // It uses the whole range, both ways.
    expect(new Set(ids.map(cardTilt)).size).toBe(TILT_STEPS.length);
  });

  it('pins known values, so a change to the hash (which would re-tilt every card) is deliberate', () => {
    expect(['box-card:cookies', 'a', 'b', 'product-1'].map(cardTilt)).toEqual([2.25, 0.75, 1.5, 2.25]);
    expect(['a', 'b', 'product-1'].map(cardOffset)).toEqual([48, 24, 0]);
    const code = read('lib/cardTilt.ts').replace(/^\s*\/\/.*$/gm, '');
    expect(code).not.toMatch(/Math\.random|Date\.now|performance\.now/);
  });

  it('both grids take the tilt from the id, never from the position', () => {
    expect(read('features/catalog/ProductGrid.tsx')).toMatch(/cardTilt\(product\.id\)/);
    expect(read('features/box-builder/BoxBuilderPage.tsx')).toMatch(/cardTilt\(variant\.id\)/);
    expect(read('features/box-builder/BoxBuilderPage.tsx')).not.toMatch(/ITEM_SCATTER/);
  });
});

describe('the stagger', () => {
  const css = read('styles/index.css');
  it('drops alternate columns (48/56px) plus each card’s own offset, insets alternate cards on a phone, moving nothing in the layout', () => {
    expect(css).toMatch(/\.stagger-grid > li \{\s*rotate: var\(--tilt, 0deg\);[\s\S]*?translate: var\(--inset-x, 0\) calc\(var\(--stagger-y, 0px\) \+ var\(--jitter-y, 0px\) \+ var\(--lift, 0px\)\);/);
    expect(css).toMatch(/@media \(min-width: 640px\) and \(max-width: 1023px\) \{\s*\.stagger-grid > li:nth-child\(2n\) \{\s*--stagger-y: 4rem;/);
    expect(css).toMatch(/@media \(min-width: 1024px\) \{\s*\.stagger-grid > li:nth-child\(3n \+ 2\) \{\s*--stagger-y: 5rem;/);
    // A phone's cards lie down and fill the width (2026-11-30): a small inset and half the tilt.
    expect(css).toMatch(/\.stagger-grid > li:nth-child\(odd\) \{\s*--inset-x: -0\.4rem;/);
    expect(css).toMatch(/rotate: calc\(var\(--tilt, 0deg\) \* 0\.5\);/);
    expect(css).toMatch(/@media \(min-width: 640px\) \{\s*\.stagger-grid-2 > li:nth-child\(2n\) \{\s*--stagger-y: 2rem;/);
  });

  it('the grid columns match the stagger rules (1 / 2 from sm / 3 from lg), with very wide gaps (2026-11-29; wider again 2026-11-30)', () => {
    expect(read('features/catalog/ProductGrid.tsx')).toMatch(/stagger-grid grid grid-cols-1 justify-items-center gap-x-16 gap-y-5 pb-16 sm:grid-cols-2 sm:gap-y-28 lg:grid-cols-3 lg:gap-x-12 lg:gap-y-36 xl:gap-x-20/);
  });

  it('the section headings stay straight — the steady anchor', () => {
    const grid = read('features/catalog/ProductGrid.tsx');
    const heading = grid.slice(grid.indexOf('<h2'), grid.indexOf('</h2>'));
    expect(heading).not.toMatch(/rotate|tilt|translate/);
  });
});
