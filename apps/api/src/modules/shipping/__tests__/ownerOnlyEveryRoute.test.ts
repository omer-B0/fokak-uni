import type { FastifyInstance } from 'fastify';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';

// EVERY /admin/shipping-zones ROUTE IS OWNER ONLY — INCLUDING ONES ADDED LATER (owner, 2026-12-08). The per-action tests
// in routes.test.ts prove STAFF gets 403 on the routes that existed when they were written; this one reads Fastify's own
// route table, so a route added afterwards (the pin-area save, PR #17) fails here unless it carries the role guard. It
// cannot inject as STAFF generically: Fastify validates the body BEFORE the guard runs, so an empty body says 400.

type Route = { method: string; path: string; preHandlers: string[] };

function readRoutes(app: FastifyInstance): Route[] {
  const stack: string[] = [];
  const routes: Route[] = [];
  let group: Route[] = [];
  for (const line of app.printRoutes({ commonPrefix: false, includeHooks: true }).split('\n')) {
    const node = line.match(/^([│ ]*)(?:[├└]── )(\/\S*) \(([A-Z, ]+)\)/);
    const alt = node ? null : line.match(/^([│ ]*)(\/\S*) \(([A-Z, ]+)\)/);
    if (node || alt) {
      const [, prefix, segment, methods] = (node ?? alt)!;
      const depth = node ? prefix!.length / 4 : prefix!.length / 4 - 1;
      if (node) stack[depth] = (depth > 0 ? (stack[depth - 1] ?? '') : '') + (segment ?? '');
      group = methods!.split(',').map((m) => m.trim()).filter((m) => m !== 'HEAD' && m !== 'OPTIONS').map((method) => ({ method, path: stack[depth]!, preHandlers: [] }));
      routes.push(...group);
      continue;
    }
    const hook = line.match(/• \(preHandler\) (\[.*\])/);
    if (hook) for (const route of group) route.preHandlers.push(...(JSON.parse(hook[1]!) as string[]).map((h) => h.replace(/\(\)$/, '')));
  }
  return routes;
}

describe('Admin → Shipping Zones: every route is owner only', () => {
  let app: FastifyInstance;
  beforeAll(async () => {
    app = await buildApp(loadEnv());
    await app.ready();
  });
  afterAll(async () => {
    await app.close();
  });

  it('every /admin/shipping-zones route carries the role guard (never requireAdmin alone)', () => {
    const zoneRoutes = readRoutes(app).filter((route) => route.path.startsWith('/admin/shipping-zones'));
    expect(zoneRoutes.length).toBeGreaterThanOrEqual(4);
    const unguarded = zoneRoutes.filter((route) => !route.preHandlers.includes('requireRoleGuard')).map((r) => `${r.method} ${r.path}`);
    expect(unguarded).toEqual([]);
  });

  it('the shipping routes ask for OWNER and nothing else', () => {
    const source = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../routes.ts'), 'utf-8');
    expect(source).not.toMatch(/requireAdmin\b/);
    expect([...source.matchAll(/requireRole\(\s*'([A-Z]+)'\s*\)/g)].map((m) => m[1])).toEqual(expect.arrayContaining(['OWNER']));
    expect([...source.matchAll(/requireRole\(\s*'([A-Z]+)'\s*\)/g)].every((m) => m[1] === 'OWNER')).toBe(true);
  });
});
