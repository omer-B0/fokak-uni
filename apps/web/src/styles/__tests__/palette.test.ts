import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import tailwindConfig from '../../../tailwind.config';
import { PALETTE } from '../../lib/palette';

// The brand palette lives in three places that cannot import each other —
// tailwind.config.ts (classes), styles/index.css (raw-CSS spots such as the focus
// ring) and the mascot colour module (SVG fills). It has drifted before: the CSS
// copy once kept an old cream and was missing two colours entirely. This fails the
// gate the moment any copy disagrees.
const fokak = (tailwindConfig.theme!.extend!.colors as { fokak: Record<string, string> }).fokak;
const css = readFileSync(resolve(process.cwd(), 'src/styles/index.css'), 'utf-8');

function cssVar(name: string): string {
  const match = css.match(new RegExp(`--color-fokak-${name}:\\s*(#[0-9a-fA-F]{6})`));
  if (!match) throw new Error(`--color-fokak-${name} missing from index.css`);
  return match[1]!.toUpperCase();
}

describe('brand palette copies agree', () => {
  it.each(Object.keys(fokak))('index.css --color-fokak-%s matches tailwind.config.ts', (name) => {
    expect(cssVar(name)).toBe(fokak[name]!.toUpperCase());
  });

  it('lib/palette.ts (used for runtime contrast maths) matches tailwind.config.ts', () => {
    for (const [name, hex] of Object.entries(PALETTE)) expect(hex.toUpperCase()).toBe(fokak[name]!.toUpperCase());
  });
});
