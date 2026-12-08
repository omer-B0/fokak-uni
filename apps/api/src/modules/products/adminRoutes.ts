import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { requireAdmin } from '../admin/hooks.js';
import {
  createProductAdmin,
  createVariantAdmin,
  deleteVariantAdmin,
  getProductAdmin,
  listCategoriesAdmin,
  listProductsAdmin,
  setVariantStatusAdmin,
  updateProductAdmin,
  updateVariantAdmin,
} from './service.js';
import { deleteProductIfNoHistory, getProductDeleteImpact, getVariantDeleteImpact } from './deleteImpact.js';
import {
  createProductSchema,
  createVariantSchema,
  deleteProductSchema,
  deleteVariantSchema,
  productDeleteImpactSchema,
  variantDeleteImpactSchema,
  getProductAdminSchema,
  listCategoriesAdminSchema,
  listProductsAdminSchema,
  toggleVariantStatusSchema,
  updateProductSchema,
  updateVariantSchema,
} from './adminSchemas.js';

export async function registerAdminCatalogRoutes(app: FastifyInstance) {
  const server = app.withTypeProvider<ZodTypeProvider>();

  server.get(
    '/admin/products',
    { schema: listProductsAdminSchema, preHandler: requireAdmin },
    async (request) => ({ items: await listProductsAdmin(request.server.db) }),
  );

  // For the product page's Category control. Read-only: there is no category editor.
  server.get(
    '/admin/categories',
    { schema: listCategoriesAdminSchema, preHandler: requireAdmin },
    async (request) => ({ items: await listCategoriesAdmin(request.server.db) }),
  );

  server.get(
    '/admin/products/:id',
    { schema: getProductAdminSchema, preHandler: requireAdmin },
    async (request) => getProductAdmin(request.server.db, request.params.id),
  );

  server.post(
    '/admin/products',
    { schema: createProductSchema, preHandler: requireAdmin },
    async (request, reply) => {
      const product = await createProductAdmin(request.server.db, request.body);
      reply.status(201);
      return product;
    },
  );

  server.patch(
    '/admin/products/:id',
    { schema: updateProductSchema, preHandler: requireAdmin },
    async (request) => updateProductAdmin(request.server.db, request.params.id, request.body),
  );

  // What deleting a product would hit (read-only): its history, which blocks the delete, and what would go with it.
  server.get(
    '/admin/products/:id/delete-impact',
    { schema: productDeleteImpactSchema, preHandler: requireAdmin },
    async (request) => getProductDeleteImpact(request.server.db, request.params.id),
  );

  // Refused with 409 PRODUCT_HAS_HISTORY (and the counts) while orders, stock or costing are behind it.
  server.delete(
    '/admin/products/:id',
    { schema: deleteProductSchema, preHandler: requireAdmin },
    async (request, reply) => {
      await deleteProductIfNoHistory(request.server.db, request.params.id);
      reply.status(204);
    },
  );

  server.post(
    '/admin/products/:productId/variants',
    { schema: createVariantSchema, preHandler: requireAdmin },
    async (request, reply) => {
      const variant = await createVariantAdmin(
        request.server.db,
        request.params.productId,
        request.body,
        request.admin!.id,
      );
      reply.status(201);
      return variant;
    },
  );

  server.patch(
    '/admin/variants/:id',
    { schema: updateVariantSchema, preHandler: requireAdmin },
    async (request) => updateVariantAdmin(request.server.db, request.params.id, request.body, request.admin!.id),
  );

  // What a delete would affect, for the confirmation dialog (read-only).
  server.get(
    '/admin/variants/:id/delete-impact',
    { schema: variantDeleteImpactSchema, preHandler: requireAdmin },
    async (request) => getVariantDeleteImpact(request.server.db, request.params.id),
  );

  server.delete(
    '/admin/variants/:id',
    { schema: deleteVariantSchema, preHandler: requireAdmin },
    async (request, reply) => {
      await deleteVariantAdmin(request.server.db, request.params.id);
      reply.status(204);
    },
  );

  // Fast sold-out toggle (the project's design notes §8 Phase 4) — a single-field update,
  // deliberately separate from the general PATCH /admin/variants/:id so
  // staff can flip availability with the smallest possible request.
  server.patch(
    '/admin/variants/:id/status',
    { schema: toggleVariantStatusSchema, preHandler: requireAdmin },
    async (request) =>
      setVariantStatusAdmin(request.server.db, request.params.id, request.body.status),
  );
}
