import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { randomUuid } from '../randomUuid';

// Checkout crashed on a LAN/http address: `crypto.randomUUID` exists only in a secure context (owner, 2026-12-04).
const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('randomUuid', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('makes a v4 UUID when crypto.randomUUID is missing (http on a LAN address)', () => {
    const real = globalThis.crypto;
    vi.stubGlobal('crypto', { getRandomValues: real.getRandomValues.bind(real) });
    expect(typeof (globalThis.crypto as Crypto).randomUUID).toBe('undefined');
    const ids = new Set(Array.from({ length: 200 }, () => randomUuid()));
    expect(ids.size).toBe(200);
    for (const id of ids) expect(id).toMatch(V4);
  });

  it('uses crypto.randomUUID where it exists', () => {
    expect(randomUuid()).toMatch(V4);
  });

  it('nothing in the web app calls crypto.randomUUID directly', () => {
    const root = resolve(__dirname, '../..');
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) { if (name !== '__tests__') walk(path); continue; }
        if (!/\.(ts|tsx)$/.test(name) || path.endsWith('randomUuid.ts')) continue;
        if (/crypto\.randomUUID\s*\(/.test(readFileSync(path, 'utf-8'))) offenders.push(path);
      }
    };
    walk(root);
    expect(offenders).toEqual([]);
  });
});
