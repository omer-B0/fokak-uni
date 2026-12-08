import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { contrastRatio, DERIVED, PALETTE } from '../../../lib/palette';
import { HOVER_FILL, type FillSurface } from '../HoverFill';

// THE HOVER IS A COLOUR SHIFT AND A SMALL SCALE (owner, 2026-11-28) — the pattern-on-hover reveal is gone, everywhere.
const here = dirname(fileURLToPath(import.meta.url));
const src = resolve(here, '../../..');
const css = readFileSync(resolve(src, 'styles/index.css'), 'utf-8');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : files(path);
    return /\.(tsx?|css)$/.test(name) ? [path] : [];
  });
}

describe('every hover colour keeps its label readable, at rest and hovered', () => {
  it.each(Object.keys(HOVER_FILL) as FillSurface[])('%s: 4.5:1 or better both ways', (surface) => {
    const { hex, label, hover } = HOVER_FILL[surface];
    expect(contrastRatio(hex, label)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(hover, label)).toBeGreaterThanOrEqual(4.5);
  });

  it('shifts to a DIFFERENT colour, from the brand six or their derived shades only', () => {
    const allowed = new Set([...Object.values(PALETTE), ...Object.values(DERIVED)].map((hex) => hex.toUpperCase()));
    for (const { hex, hover } of Object.values(HOVER_FILL)) {
      expect(hover.toUpperCase()).not.toBe(hex.toUpperCase());
      expect(allowed.has(hex.toUpperCase())).toBe(true);
      expect(allowed.has(hover.toUpperCase())).toBe(true);
    }
  });
});

describe('the hover actually happens, and only where a pointer hovers', () => {
  it('the layer carries no inline background colour (it would beat the hover rule)', () => {
    const tsx = readFileSync(resolve(here, '../HoverFill.tsx'), 'utf-8');
    expect(tsx).not.toMatch(/backgroundColor/);
  });

  it('the stylesheet shifts the colour on hover inside (hover: hover) and on keyboard focus', () => {
    const hoverBlocks = css.match(/@media \(hover: hover\) \{([\s\S]*?)\n\}/g)?.join('\n') ?? '';
    const outside = css.replace(/@media \(hover: hover\) \{[\s\S]*?\n\}/g, '').replace(/@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\n\}/g, '');
    expect(hoverBlocks).toMatch(/\.group:hover \[data-hover-fill\] \{\s*background-color: var\(--fill-hover\)/);
    expect(outside).not.toMatch(/\.group:hover\b[^{]*\[data-hover-fill\]/);
    expect(outside).toMatch(/\.group:focus-visible \[data-hover-fill\] \{\s*background-color: var\(--fill-hover\)/);
  });

  // A1 (2026-11-29: the nav "holds the large size, then snaps back"): NO hover may hang off :has() — an engine may
  // re-evaluate it lazily — and nothing may animate font-size. The grow is `.hover-pop`, on the element itself, with ONE
  // transition (the same both ways).
  it('no hover rule uses :has(), and nothing transitions or changes font-size on hover', () => {
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, '').match(/[^{}]+\{[^{}]*\}/g) ?? [];
    for (const rule of rules) {
      const selector = rule.slice(0, rule.indexOf('{'));
      if (/:hover/.test(selector)) {
        expect(selector, selector).not.toMatch(/:has\(/);
        expect(rule, selector).not.toMatch(/font-size|letter-spacing/);
      }
      expect(rule).not.toMatch(/transition[^;]*font-size/);
    }
  });

  it('.hover-pop is now the one shared lift (2026-11-30): no grow, one transition', () => {
    expect(css).toMatch(/\.hover-pop:hover,\s*\.link-pop:hover,\s*\.text-lift:hover \{\s*translate: 0 var\(--lift-y\);/);
    expect(css).not.toMatch(/\.hover-pop:hover \{\s*scale:/);
  });

  it('reduced motion drops the lift, never the colour shift', () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*html\.brand-cursor :is\([^\n]*\),\s*\.hover-lift,\s*\.hover-grow,\s*\.hover-pop,\s*\.link-pop,\s*\.text-lift \{\s*transition-property: color, background-color/);
  });

  it('the nav does not grow: its pill colour carries the hover', () => {
    const layout = readFileSync(resolve(src, 'components/layout/Layout.tsx'), 'utf-8');
    const navBase = layout.slice(layout.indexOf('const NAV_LINK_BASE ='), layout.indexOf('const NAV_LINK_CLASS'));
    expect(navBase).not.toMatch(/hover-pop|scale/);
  });
});

describe('no pattern is revealed on hover anywhere', () => {
  it('the reveal component and its rules are gone from the source', () => {
    for (const file of files(src)) {
      const text = readFileSync(file, 'utf-8');
      expect(text, file).not.toMatch(/data-reveal-(solid|pattern)|import PatternReveal/);
    }
  });

  // The product lift (ProductLift.tsx) was deleted with the product page's "More …" row (2026-12-02).
});
