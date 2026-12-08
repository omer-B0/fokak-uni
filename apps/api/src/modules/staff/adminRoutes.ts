import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { requireAdmin } from '../admin/hooks.js';
import { createStaffUserSchema, listStaffUsersSchema, updateStaffUserSchema } from './adminSchemas.js';
import { createStaffUserAdmin, listStaffUsersAdmin, updateStaffUserAdmin } from './service.js';

export async function registerAdminStaffRoutes(app: FastifyInstance) {
  const server = app.withTypeProvider<ZodTypeProvider>();

  server.get('/admin/staff', { schema: listStaffUsersSchema, preHandler: requireAdmin }, async (request) => ({
    items: await listStaffUsersAdmin(request.server.db),
  }));

  server.post(
    '/admin/staff',
    { schema: createStaffUserSchema, preHandler: requireAdmin },
    async (request, reply) => {
      const staff = await createStaffUserAdmin(request.server.db, request.body);
      reply.status(201);
      return staff;
    },
  );

  server.patch(
    '/admin/staff/:id',
    { schema: updateStaffUserSchema, preHandler: requireAdmin },
    async (request) => updateStaffUserAdmin(request.server.db, request.params.id, request.body),
  );
}
