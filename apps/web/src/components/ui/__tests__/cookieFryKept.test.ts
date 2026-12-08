import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import OUTLINES from '../../../lib/productOutlines.json';

// Owner, 2026-10-06: "CookieFry.tsx: keep it, with a comment saying it's intentionally unused, that it's traced from my
// photo, and that it's the only single-fry asset — so a future session doesn't delete it as dead code."
describe('CookieFry is kept on purpose', () => {
  const file = resolve(dirname(fileURLToPath(import.meta.url)), '../CookieFry.tsx');

  it('still exists, with the do-not-delete note', () => {
    expect(existsSync(file)).toBe(true);
    const source = readFileSync(file, 'utf-8');
    expect(source).toMatch(/INTENTIONALLY UNUSED — DO NOT DELETE AS DEAD CODE/);
    expect(source).toMatch(/OWNER'S OWN PHOTOGRAPH/);
    expect(source).toMatch(/ONLY single-fry asset/);
  });

  it('its traced outline is still in the outlines file', () => {
    expect((OUTLINES as Record<string, unknown>).fry).toBeTruthy();
  });
});
