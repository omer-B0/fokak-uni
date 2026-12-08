import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// SHADOWS ARE NAVY (owner, 2026-12-02). Round 4 made shadows purple because purple was the darkest colour the palette had;
// navy #241F3A came later and is darker, and a purple card with a purple shadow read as a smeared edge, not a card lifting
// off the page. The RULE changed — not a purple-card special case: every storefront shadow, hard or soft, is navy.
// Admin and POS keep their own plain styling (out of scope, like the ink rule).
const src = resolve(process.cwd(), 'src');
const PURPLE = /#471E87|#351664|#3C1A73|var\(--color-fokak-purple\)|rgba\(71,\s*30,\s*135,/i;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' || /features\/(admin|pos)$/.test(path) ? [] : files(path);
    return /\.(tsx?|css)$/.test(name) ? [path] : [];
  });
}

function shadows(text: string): string[] {
  return [
    ...text.matchAll(/(?:drop-)?shadow-\[[^\]]*\]/g),
    ...text.matchAll(/box-shadow\s*:[^;{}]*;/g),
    ...text.matchAll(/text-shadow\s*:[^;{}]*;/g),
    ...text.matchAll(/boxShadow\s*:\s*[`'"][^`'"]*/g),
  ].map((match) => match[0]);
}

describe('every storefront shadow is navy, never purple', () => {
  it('no shadow anywhere in the storefront names a purple', () => {
    const found = files(src).flatMap((file) => shadows(readFileSync(file, 'utf8')).filter((shadow) => PURPLE.test(shadow)).map((shadow) => `${relative(src, file)}: ${shadow}`));
    expect(found).toEqual([]);
  });

  it('the hard card shadow and the sticker are navy', () => {
    expect(readFileSync(join(src, 'components/ui/Card.tsx'), 'utf8')).toMatch(/shadow-\[4px_4px_0_#241F3A\]/);
    expect(readFileSync(join(src, 'styles/index.css'), 'utf8')).toMatch(/\.sticker \{[^}]*box-shadow: 3px 3px 0 #241F3A;/);
  });

  it('can fail: a purple shadow is caught', () => {
    expect(shadows('<div className="shadow-[4px_4px_0_#471E87]" />').some((shadow) => PURPLE.test(shadow))).toBe(true);
    expect(shadows('.x { box-shadow: 0 1px 2px rgba(71, 30, 135, 0.1); }').some((shadow) => PURPLE.test(shadow))).toBe(true);
  });
});
