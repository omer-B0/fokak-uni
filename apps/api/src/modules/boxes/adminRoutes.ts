import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { requireAdmin } from '../admin/hooks.js';
import { createBoxSizeAdmin, deleteBoxSizeAdmin, listBoxSizesAdmin, updateBoxSizeAdmin } from './service.js';
import {
  createBoxSizeSchema,
  deleteBoxSizeSchema,
  listBoxSizesAdminSchema,
  updateBoxSizeSchema,
} from './adminSchemas.js';

export async function registerAdminBoxRoutes(app: FastifyInstance) {
  const server = app.withTypeProvider<ZodTypeProvider>();

  server.get(
    '/admin/box-sizes',
    { schema: listBoxSizesAdminSchema, preHandler: requireAdmin },
    async (request) => ({ items: await listBoxSizesAdmin(request.server.db) }),
  );

  server.post(
    '/admin/box-sizes',
    { schema: createBoxSizeSchema, preHandler: requireAdmin },
    async (request, reply) => {
      const boxSize = await createBoxSizeAdmin(request.server.db, request.body);
      reply.status(201);
      return boxSize;
    },
  );

  server.patch(
    '/admin/box-sizes/:id',
    { schema: updateBoxSizeSchema, preHandler: requireAdmin },
    async (request) => updateBoxSizeAdmin(request.server.db, request.params.id, request.body),
  );

  server.delete(
    '/admin/box-sizes/:id',
    { schema: deleteBoxSizeSchema, preHandler: requireAdmin },
    async (request, reply) => {
      await deleteBoxSizeAdmin(request.server.db, request.params.id);
      reply.status(204);
    },
  );
}
