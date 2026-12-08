import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import SectionWave, { mirrorFor, WAVE_EDGE, WAVE_HEIGHT } from '../SectionWave';

// THE DIVIDER IS ONE FIXED, HAND-TUNED SHAPE (owner, 2026-11-28) — see SectionWave.tsx for the rules.
const src = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const nums = (d: string) => [...d.matchAll(/-?\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));

/** The edge's anchor points (every third pair after the M), and each segment's control points. */
function segments() {
  const [mx, my] = nums(WAVE_EDGE.split(' C')[0]!);
  let prev: [number, number] = [mx!, my!];
  return WAVE_EDGE.split(' C').slice(1).map((seg) => {
    const [c1x, c1y, c2x, c2y, x, y] = nums(seg) as [number, number, number, number, number, number];
    const out = { from: prev, c1: [c1x, c1y], c2: [c2x, c2y], to: [x, y] as [number, number] };
    prev = [x, y];
    return out;
  });
}

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : files(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

describe('the divider', () => {
  it('is ONE literal path: nothing generates it, nothing random or seeded anywhere near it', () => {
    const tsx = readFileSync(resolve(src, 'components/ui/SectionWave.tsx'), 'utf-8').replace(/^\s*\/\/.*$/gm, '');
    expect(tsx).not.toMatch(/Math\.random|mulberry|rng\(|seed|profiles/i);
    expect(WAVE_EDGE).toMatch(/^M[\d,. C]+$/);
  });

  it('draws the identical path every time, in both orientations', () => {
    for (const props of [{}, { flip: true }, { mirror: true }, { flip: true, mirror: true }]) {
      const a = render(<SectionWave {...props} />).container.querySelectorAll('path')[1]!.getAttribute('d');
      const b = render(<SectionWave {...props} />).container.querySelectorAll('path')[1]!.getAttribute('d');
      expect(a).toBe(WAVE_EDGE);
      expect(b).toBe(WAVE_EDGE);
    }
  });

  it('has 3 to 5 large lobes across the width and no small-scale detail', () => {
    const anchors = [segments()[0]!.from, ...segments().map((s) => s.to)];
    const ys = anchors.map(([, y]) => y);
    // Crests: anchors higher (smaller y) than both neighbours.
    const crests = ys.filter((y, i) => i > 0 && i < ys.length - 1 && y < ys[i - 1]! && y < ys[i + 1]!);
    expect(crests.length).toBeGreaterThanOrEqual(3);
    expect(crests.length).toBeLessThanOrEqual(5);
    // Every rise or fall between neighbouring anchors is LARGE: at least 30 units of 100 (anything smaller is detail).
    for (let i = 1; i < anchors.length - 1; i += 1) expect(Math.abs(ys[i]! - ys[i - 1]!)).toBeGreaterThanOrEqual(30);
    // No anchor closer than 100 units (of 1440) to the next: nothing narrow.
    for (let i = 1; i < anchors.length; i += 1) expect(anchors[i]![0] - anchors[i - 1]![0]).toBeGreaterThanOrEqual(100);
    expect(anchors[0]![0]).toBe(0);
    expect(anchors.at(-1)![0]).toBe(1440);
  });

  it('is smooth: a horizontal tangent at every anchor, so no corner anywhere', () => {
    for (const { from, c1, c2, to } of segments()) {
      expect(c1[1]).toBe(from[1]);
      expect(c2[1]).toBe(to[1]);
    }
  });

  it('crest to trough is at least 40px at its smallest: 72px tall on a phone, 80px from sm', () => {
    expect(WAVE_HEIGHT).toBe('h-[4.5rem] sm:h-20');
    const ys = [segments()[0]!.from, ...segments().map((s) => s.to)].map(([, y]) => y);
    const interior = ys.slice(1, -1);
    const smallest = Math.min(...interior.slice(1).map((y, i) => Math.abs(y - interior[i]!)));
    expect((smallest / 100) * 80).toBeGreaterThanOrEqual(40);
    expect((smallest / 100) * 72).toBeGreaterThanOrEqual(40);
  });

  it('stretches to the section (all lobes on every screen) and keeps its black outline', () => {
    const svg = render(<SectionWave />).container.querySelector('svg')!;
    expect(svg.getAttribute('preserveAspectRatio')).toBe('none');
    const outline = svg.querySelectorAll('path')[1]!;
    expect(outline.getAttribute('stroke')).toBe('#471E87'); // ink is out (2026-11-30): the outline is purple
    expect(outline.getAttribute('vector-effect')).toBe('non-scaling-stroke');
  });

  it('only flips or mirrors — the same curve — and the mirror is decided by the colours, never at random', () => {
    expect(render(<SectionWave flip />).container.querySelector('svg')!.style.transform).toBe('scaleY(-1)');
    expect(render(<SectionWave mirror />).container.querySelector('svg')!.style.transform).toBe('scaleX(-1)');
    for (const [a, b] of [['purple', 'cream'], ['yellow', 'cream'], ['teal', 'cream']]) expect(mirrorFor(a!, b!)).toBe(mirrorFor(a!, b!));
  });

  it('every divider on the site is this component at this height; no caller picks its own shape', () => {
    for (const file of files(src)) {
      const text = readFileSync(file, 'utf-8');
      for (const use of text.match(/<SectionWave[^>]*>/g) ?? []) {
        expect(use, file).not.toMatch(/shape=|seed=/);
        expect(use, file).toMatch(/WAVE_HEIGHT/);
      }
    }
  });
});
