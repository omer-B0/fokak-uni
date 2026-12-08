import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// A BUTTON PRESSED AGAIN AND AGAIN NEVER MOVES (owner, 2026-12-02: "the card may move; the button may not"). Measured in
// a real browser: Build a Box's + left the pointer after the first press (the page scroll-anchored on a decoration and
// moved 46px), so presses 2–5 hit nothing. scripts/browser-audit.mjs presses it for real; this pins the rules.
const here = dirname(fileURLToPath(import.meta.url));
const read = (path: string) => readFileSync(resolve(here, '..', '..', path), 'utf-8');

describe('repeat-press controls never move', () => {
  const css = read('styles/index.css');

  it('no decoration (aria-hidden) is ever the scroll anchor', () => {
    expect(css).toMatch(/\[aria-hidden='true'\]\s*\{\s*overflow-anchor:\s*none;/);
  });

  it('[data-repeat-press] cancels every lift and press movement', () => {
    const block = css.slice(css.indexOf('[data-repeat-press],'), css.indexOf('}', css.indexOf('[data-repeat-press],')));
    for (const rule of ['translate: none !important', 'scale: none !important', 'transform: none !important']) expect(block).toContain(rule);
    expect(block).toContain('[data-repeat-press]:active');
    expect(block).toContain('[data-repeat-press][data-pressed]');
  });

  it('pressing the card\'s − or + does not press the card (the card shrinking carried the button with it)', () => {
    expect(css).toContain('html.brand-cursor [data-product-card]:active:not(:has([data-repeat-press]:active))');
    expect(css).not.toMatch(/html\.brand-cursor \[data-product-card\]:active \{/);
  });

  it('Build a Box keeps its + under the pointer: no page scroll on a new box, no line that appears above the rows', () => {
    const builder = read('features/box-builder/BoxBuilderPage.tsx');
    expect(builder).not.toMatch(/\??\.scrollIntoView/); // a CALL — the comment saying what it was is fine
    expect(builder).toContain('strip.scrollBy?.({ left: by');
    expect(builder).toMatch(/keep\.mark\(\);\s*onClick\(\);/);
    expect(builder).toContain('data-copy-placeholder');
    expect(builder).toMatch(/className="mb-2 flex min-h-6 items-center justify-between/);
  });

  it('every repeat-press control carries the marker, and Build a Box\'s steppers no longer sink', () => {
    const builder = read('features/box-builder/BoxBuilderPage.tsx');
    const stepButton = builder.slice(builder.indexOf('const STEP_BUTTON'), builder.indexOf('function Stepper('));
    expect(stepButton).toContain('data-repeat-press');
    expect(stepButton).not.toMatch(/scale-90|hover-grow/);
    const card = read('features/catalog/CatalogCard.tsx');
    expect(card.match(/data-repeat-press/g)).toHaveLength(2);
    const chooser = read('features/catalog/SizeChooser.tsx');
    expect(chooser.match(/data-repeat-press/g)).toHaveLength(2);
  });
});
