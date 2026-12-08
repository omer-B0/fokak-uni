import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { requireAdmin } from '../admin/hooks.js';
import {
  createProductPackagingItemSchema,
  createRecipeSchema,
  createRecipeVersionSchema,
  getProductMarginSchema,
  getRecipeSchema,
  getRecipeVersionCostSchema,
  listProductPackagingItemsSchema,
  listProductPriceHistorySchema,
  listRecipesSchema,
} from './adminSchemas.js';
import {
  createProductPackagingItemAdmin,
  createRecipeAdmin,
  createRecipeVersionAdmin,
  getProductMarginAdmin,
  getRecipeAdmin,
  getRecipeVersionCostAdmin,
  listProductPackagingItemsAdmin,
  listProductPriceHistoryAdmin,
  listRecipesAdmin,
} from './service.js';

export async function registerAdminRecipeRoutes(app: FastifyInstance) {
  const server = app.withTypeProvider<ZodTypeProvider>();

  server.get('/admin/recipes', { schema: listRecipesSchema, preHandler: requireAdmin }, async (request) => ({
    items: await listRecipesAdmin(request.server.db),
  }));

  server.post(
    '/admin/recipes',
    { schema: createRecipeSchema, preHandler: requireAdmin },
    async (request, reply) => {
      const recipe = await createRecipeAdmin(request.server.db, request.body);
      reply.status(201);
      return recipe;
    },
  );

  server.get(
    '/admin/recipes/:id',
    { schema: getRecipeSchema, preHandler: requireAdmin },
    async (request) => getRecipeAdmin(request.server.db, request.params.id),
  );

  server.post(
    '/admin/recipes/:id/versions',
    { schema: createRecipeVersionSchema, preHandler: requireAdmin },
    async (request, reply) => {
      const version = await createRecipeVersionAdmin(
        request.server.db,
        request.params.id,
        request.body,
        request.admin!.id,
      );
      reply.status(201);
      return version;
    },
  );

  server.get(
    '/admin/recipes/:id/versions/:versionId/cost',
    { schema: getRecipeVersionCostSchema, preHandler: requireAdmin },
    async (request) => getRecipeVersionCostAdmin(request.server.db, request.params.id, request.params.versionId),
  );

  server.get(
    '/admin/product-packaging-items',
    { schema: listProductPackagingItemsSchema, preHandler: requireAdmin },
    async (request) => ({
      items: await listProductPackagingItemsAdmin(request.server.db, request.query.flavorVariantId),
    }),
  );

  server.post(
    '/admin/product-packaging-items',
    { schema: createProductPackagingItemSchema, preHandler: requireAdmin },
    async (request, reply) => {
      const item = await createProductPackagingItemAdmin(request.server.db, request.body);
      reply.status(201);
      return item;
    },
  );

  server.get(
    '/admin/products/variants/:flavorVariantId/margin',
    { schema: getProductMarginSchema, preHandler: requireAdmin },
    async (request) => getProductMarginAdmin(request.server.db, request.params.flavorVariantId),
  );

  server.get(
    '/admin/products/variants/:flavorVariantId/price-history',
    { schema: listProductPriceHistorySchema, preHandler: requireAdmin },
    async (request) => ({
      items: await listProductPriceHistoryAdmin(request.server.db, request.params.flavorVariantId),
    }),
  );
}
