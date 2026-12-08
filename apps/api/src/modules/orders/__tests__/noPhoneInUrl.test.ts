import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ZodType } from 'zod';

// Owner, 2026-10-25: A PHONE NUMBER NEVER TRAVELS IN A URL. A URL (path and query string) is written into the request
// log beside the visitor's IP; a phone number travels in a POST body. This reads every route schema in every module
// and fails if any querystring or path parameter carries a phone field — and fails on a route path with a phone in it.
const modules = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const schemaFiles = readdirSync(modules, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .flatMap((d) => ['schemas.ts', 'adminSchemas.ts'].map((f) => join(modules, d.name, f)))
  .filter((file) => {
    try {
      readFileSync(file);
      return true;
    } catch {
      return false;
    }
  });

function keysOf(schema: unknown): string[] {
  const shape = (schema as { shape?: Record<string, ZodType> })?.shape;
  return shape ? Object.keys(shape) : [];
}

describe('no phone number in any URL the API accepts', () => {
  it('reads real route schemas, so this cannot pass against nothing', () => {
    expect(schemaFiles.length).toBeGreaterThan(10);
  });

  it('no querystring or path parameter carries a phone field', async () => {
    const offenders: string[] = [];
    let routeSchemas = 0;
    for (const file of schemaFiles) {
      const exported = (await import(pathToFileURL(file).href)) as Record<string, unknown>;
      for (const [name, value] of Object.entries(exported)) {
        if (!value || typeof value !== 'object') continue;
        const route = value as { querystring?: unknown; params?: unknown };
        if (!('querystring' in route) && !('params' in route)) continue;
        routeSchemas += 1;
        for (const part of ['querystring', 'params'] as const) {
          for (const key of keysOf(route[part])) if (/phone/i.test(key)) offenders.push(`${file.slice(modules.length + 1)} ${name}.${part}.${key}`);
        }
      }
    }
    expect(routeSchemas).toBeGreaterThan(10);
    expect(offenders).toEqual([]);
  });

  it('no route path has a phone in it', () => {
    const routes = readdirSync(modules, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .flatMap((d) => readdirSync(join(modules, d.name)).filter((f) => /routes\.ts$/i.test(f)).map((f) => readFileSync(join(modules, d.name, f), 'utf-8')));
    expect(routes.length).toBeGreaterThan(5);
    for (const source of routes) expect(source).not.toMatch(/['"`]\/[^'"`]*(:phone|phone=)/i);
  });
});
