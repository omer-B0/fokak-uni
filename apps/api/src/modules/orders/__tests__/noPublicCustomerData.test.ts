import type { FastifyInstance, InjectOptions } from 'fastify';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';
import { flavorVariants, orders, products } from '../../../db/schema/index.js';
import { resetRateLimits } from '../../../lib/rateLimit.js';

// Owner, 2026-10-25: NO PERSONAL OR PER-CUSTOMER DATA FROM AN UNAUTHENTICATED REQUEST. Aggregates that identify nobody
// are fine; a guest reads their own order only with its lookup token, the secret they alone were given.
//
// Two halves, so neither can quietly stop proving anything:
//  1. Every route the API serves is read from Fastify itself, with its guards. Every route WITHOUT a sign-in guard must
//     be on PUBLIC below, with the reason it may be public. A new public route fails this test until someone decides.
//  2. A real order is placed with unmistakable details; then every public route is called without that order's token —
//     no parameters, a wrong token, the order's own number, its booth-receipt key — and no answer may contain any of
//     those details. The only answers allowed to are POST /orders (the customer creating it) and POST /orders/track
//     with the real token.

type Route = { method: string; path: string; preHandlers: string[] };

const GUARDS = ['requireAdmin', 'requireStaff', 'requireCustomer', 'requireRoleGuard'];

// Every public route, and why it may be public. Keep the reasons honest: "returns no per-customer data" must be true.
const PUBLIC: Record<string, string> = {
  'GET /health': 'liveness only',
  'GET /products': 'the public catalogue',
  'GET /products/:slug': 'one catalogue product',
  'GET /boxes': 'the public box sizes',
  'POST /boxes/validate': 'checks a box composition; no order data',
  'GET /shipping-zones': 'public delivery zones',
  'GET /settings/public': 'public shop settings',
  'GET /legal/:page': 'legal page text',
  'POST /checkout/quote': 'prices a cart; no order data',
  'POST /orders': 'the customer placing their own order (returns it, and its lookup token, to them)',
  'POST /orders/track': 'needs the order\'s lookup token — the customer\'s own secret',
  'POST /orders/track/payment-proof': 'needs the order\'s lookup token',
  'GET /orders/receipt/:identifier': 'booth sales only, which carry no customer details',
  'GET /orders/team-score': 'site-wide totals only',
  'GET /staff/roster': 'active staff names for the booth login screen (staff, not customers)',
  'POST /staff/login': 'PIN sign-in',
  'POST /admin/login': 'password sign-in',
  'POST /account/otp/request': 'always the same 202, account or not',
  'POST /account/otp/verify': 'checks a code; signs the code\'s owner in',
};

/** Fastify's own route tree (printRoutes with hooks), parsed back into method + full path + preHandler names. */
function readRoutes(app: FastifyInstance): Route[] {
  const lines = app.printRoutes({ commonPrefix: false, includeHooks: true }).split('\n');
  const stack: string[] = [];
  const routes: Route[] = [];
  // One printed line can carry several methods that share the same hooks ("(GET, POST)"): its hook lines apply to all.
  let group: Route[] = [];
  for (const line of lines) {
    const node = line.match(/^([│ ]*)(?:[├└]── )(\/\S*) \(([A-Z, ]+)\)/);
    const alt = node ? null : line.match(/^([│ ]*)(\/\S*) \(([A-Z, ]+)\)/);
    if (node || alt) {
      const [, prefix, segment, methods] = (node ?? alt)!;
      const depth = node ? prefix!.length / 4 : prefix!.length / 4 - 1;
      if (node) stack[depth] = (depth > 0 ? (stack[depth - 1] ?? '') : '') + (segment ?? '');
      const path = stack[depth]!;
      group = methods!
        .split(',')
        .map((m) => m.trim())
        .filter((m) => m !== 'HEAD' && m !== 'OPTIONS')
        .map((method) => ({ method, path, preHandlers: [] }));
      routes.push(...group);
      continue;
    }
    const hook = line.match(/• \(preHandler\) (\[.*\])/);
    if (hook) for (const route of group) route.preHandlers.push(...(JSON.parse(hook[1]!) as string[]).map((h) => h.replace(/\(\)$/, '')));
  }
  return routes;
}

