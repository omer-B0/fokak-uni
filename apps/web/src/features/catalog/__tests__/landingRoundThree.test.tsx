import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import TeamMascot from '../../../components/mascots/TeamMascot';
import { groupByCategory } from '../../box-builder/BoxBuilderPage';
import { TAB_STYLE } from '../StickyCategoryTabs';

// Landing and Build a Box, round 3 (owner, 2026-11-30): figure and ground, the mascots out, the category panel, the
// text lift, the box option, Build a Box by category, the current page in the nav, the sizes, the phone.
const read = (path: string) => readFileSync(resolve(process.cwd(), 'src', path), 'utf8');
const css = read('styles/index.css');

describe('2 — figure and ground', () => {
  it('Build a Box rows are white with a SOFT PURPLE shadow; the MENU cards keep their own colours (round 4 undid white there)', () => {
    expect(css).toMatch(/\.lift-soft \{\s*box-shadow:\s*0 1px 2px rgba\(36, 31, 58, 0\.1\),\s*0 14px 30px -12px rgba\(36, 31, 58, 0\.42\);/);
    expect(read('features/box-builder/BoxBuilderPage.tsx')).toMatch(/lift-soft relative isolate flex items-center/);
    const card = read('features/catalog/ProductCard.tsx');
    expect(card).toMatch(/\$\{colours\.bg\} \$\{colours\.body\}/);
    expect(card).not.toMatch(/product-card lift-soft|bg-white/);
    expect(read('features/catalog/ProductQuickView.tsx')).toMatch(/\$\{colours\.bg\} \$\{colours\.body\}/);
  });
});

describe('4 — the characters are gone; the smiley takes their place', () => {
  it('every team face is the smiley, told apart by colour', () => {
    const { container: cookie } = render(<TeamMascot team="cookie" title="Team Cookie" />);
    const { container: brownie } = render(<TeamMascot team="brownie" />);
    expect(cookie.querySelector('[data-team-face="cookie"] circle')!.getAttribute('fill')).toBe('#FFD400');
    expect(cookie.querySelector('svg')!.getAttribute('aria-label')).toBe('Team Cookie');
    expect(brownie.querySelector('[data-team-face="brownie"] circle')!.getAttribute('fill')).toBe('#471E87');
  });
  it('the character art files are deleted; the corner buddy KEEPS its behaviour and steps aside over the chips', () => {
    for (const gone of ['CookieMascot', 'BrownieMascot', 'parts', 'poses', 'rig']) {
      expect(() => read(`components/mascots/${gone}.tsx`)).toThrow();
      expect(() => read(`components/mascots/${gone}.ts`)).toThrow();
    }
    const buddy = read('components/ui/MascotBuddy.tsx');
    expect(buddy).toMatch(/document\.querySelector\('\[data-category-selector\]'\)/);
    expect(buddy).toMatch(/data-buddy-hidden=/);
    expect(read('components/layout/Layout.tsx')).toMatch(/\{score && <MascotBuddy \/>\}/); // behaviour kept until the owner decides
  });
});

describe('5 and 6 — the category panel and the text lift', () => {
  it('centred, no full-width rule, three treatments for the owner to choose', () => {
    const tabs = read('features/catalog/StickyCategoryTabs.tsx');
    expect(tabs).toMatch(/\[justify-content:safe_center\]/);
    expect(tabs).not.toMatch(/border-b-\[/);
    expect(['capsule', 'pills', 'band']).toContain(TAB_STYLE);
    for (const style of ['capsule', 'pills', 'band']) expect(css).toContain(`.category-tabs[data-tab-style='${style}']`);
  });
  it('the hero headline does NOT move — it is not clickable (round 6 overrides round 3)', () => {
    expect(read('features/catalog/LandingHero.tsx')).not.toMatch(/text-lift/);
    expect(css).toMatch(/\.text-lift:hover \{\s*translate: 0 var\(--lift-y\);/);
    expect(css).toMatch(/html\[data-lift-style='pill'\] \[data-hero\] \.text-lift:hover/);
  });
});

describe('8 — Build a Box by category', () => {
  const v = (id: string, slug: string | null) => ({ id, productCategorySlug: slug, productCategoryNameEn: slug, productCategoryNameAr: slug });
  it('groups in menu order, keeping the catalogue order inside each; uncategorised last', () => {
    const groups = groupByCategory([v('a', 'brownies'), v('b', null), v('c', 'cookies'), v('d', 'brownies'), v('e', 'cookies')]);
    expect(groups.map((g) => g.slug)).toEqual(['cookies', 'brownies', null]);
    expect(groups[0]!.variants.map((x) => x.id)).toEqual(['c', 'e']);
    expect(groups[1]!.variants.map((x) => x.id)).toEqual(['a', 'd']);
  });
  it('one scrollable list with headings — never tabs', () => {
    const page = read('features/box-builder/BoxBuilderPage.tsx');
    expect(page).toMatch(/data-box-groups/);
    const groups = page.slice(page.indexOf('data-box-groups'), page.indexOf('</section>', page.indexOf('data-box-groups')));
    expect(groups).not.toMatch(/role="tab/);
  });
});

describe('9 — the current page in the nav', () => {
  it('every desktop and phone link and the cart icon carry aria-current from one rule', () => {
    const layout = read('components/layout/Layout.tsx');
    // 12, not 14 (owner, 2026-12-02): MENU is hidden on the menu page itself, so it is never the current page and
    // carries no aria-current — the two MENU links left the count.
    expect((layout.match(/aria-current=\{isCurrent\('/g) ?? []).length).toBeGreaterThanOrEqual(12);
    expect(layout).toMatch(/const onMenuPage = isCurrent\('\/#menu'\)/);
    expect(layout).toMatch(/if \(to === '\/orders\/lookup'\) return path\.startsWith\('\/orders'\);/);
  });
});

describe('10 and 11 — the sizes and the phone', () => {
  it('a wrapped last row of sizes is centred', () => {
    expect(read('features/catalog/BoxEntryBand.tsx')).toMatch(/data-box-sizes className="flex flex-wrap justify-center/);
  });
  it('the chip row peeks and fades at its end edge, mirrored in Arabic, not from md', () => {
    const row = read('features/catalog/CategorySelector.tsx');
    expect(row).toMatch(/\[mask-image:linear-gradient\(to_right,#000_82%,transparent\)\]/);
    expect(row).toMatch(/rtl:\[mask-image:linear-gradient\(to_left,#000_82%,transparent\)\]/);
    expect(row).toMatch(/md:\[mask-image:none\]/);
  });
  it('a tap answers: one press for every clickable, on touch and mouse alike (round 4 folded the touch-only rule in)', () => {
    // …except while its own − or + is the thing pressed (2026-12-02: a repeat-press button never moves).
    expect(css).toMatch(/html\.brand-cursor \[data-product-card\]:active:not\(:has\(\[data-repeat-press\]:active\)\) \{\s*scale: var\(--press-scale\);/);
    expect(css).not.toMatch(/@media \(hover: none\) \{[^}]*\.product-card:active/);
  });
  it('the phone smiley answers a tap with a line', () => {
    const hero = read('features/catalog/LandingHero.tsx');
    expect(hero).toMatch(/data-smiley-tap/);
    expect(hero).toMatch(/const tap = \(\) => \{/);
  });
  it('on a phone the product card lies down: photo at the start, words beside it', () => {
    expect(read('features/catalog/ProductCard.tsx')).toMatch(/flex h-full shrink-0 flex-row gap-3 [^`]*sm:flex-col/);
  });
});

// ONE SMILEY (owner, 2026-11-30, round 7): every smiley is the hero's face — the traced smile, OVAL eyes.
describe('one smiley', () => {
  it('the Smiley component draws the hero face: the traced smile and the two oval eyes, nothing else', async () => {
    const { default: Smiley } = await import('../../../components/ui/Smiley');
    const { SMILEY_EYES, SMILEY_PARTS } = await import('../../../lib/logoArt');
    const svg = render(<Smiley face="#FFD400" features="#471E87" />).container.querySelector('svg')!;
    expect([...svg.querySelectorAll('ellipse')].map((e) => Number(e.getAttribute('rx')))).toEqual(SMILEY_EYES.map((e) => e.rx));
    expect(svg.querySelectorAll('path')).toHaveLength(1);
    expect(svg.querySelector('path')!.getAttribute('d')).toBe(SMILEY_PARTS.smile);
  });
  it('no other hand-drawn face remains in the storefront', () => {
    expect(read('components/ui/Smiley.tsx')).not.toMatch(/M62 38 Q71 42 64 47/); // the old wink stroke
    expect(read('components/ui/BrandSmiley.tsx')).toMatch(/<Smiley /);
  });
});
