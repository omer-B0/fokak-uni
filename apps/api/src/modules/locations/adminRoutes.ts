import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { requireAdmin } from '../admin/hooks.js';
import { createLocationSchema, listLocationsAdminSchema, updateLocationSchema } from './adminSchemas.js';
import { createLocationAdmin, listLocationsAdmin, updateLocationAdmin } from './service.js';

export async function registerAdminLocationRoutes(app: FastifyInstance) {
  const server = app.withTypeProvider<ZodTypeProvider>();

  server.get(
    '/admin/locations',
    { schema: listLocationsAdminSchema, preHandler: requireAdmin },
    async (request) => ({ items: await listLocationsAdmin(request.server.db) }),
  );

  server.post(
    '/admin/locations',
    { schema: createLocationSchema, preHandler: requireAdmin },
    async (request, reply) => {
      const location = await createLocationAdmin(request.server.db, request.body);
      reply.status(201);
      return location;
    },
  );

  server.patch(
    '/admin/locations/:id',
    { schema: updateLocationSchema, preHandler: requireAdmin },
    async (request) => updateLocationAdmin(request.server.db, request.params.id, request.body),
  );
}
