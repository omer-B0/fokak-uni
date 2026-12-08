import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// EVERY CONTROL ANSWERS A HOVER (owner, 2026-11-28): the category row's chips (the selected one did nothing at all), the
// header's home coin, the product names on the cards, the builder's steppers, the team button and every underlined
// text link had no hover state — found by forcing :hover on every link and button in a real browser. Each now gets a
// small, quiet answer that is not a colour change.
const src = resolve(process.cwd(), 'src');
const read = (path: string) => readFileSync(resolve(src, path), 'utf8');
const css = read('styles/index.css');
const hoverBlocks = css.match(/@media \(hover: hover\) \{([\s\S]*?)\n\}/g)?.join('\n') ?? '';

describe('the quiet hover', () => {
  // EVERYTHING CLICKABLE ANSWERS (owner, 2026-11-30, round 4): ONE lift, ONE press, defined once.
  it('one lift — the same distance and curve for every clickable — only where a pointer hovers and motion is allowed', () => {
    expect(css).toMatch(/:root \{\s*--lift-y: -3px;\s*--lift-ms: 160ms;\s*--lift-ease: cubic-bezier\(0\.2, 0\.8, 0\.2, 1\);\s*--press-scale: 0\.96;/);
    expect(css).toMatch(/@media \(hover: hover\) and \(prefers-reduced-motion: no-preference\) \{\s*html\.brand-cursor :is\(a\[href\], button:not\(:disabled\)[^)]*\):hover,[\s\S]*?\{\s*translate: 0 var\(--lift-y\);/);
    // No other hover movement: no scale-grow and no other distance anywhere in the hover rules.
    expect(hoverBlocks).not.toMatch(/scale: 1\.0\d/);
    expect(hoverBlocks).not.toMatch(/translate: 0 -\dpx/);
  });

  it('the press is the same everywhere and survives reduced motion; the lift does not', () => {
    expect(css).toMatch(/html\.brand-cursor :is\(a\[href\], button:not\(:disabled\)[^)]*\):active,[\s\S]*?\{\s*scale: var\(--press-scale\);/);
    const reduce = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce) {\n  html.brand-cursor :is('));
    expect(reduce).toMatch(/transition-property: color, background-color, border-color, box-shadow, opacity, filter !important;/);
  });

  it.each([
    ['features/catalog/CategorySelector.tsx', /className=\{`hover-lift flex w-\[6\.25rem\]/],
    ['components/layout/Layout.tsx', /className="hover-grow flex items-center rounded-full" data-home-lockup/],
    ['features/onboarding/WelcomeMascot.tsx', /className="hover-grow pointer-events-auto/],
    ['features/catalog/ProductCard.tsx', /className=\{`link-pop inline-block rounded-sm \$\{colours\.titleHover\}`\}/],
  ])('%s carries it', (file, pattern) => {
    expect(read(file)).toMatch(pattern);
  });
  // THE ONE EXCEPTION (owner, 2026-12-02: "the card may move; the button may not"): a control pressed again and again —
  // Build a Box's steppers — takes no lift and no sink; its hover and press are colour only (styles/__tests__/repeatPress.test.ts).
  it('Build a Box\'s step buttons are repeat-press controls: no lift, colour only', () => {
    const builder = read('features/box-builder/BoxBuilderPage.tsx');
    expect(builder).toMatch(/'rounded-full border-2 border-fokak-purple\/25[^']*transition-colors/);
    expect(builder).toMatch(/data-pressed=\{pressed \|\| undefined\}\s*data-repeat-press/);
  });
});

// NO UNDERLINE ON HOVER, ANYWHERE IN THE STOREFRONT (owner — Omar, 2026-11-29: "screams cheap and lazy"). A text link's
// hover is a colour shift and a 2px rise (`.link-pop`, its hover colour in --link-hover); a link that is ALWAYS underlined
// (inline links in sentences) keeps the line and gets the same hover.
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return ['__tests__', 'admin', 'pos'].includes(name) ? [] : files(path);
    return name.endsWith('.tsx') ? [path] : [];
  });
describe('no underline on hover', () => {
  it('no storefront class draws an underline on hover, and the stylesheet draws none either', () => {
    for (const file of files(src)) expect(readFileSync(file, 'utf8'), file).not.toMatch(/hover:underline|hover:decoration-/);
    for (const rule of css.replace(/\/\*[\s\S]*?\*\//g, '').match(/[^{}]+\{[^{}]*\}/g) ?? []) {
      if (/:hover/.test(rule.slice(0, rule.indexOf('{')))) expect(rule).not.toMatch(/text-decoration/);
    }
  });

  it('every always-underlined storefront link answers a hover with the colour-and-rise', () => {
    for (const file of files(src)) {
      for (const cls of readFileSync(file, 'utf8').match(/className="[^"]*\bunderline\b[^"]*"/g) ?? []) {
        expect(cls, file).toMatch(/\blink-pop\b/);
      }
    }
  });

  it('text links keep their colour from --link-hover; their rise is the one shared lift', () => {
    expect(hoverBlocks).toMatch(/\.link-pop:hover \{\s*color: var\(--link-hover, currentColor\);\s*\}/);
    expect(css).toMatch(/\.link-pop:hover,\s*\.text-lift:hover \{\s*translate: 0 var\(--lift-y\);/);
  });
});
