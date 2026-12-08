import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { listBoxSizes, validateBoxSelection } from './service.js';
import { listBoxesSchema, validateBoxSchema } from './schemas.js';

export async function registerBoxRoutes(app: FastifyInstance) {
  const server = app.withTypeProvider<ZodTypeProvider>();

  server.get('/boxes', { schema: listBoxesSchema }, async (request) => {
    const items = await listBoxSizes(request.server.db);
    return { items };
  });

  server.post('/boxes/validate', { schema: validateBoxSchema }, async (request) => {
    return validateBoxSelection(request.server.db, request.body);
  });
}
