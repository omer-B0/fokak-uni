import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// NO BLACK ANYWHERE (owner, 2026-11-30, round 8 — extending round 4's "ink is out"): navy #241F3A is the dark colour,
// in the storefront, the admin, the POS, the artwork and the masks. THE EXCEPTION LIST IS EMPTY. This fails on any ink
// (#08070C, `fokak-ink`, `PALETTE.ink` — round 4's version missed that one: it painted the coin and the stickers ink),
// pure or near-black hex (every channel ≤ 0x30), Tailwind's black and gray-900 classes, and rgb(0,0,0). Alpha masks use
// WHITE (any opaque colour works there); the coin's luminance mask cuts its hole with even-odd instead of a black fill.
const root = resolve(process.cwd());
const SCAN = ['src', 'public/patterns', 'tailwind.config.ts', 'index.html'];
// `%23` is `#` URL-encoded — the brand cursor's SVG lives in a data: URL, and its ink hid there past round 8's sweep.
const NEAR_BLACK = /(?:#|%23)([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g;
const BANNED = /fokak-ink\b|PALETTE\.ink\b|\b(?:bg|text|border|ring|fill|stroke|from|to|via|outline|divide|decoration|shadow)-(?:black|gray-9\d\d|neutral-9\d\d|slate-9\d\d|zinc-9\d\d|stone-9\d\d)\b|rgba?\(\s*0\s*,\s*0\s*,\s*0\b|rgb\(0 0 0\b/;
function isNearBlack(hex: string) {
  const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex;
  return [0, 2, 4].every((i) => parseInt(full.slice(i, i + 2), 16) <= 0x30);
}
function files(path: string): string[] {
  const abs = join(root, path);
  if (!statSync(abs).isDirectory()) return [path];
  return readdirSync(abs).flatMap((name) => (name === '__tests__' ? [] : files(join(path, name))));
}
const sources = SCAN.flatMap(files).filter((path) => /\.(tsx?|css|svg|json|html)$/.test(path));

describe('no black anywhere', () => {
  it('scans the storefront, admin, POS, artwork and config — and finds things to scan', () => {
    expect(sources.length).toBeGreaterThan(150);
    expect(sources).toContain('public/patterns/fokak-pattern.svg');
  });
  it('no ink, black or near-black — and NO exceptions', () => {
    const offenders: string[] = [];
    for (const path of sources) {
      readFileSync(join(root, path), 'utf8')
        .split('\n')
        .forEach((line, i) => {
          const near = [...line.matchAll(NEAR_BLACK)].map((m) => m[1]!).filter(isNearBlack);
          if (near.length || BANNED.test(line)) offenders.push(`${relative(root, join(root, path))}:${i + 1} ${line.trim().slice(0, 90)}`);
        });
    }
    expect(offenders).toEqual([]);
  });
});
