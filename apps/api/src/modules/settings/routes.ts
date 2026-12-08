import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { requireRole } from '../admin/hooks.js';
import {
  deleteSettingAdmin,
  getLegalPage,
  getPublicSettings,
  getSetting,
  listSettings,
  upsertSettingAdmin,
  upsertSettingsAdmin,
} from './service.js';
import {
  deleteSettingSchema,
  getLegalPageSchema,
  getPublicSettingsSchema,
  getSettingSchema,
  listSettingsSchema,
  upsertSettingSchema,
  upsertSettingsSchema,
} from './schemas.js';

// Store-wide config (InstaPay handle, minimum order value, etc.) — OWNER
// only, unlike the rest of the admin API which any active admin can use.
export async function registerSettingsRoutes(app: FastifyInstance) {
  const server = app.withTypeProvider<ZodTypeProvider>();
  const ownerOnly = requireRole('OWNER');

  // --- Public, unauthenticated — a whitelisted view of settings/legal
  // content the storefront needs (store status, WhatsApp contact, legal
  // pages). Everything else below requires OWNER. ---

  server.get('/settings/public', { schema: getPublicSettingsSchema }, async (request) =>
    getPublicSettings(request.server.db, request.server.isProduction, request.server.otpSignInEnabled),
  );

  server.get('/legal/:page', { schema: getLegalPageSchema }, async (request) =>
    getLegalPage(request.server.db, request.params.page),
  );

  server.get(
    '/admin/settings',
    { schema: listSettingsSchema, preHandler: ownerOnly },
    async (request) => ({ items: await listSettings(request.server.db) }),
  );

  server.get(
    '/admin/settings/:key',
    { schema: getSettingSchema, preHandler: ownerOnly },
    async (request) => getSetting(request.server.db, request.params.key),
  );

  server.put(
    '/admin/settings',
    { schema: upsertSettingsSchema, preHandler: ownerOnly },
    async (request) => ({ items: await upsertSettingsAdmin(request.server.db, request.body.values) }),
  );

  server.put(
    '/admin/settings/:key',
    { schema: upsertSettingSchema, preHandler: ownerOnly },
    async (request) => upsertSettingAdmin(request.server.db, request.params.key, request.body.value),
  );

  server.delete(
    '/admin/settings/:key',
    { schema: deleteSettingSchema, preHandler: ownerOnly },
    async (request, reply) => {
      await deleteSettingAdmin(request.server.db, request.params.key);
      reply.status(204);
    },
  );
}
