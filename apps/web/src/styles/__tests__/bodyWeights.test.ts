import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// THE TYPE PASS, SITE-WIDE (owner, 2026-11-28): Montserrat is the BODY face, Baloo 2 the display face (headings and
// product names — never moved to Montserrat). On the body face: no 600; 500 supporting and small text; 700 labels;
// 800 prices. Arabic (Cairo) keeps its own weights: every change is a `latin:` class. Measured in a real browser on
// Build a Box, the product page, cart, checkout, About, Contact, Track Order and sign-in (every heading Baloo 2,
// nothing at 600), then fixed where a weight broke the rule.
const src = resolve(process.cwd(), 'src');
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return ['__tests__', 'admin', 'pos'].includes(name) ? [] : files(path);
    return name.endsWith('.tsx') ? [path] : [];
  });
const read = (path: string) => readFileSync(resolve(src, path), 'utf8');

describe('no 600 on the Latin body face', () => {
  it('every storefront font-semibold carries a latin: weight that is not 600', () => {
    for (const file of files(src)) {
      for (const cls of read(file).match(/className=(?:"[^"]*"|\{`[^`]*`\})/g) ?? []) {
        if (!/\bfont-semibold\b/.test(cls) || /\bfont-display\b/.test(cls)) continue;
        expect(cls, file).toMatch(/latin:font-(medium|bold|extrabold)\b/);
      }
    }
  });
});

describe('the measured fixes', () => {
  it.each([
    // The one supporting line that stays BOLD: it sits on the purple band, where only large text may (20px needs bold).
    ['features/box-builder/BoxBuilderPage.tsx', /max-w-md text-xl font-bold text-white">\{t\('boxBuilder\.subtitle'\)\}/, 'the hero line stays bold: on a band'],
    ['features/box-builder/BoxBuilderPage.tsx', /text-sm font-bold latin:font-extrabold" style=\{\{ color: HOVER_FILL\[surface\]\.label \}\}>\s*\{formatMoney\(box\.basePriceMinor/, 'a size price: 800'],
    ['features/box-builder/BoxBuilderPage.tsx', /text-xs font-extrabold latin:font-bold text-fokak-cream">\{variantLabel\}/, 'a size chip is a label: 700'],
    ['features/catalog/SizeChooser.tsx', /font-bold latin:font-extrabold text-fokak-purple">\{formatMoney\(variant\.priceMinor/, 'a price: 800 (the size list moved here from the product page, 2026-12-01)'],
    ['features/cart/CartPage.tsx', /font-bold latin:font-extrabold text-fokak-purple">\s*\{formatMoney\(variant\.priceMinor/, 'a line price: 800'],
    ['components/ui/MinOrderNudge.tsx', /text-sm font-bold latin:font-medium/, 'small text: 500'],
  ])('%s — %s', (file, pattern) => {
    expect(read(file)).toMatch(pattern);
  });
});
