import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { requireStaff } from './hooks.js';
import { SESSION_COOKIE_NAME, SESSION_TTL_MS } from './lib/session.js';
import { listStaffRosterSchema, staffLoginSchema, staffMeSchema } from './schemas.js';
import { listStaffRoster, loginStaff, logoutStaff } from './service.js';

// Staff-facing auth — no POS UI consumes this yet (FOKAK OS Phase D), but
// the mechanism is fully functional and tested via the API, ready for
// Phase E's POS login screen.
export async function registerStaffAuthRoutes(app: FastifyInstance) {
  const server = app.withTypeProvider<ZodTypeProvider>();

  server.get('/staff/roster', { schema: listStaffRosterSchema }, async (request) => ({
    items: await listStaffRoster(request.server.db),
  }));

  server.post('/staff/login', { schema: staffLoginSchema }, async (request, reply) => {
    const { staff, token, expiresAt } = await loginStaff(
      request.server.db,
      request.body.staffUserId,
      request.body.pin,
      request.ip,
      request.server.sessionSecret,
    );

    reply.setCookie(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      // Secure everywhere but explicit development/test — server config only (lib/sessionCookie.ts).
      secure: request.server.sessionCookieSecure,
      sameSite: 'lax',
      path: '/',
      expires: expiresAt,
      maxAge: SESSION_TTL_MS / 1000,
    });

    return staff;
  });

  server.post('/staff/logout', { preHandler: requireStaff }, async (request, reply) => {
    const token = request.cookies[SESSION_COOKIE_NAME];
    if (token) {
      await logoutStaff(request.server.db, token, request.server.sessionSecret);
    }
    reply.clearCookie(SESSION_COOKIE_NAME, { path: '/', sameSite: 'lax', secure: request.server.sessionCookieSecure });
    reply.status(204);
  });

  server.get('/staff/me', { schema: staffMeSchema, preHandler: requireStaff }, async (request) => request.staff!);
}
