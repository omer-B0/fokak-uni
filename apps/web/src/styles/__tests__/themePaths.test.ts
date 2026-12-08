import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import resolveConfig from 'tailwindcss/resolveConfig';
import { describe, expect, it } from 'vitest';
import config from '../../../tailwind.config';

// 2026-10-05: the purple offset shadow on Build a Box's active box card (an arbitrary `shadow-[…]` using
// theme(colors.fokak HYPHEN purple)) was never
// generated — the build only WARNED ("contains an invalid theme value"), so the card lost its shadow silently.
// Not a hyphen problem: the palette is NESTED (colors.fokak.purple); `fokak-purple` is only the flattened name
// Tailwind gives utility classes. Every theme() path in the source must resolve in the real config.
describe('every theme() path in an arbitrary value exists', () => {
  const theme = resolveConfig(config).theme as Record<string, unknown>;
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
  const uses: Array<{ file: string; path: string }> = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) {
        if (name !== '__tests__') walk(full);
      } else if (/\.(tsx?|css)$/.test(name)) {
        for (const match of readFileSync(full, 'utf-8').matchAll(/theme\(\s*['"]?([a-zA-Z][\w.-]*)/g)) uses.push({ file: full, path: match[1]! });
      }
    }
  };
  walk(root);

  // At least one (2026-11-27: was "more than 5" — most uses were the menu bands' label shadows, which went with the
  // bands). It still cannot pass by checking nothing.
  it('finds the uses (so it cannot pass by checking nothing)', () => {
    expect(uses.length).toBeGreaterThan(0);
  });

  it('resolves each one', () => {
    const missing = uses.filter(({ path }) => {
      let node: unknown = theme;
      for (const part of path.split('.')) node = (node as Record<string, unknown> | undefined)?.[part];
      return node === undefined;
    });
    expect(missing.map(({ file, path }) => `${file.slice(root.length)}: theme(${path})`)).toEqual([]);
  });
});
