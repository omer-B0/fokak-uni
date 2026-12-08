import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { requireAdmin, requireRole } from './hooks.js';
import { SESSION_COOKIE_NAME, SESSION_TTL_MS } from './lib/session.js';
import { createAdminUserSchema, listAdminUsersSchema, loginSchema, meSchema, updateAdminUserSchema } from './schemas.js';
import { createAdminUserAdmin, listAdminUsersAdmin, login, logout, setAdminUserActiveAdmin } from './service.js';

export async function registerAdminAuthRoutes(app: FastifyInstance) {
  const server = app.withTypeProvider<ZodTypeProvider>();

  server.post('/admin/login', { schema: loginSchema }, async (request, reply) => {
    const { admin, token, expiresAt } = await login(
      request.server.db,
      request.body.email,
      request.body.password,
      request.ip,
      request.server.sessionSecret,
    );

    reply.setCookie(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      // Secure everywhere but explicit development/test — server config only (lib/sessionCookie.ts).
      secure: request.server.sessionCookieSecure,
      // frontend (fokak.net) and API (api.fokak.net) share a registrable
      // domain (the project's design notes §8 Phase 7 part two), so a fetch from one to the
      // other is "same-site" per the SameSite spec (which keys off the
      // registrable domain, not the exact host) — Lax already covers it.
      sameSite: 'lax',
      // No Domain attribute: left host-only to api.fokak.net on purpose.
      // The cookie only needs to be sent on requests *to* the API, and the
      // browser attaches it based on the request's target host, not the
      // page's origin — so fokak.net's fetch calls to api.fokak.net get it
      // without widening scope. Setting Domain=.fokak.net would also hand
      // the cookie to fokak.net/www.fokak.net and any future subdomain,
      // which is more exposure than this session token needs.
      path: '/',
      expires: expiresAt,
      maxAge: SESSION_TTL_MS / 1000,
    });

    return admin;
  });

  server.post('/admin/logout', { preHandler: requireAdmin }, async (request, reply) => {
    const token = request.cookies[SESSION_COOKIE_NAME];
    if (token) {
      await logout(request.server.db, token, request.server.sessionSecret);
    }
    reply.clearCookie(SESSION_COOKIE_NAME, { path: '/', sameSite: 'lax', secure: request.server.sessionCookieSecure });
    reply.status(204);
  });

  server.get('/admin/me', { schema: meSchema, preHandler: requireAdmin }, async (request) => {
    return request.admin!;
  });
}

// Admin → Users (owner, 2026-11-06): OWNER only, every route — a STAFF session is refused 403 before anything runs.
export async function registerAdminUserRoutes(app: FastifyInstance) {
  const server = app.withTypeProvider<ZodTypeProvider>();
  const ownerOnly = requireRole('OWNER');

  server.get('/admin/users', { schema: listAdminUsersSchema, preHandler: ownerOnly }, async (request) => ({
    items: await listAdminUsersAdmin(request.server.db),
  }));

  server.post('/admin/users', { schema: createAdminUserSchema, preHandler: ownerOnly }, async (request, reply) => {
    const user = await createAdminUserAdmin(request.server.db, request.body);
    reply.status(201);
    return user;
  });

  server.patch('/admin/users/:id', { schema: updateAdminUserSchema, preHandler: ownerOnly }, async (request) =>
    setAdminUserActiveAdmin(request.server.db, request.admin!.id, request.params.id, request.body.isActive),
  );
}
