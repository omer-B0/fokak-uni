import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { requireRole } from '../admin/hooks.js';

// OWNER ONLY (owner, 2026-12-06): a zone sets what a customer is charged for delivery, and its pin areas decide where the
// customer map lets a pin go — a wrong value breaks checkout silently. STAFF can neither see nor change them. The public
// GET /shipping-zones needs no sign-in.
const ownerOnly = requireRole('OWNER');
import {
  createShippingZoneAdmin,
  deleteShippingZoneAdmin,
  listShippingZonesAdmin,
  listShippingZonesPublic,
  setZonePinAreaAdmin,
  updateShippingZoneAdmin,
} from './service.js';
import {
  createShippingZoneSchema,
  deleteShippingZoneSchema,
  listShippingZonesAdminSchema,
  setZonePinAreaSchema,
  updateShippingZoneSchema,
} from './adminSchemas.js';
import { listShippingZonesPublicSchema } from './schemas.js';

export async function registerShippingRoutes(app: FastifyInstance) {
  const server = app.withTypeProvider<ZodTypeProvider>();

  // Public, unauthenticated — backs the checkout governorate <select>
  // (the project's design notes §8 delivery-area work) so a customer can only ever choose a
  // serviceable governorate. Everything else in this file is admin-only.
  server.get('/shipping-zones', { schema: listShippingZonesPublicSchema }, async (request) => ({
    items: await listShippingZonesPublic(request.server.db),
  }));

  server.get(
    '/admin/shipping-zones',
    { schema: listShippingZonesAdminSchema, preHandler: ownerOnly },
    async (request) => ({ items: await listShippingZonesAdmin(request.server.db) }),
  );

  server.post(
    '/admin/shipping-zones',
    { schema: createShippingZoneSchema, preHandler: ownerOnly },
    async (request, reply) => {
      const zone = await createShippingZoneAdmin(request.server.db, request.body);
      reply.status(201);
      return zone;
    },
  );

  server.patch(
    '/admin/shipping-zones/:id',
    { schema: updateShippingZoneSchema, preHandler: ownerOnly },
    async (request) => updateShippingZoneAdmin(request.server.db, request.params.id, request.body),
  );

  // One governorate's pin box — the pin-area editor's Save and Clear (owner, 2026-12-08). OWNER only from the start:
  // anything that decides what a customer is charged, or where their pin may go, is the owner's (the project's design notes §8, "Who may
  // change what"); without a built-in box, a wiped box switches a governorate's pin off.
  server.patch(
    '/admin/shipping-zones/:id/pin-area',
    { schema: setZonePinAreaSchema, preHandler: ownerOnly },
    async (request) => setZonePinAreaAdmin(request.server.db, request.params.id, request.body),
  );

  server.delete(
    '/admin/shipping-zones/:id',
    { schema: deleteShippingZoneSchema, preHandler: ownerOnly },
    async (request, reply) => {
      await deleteShippingZoneAdmin(request.server.db, request.params.id);
      reply.status(204);
    },
  );
}
