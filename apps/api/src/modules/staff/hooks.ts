import type { FastifyReply, FastifyRequest } from 'fastify';
import { AppError } from '../../lib/errors.js';
import { SESSION_COOKIE_NAME } from './lib/session.js';
import { verifyStaffSessionToken, type AuthenticatedStaff } from './service.js';

declare module 'fastify' {
  interface FastifyRequest {
    staff?: AuthenticatedStaff;
  }
}

// Reads the fokak_staff_session cookie — structurally separate from
// requireAdmin (admin/hooks.ts), which reads fokak_admin_session and
// resolves against a different table entirely. A staff session can never
// satisfy requireAdmin, and vice versa, regardless of role.
export async function requireStaff(request: FastifyRequest, _reply: FastifyReply): Promise<void> {
  const token = request.cookies[SESSION_COOKIE_NAME];
  if (!token) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Staff session required');
  }

  const staff = await verifyStaffSessionToken(request.server.db, token, request.server.sessionSecret);
  if (!staff) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Staff session required');
  }

  request.staff = staff;
}
