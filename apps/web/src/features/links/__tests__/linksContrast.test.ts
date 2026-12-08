import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// /links puts the brand pattern behind its words' surfaces (owner, 2026-10-19: "behind the cream buttons, never
// under the button text"). Checked the way PatternReveal's 55% floor was worked out (PatternReveal.test.ts): blend
// each surface over EVERY fill in the real artwork at that surface's opacity, and require 4.5:1 against the worst.
// Every surface is opaque today — the pattern only frames the ticket — so this pins that: make one translucent and
// it is re-measured here, not assumed. (Measured the same way, a cream plate would need 50% opacity for ink words
// over the pattern and 72% for the 80%-ink intro.)

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../');
const svg = readFileSync(resolve(root, 'public/patterns/fokak-pattern.svg'), 'utf-8');
const fills = [...new Set([...svg.matchAll(/fill="(#[0-9a-fA-F]{6})"/g)].map((m) => m[1]!.toLowerCase()))];

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
const luminance = (c: [number, number, number]) => {
  const f = (v: number) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
};
const ratio = (a: [number, number, number], b: [number, number, number]) => {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
const over = (surface: string, fill: string, alpha: number) => {
  const [s, f] = [rgb(surface), rgb(fill)];
  return [0, 1, 2].map((i) => s[i]! * alpha + f[i]! * (1 - alpha)) as [number, number, number];
};

// [what, surface, words, opacity of the surface over the pattern]. The intro line is ink at 80% on cream:
// measured as its blended colour.
const INK_80_ON_CREAM = '#384871';
const SURFACES: Array<[string, string, string, number]> = [
  ['button at rest: ink on cream', '#FDEBDB', '#241F3A', 1],
  ['button pressed: ink on yellow', '#FFD400', '#241F3A', 1],
  ['menu button: white on purple', '#471E87', '#FFFFFF', 1],
  ['title: purple on the cream ticket', '#FDEBDB', '#471E87', 1],
  ['intro: ink 80% on the cream ticket', '#FDEBDB', INK_80_ON_CREAM, 1],
];

describe('/links: no word is unreadable over the pattern', () => {
  it('reads the real artwork', () => {
    expect(fills.length).toBeGreaterThan(5);
  });

  it.each(SURFACES)('%s clears 4.5:1 over every fill in the artwork', (_what, surface, words, alpha) => {
    for (const fill of fills) {
      expect(ratio(rgb(words), over(surface, fill, alpha)), `${surface} at ${alpha} over ${fill}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
