import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// THE ADMIN PANEL AND THE POS ARE SEPARATE CHUNKS (2026-09-28): a storefront visitor downloads neither. That
// holds only while nothing on the storefront side imports them STATICALLY — one stray import pulls the whole
// area (and what it imports) back into the main bundle. router.tsx reaches them through dynamic import() of
// their chunk entries only.
const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : files(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

const AREAS = [
  'features/admin/',
  'features/pos/',
  'components/admin/',
  'lib/adminApiClient',
  'lib/staffApiClient',
  'stores/adminAuth',
  'stores/staffAuth',
  'stores/posSession',
  'lib/posQueue',
];
// A file that is itself part of an area may import the rest of it.
const insideAnArea = (file: string) => AREAS.some((area) => relative(SRC, file).startsWith(area));

describe('the storefront bundle boundary', () => {
  it('no storefront file statically imports the admin panel or the POS', () => {
    const offenders: string[] = [];
    for (const file of files(SRC)) {
      if (insideAnArea(file)) continue;
      const source = readFileSync(file, 'utf-8');
      for (const match of source.matchAll(/^\s*import\s[^;]*?from\s+['"]([^'"]+)['"]/gm)) {
        const specifier = match[1]!;
        if (!specifier.startsWith('.')) continue;
        const rel = relative(SRC, resolve(dirname(file), specifier));
        if (AREAS.some((area) => rel.startsWith(area))) offenders.push(`${relative(SRC, file)} → ${specifier}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('the router reaches both areas through dynamic imports of their chunk entries', () => {
    const router = readFileSync(join(SRC, 'router.tsx'), 'utf-8');
    expect(router).toContain("import('./features/admin/chunk')");
    expect(router).toContain("import('./features/pos/chunk')");
  });
});