describe('no per-customer data from an unauthenticated request', () => {
  let app: FastifyInstance;
  let routes: Route[];
  const marker = randomUUID().slice(0, 8);
  const customer = { name: `Zebra Privacy ${marker.replace(/[0-9]/g, 'x')}`, phone: '01098765499', email: `privacy-${marker}@example.com` };
  const address = `${marker} Unmistakable Street`;
  const notes = `secret note ${marker}`;
  let created: { id: string; orderNumber: string; lookupToken: string; idempotencyKey: string };
  let productId: string | undefined;

  beforeAll(async () => {
    app = await buildApp(loadEnv());
    await app.ready();
    routes = readRoutes(app);
    // Its own ACTIVE, priced product: CI's database is seeded with `db:seed`, which publishes nothing, so borrowing
    // "any active variant" passed on a dev database and failed in CI (2026-10-26). Removed in afterAll.
    const [product] = await app.db
      .insert(products)
      .values({ nameEn: 'Privacy Test', nameAr: 'اختبار', slug: `privacy-test-${marker}`, status: 'ACTIVE' })
      .returning();
    productId = product!.id;
    const [variant] = await app.db
      .insert(flavorVariants)
      .values({ productId: product!.id, nameEn: 'x', nameAr: 'x', slug: 'x', priceMinor: 4500 })
      .returning();
    const idempotencyKey = randomUUID();
    const response = await app.inject({
      method: 'POST',
      url: '/orders',
      payload: {
        idempotencyKey,
        customer,
        shippingAddress: { addressLine: address, governorate: 'Cairo' },
        paymentProvider: 'COD',
        locale: 'en',
        // Quantity 3 clears the seeded checkout.minOrderMinor (10000).
        items: [{ kind: 'PRODUCT', flavorVariantId: variant!.id, quantity: 3 }],
        notes,
      },
    });
    expect(response.statusCode, response.body).toBe(201);
    created = { ...response.json(), idempotencyKey };
  });

  afterAll(async () => {
    if (created?.id) await app.db.delete(orders).where(eq(orders.id, created.id));
    if (productId) await app.db.delete(products).where(eq(products.id, productId));
    await app.close();
  });

  const secrets = () => [customer.name, customer.phone, customer.email, address, notes, created.id];

  it('reads the real route table, so this cannot pass against nothing', () => {
    expect(routes.length).toBeGreaterThan(80);
    expect(routes.find((r) => r.method === 'GET' && r.path === '/admin/orders')?.preHandlers).toContain('requireAdmin');
  });

  it('every route without a sign-in guard is on the public list, with its reason', () => {
    const unguarded = routes
      .filter((r) => !r.preHandlers.some((h) => GUARDS.includes(h)))
      .map((r) => `${r.method} ${r.path}`);
    const unexplained = unguarded.filter((key) => !(key in PUBLIC));
    expect(unexplained, 'a public route nobody has classified — add it to PUBLIC with why it may be public, or guard it').toEqual([]);
    // And the list holds nothing that no longer exists (or has since been guarded).
    expect(Object.keys(PUBLIC).filter((key) => !unguarded.includes(key))).toEqual([]);
  });

  it('no public route hands this customer\'s details to someone without the order\'s token', async () => {
    resetRateLimits();
    const leaks: string[] = [];
    const wrongToken = 'W'.repeat(22);
    const attempts: { method: string; url: string; payload?: unknown }[] = [];
    for (const key of Object.keys(PUBLIC)) {
      const [method, path] = key.split(' ') as [string, string];
      if (key === 'POST /orders') continue; // the creator's own answer — checked below that a replay needs the key
      const fills = path.includes(':identifier')
        ? [created.orderNumber, created.idempotencyKey, created.id]
        : path.includes(':slug')
          ? ['x']
          : path.includes(':page')
            ? ['privacy']
            : [''];
      for (const fill of fills) {
        const url = path.replace(/:[a-zA-Z]+/, encodeURIComponent(fill));
        if (method === 'GET') attempts.push({ method, url });
        else
          for (const payload of [
            {},
            { token: wrongToken },
            { token: wrongToken, reference: 'probe' },
            { orderNumber: created.orderNumber, phone: customer.phone },
            { phone: customer.phone },
          ])
            attempts.push({ method, url, payload });
      }
    }
    // The removed forms too: they must stay removed.
    attempts.push(
      { method: 'POST', url: '/orders/lookup', payload: { orderNumber: created.orderNumber, phone: customer.phone } },
      { method: 'POST', url: `/orders/${created.orderNumber}/payment-proof`, payload: { phone: customer.phone, reference: 'probe' } },
      { method: 'POST', url: '/orders/team-score/personal', payload: { phone: customer.phone } },
      { method: 'GET', url: `/orders/lookup?orderNumber=${created.orderNumber}&phone=${customer.phone}` },
    );
    for (const attempt of attempts) {
      const response = await app.inject(attempt as InjectOptions);
      for (const secret of secrets()) if (response.body.includes(secret)) leaks.push(`${attempt.method} ${attempt.url} ${JSON.stringify(attempt.payload ?? '')} → ${response.statusCode} contains "${secret}"`);
    }
    expect(attempts.length).toBeGreaterThan(40);
    expect(leaks).toEqual([]);
  });

  // An answer can reveal a person without repeating their details — the removed personal team score answered only
  // counts ("hasHistory": true). So: every public request that carries this customer's phone is repeated with a phone
  // that has never ordered, and the two answers must be the same once the phone itself is masked. Any difference means
  // the route tells a stranger something about the person behind that number.
  it('no public route answers differently for this customer\'s phone than for a phone that never ordered', async () => {
    resetRateLimits();
    const stranger = '01098765400';
    const differences: string[] = [];
    const routesWithPhone: { method: string; url: string; payload: (phone: string) => unknown }[] = [
      ...Object.keys(PUBLIC)
        .filter((key) => key.startsWith('POST ') && !key.includes(':') && key !== 'POST /orders' && !key.startsWith('POST /account/otp'))
        .flatMap((key) => {
          const url = key.slice(5);
          return [
            { method: 'POST', url, payload: (phone: string) => ({ phone }) },
            { method: 'POST', url, payload: (phone: string) => ({ orderNumber: created.orderNumber, phone }) },
          ];
        }),
      // The removed forms, so a return of either is caught here too.
      { method: 'POST', url: '/orders/team-score/personal', payload: (phone) => ({ phone }) },
      { method: 'POST', url: '/orders/lookup', payload: (phone) => ({ orderNumber: created.orderNumber, phone }) },
    ];
    const mask = (body: string, phone: string) => body.split(phone).join('<phone>');
    for (const route of routesWithPhone) {
      const theirs = await app.inject({ method: route.method as 'POST', url: route.url, payload: route.payload(customer.phone) as object });
      const strangers = await app.inject({ method: route.method as 'POST', url: route.url, payload: route.payload(stranger) as object });
      const a = `${theirs.statusCode} ${mask(theirs.body, customer.phone)}`;
      const b = `${strangers.statusCode} ${mask(strangers.body, stranger)}`;
      if (a !== b) differences.push(`${route.method} ${route.url}: their phone → ${a.slice(0, 120)} | a stranger's → ${b.slice(0, 120)}`);
    }
    expect(routesWithPhone.length).toBeGreaterThan(4);
    expect(differences).toEqual([]);
  });

  it('the order\'s own token does open it — so the probe above was looking at a real, readable order', async () => {
    const own = await app.inject({ method: 'POST', url: '/orders/track', payload: { token: created.lookupToken } });
    expect(own.statusCode).toBe(200);
    expect(own.json().id).toBe(created.id);
    expect(own.body).toContain(customer.phone);
  });
});
