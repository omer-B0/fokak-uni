import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import ar from '../ar.json';

// Owner, 2026-10-06: "The brand name in Arabic copy is written فكك; it should be فكَّك with the shadda. Check every Arabic
// string." And: "كضيف is the one MSA word in otherwise natural Egyptian" — never used.
const BRAND = 'فكَّك';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const sources: Array<[string, string]> = [];
const walk = (dir: string) => {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name !== '__tests__') walk(full);
    } else if (/\.(tsx?|json)$/.test(name)) sources.push([full.slice(root.length), readFileSync(full, 'utf-8')]);
  }
};
walk(root);

describe('the brand name in Arabic', () => {
  it('is always فكَّك, with the shadda — in the translations and in every component', () => {
    // Matches the bare spelling فكك (no mark between the two kafs), wherever it appears.
    const bare = sources.filter(([, text]) => text.includes('فكك')).map(([file]) => file);
    expect(bare).toEqual([]);
    expect((ar as Record<string, string>)['app.name']).toBe(BRAND);
  });

  it('no Arabic string says كضيف', () => {
    expect(sources.filter(([, text]) => text.includes('كضيف')).map(([file]) => file)).toEqual([]);
  });
});
