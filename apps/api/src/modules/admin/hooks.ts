import type { FastifyReply, FastifyRequest } from 'fastify';
import { AppError } from '../../lib/errors.js';
import { SESSION_COOKIE_NAME } from './lib/session.js';
import { verifySessionToken, type AuthenticatedAdmin } from './service.js';

declare module 'fastify' {
  interface FastifyRequest {
    admin?: AuthenticatedAdmin;
  }
}

export async function requireAdmin(request: FastifyRequest, _reply: FastifyReply): Promise<void> {
  const token = request.cookies[SESSION_COOKIE_NAME];
  if (!token) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Admin session required');
  }

  const admin = await verifySessionToken(request.server.db, token, request.server.sessionSecret);
  if (!admin) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Admin session required');
  }

  request.admin = admin;
}

// OWNER can do anything STAFF can — requireRole('STAFF') passes for both
// roles, requireRole('OWNER') passes only for OWNER.
export function requireRole(role: 'OWNER' | 'STAFF') {
  // Named, so Fastify's route table shows the guard (noPublicCustomerData.test.ts reads it from there).
  return async function requireRoleGuard(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    await requireAdmin(request, reply);
    if (request.admin?.role !== role && request.admin?.role !== 'OWNER') {
      throw new AppError(403, 'FORBIDDEN', 'Insufficient permissions for this action');
    }
  };
}
