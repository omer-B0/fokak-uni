import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Owner, 2026-10-06: "Remove the blob shape, everywhere. No replacement." — the navy-ringed organic blob filled with
// the pattern (menu hero ×2, the page heroes' gutters via GutterPattern, Build a Box). The component can no longer
// draw one, and nothing may ask it to.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const files: string[] = [];
const walk = (dir: string) => {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name !== '__tests__') walk(full);
    } else if (/\.tsx?$/.test(name)) files.push(full);
  }
};
walk(root);

describe('no pattern-filled blobs anywhere', () => {
  it('PatternBlob draws brand shapes only — no organic blob paths, no variant', () => {
    const source = readFileSync(join(root, 'components/ui/PatternBlob.tsx'), 'utf-8');
    expect(source).not.toMatch(/BLOB_PATHS|variant/);
  });

  it('every PatternBlob in the app names a brand shape, and GutterPattern is gone', () => {
    for (const file of files) {
      const source = readFileSync(file, 'utf-8');
      expect(source, file).not.toMatch(/GutterPattern/);
      for (const use of source.matchAll(/<PatternBlob\b[^>]*?\/>/gs)) expect(use[0], file).toMatch(/shape="(coin|spark)"/);
    }
  });

  // The hero's two "bites" (scalloped holes in the photo showing the pattern through them) went with the blobs.
  // The menu hero is LandingHero.tsx since 2026-11-26 (flat colour, no photograph behind it); the guarantee holds.
  it('the menu hero has no bites cut out of it and no pattern under it', () => {
    const hero = readFileSync(join(root, 'features/catalog/LandingHero.tsx'), 'utf-8');
    expect(hero).not.toMatch(/maskImage|data-bite|hero-bite|BiteOutlines|PATTERN_SRC/);
  });
});
