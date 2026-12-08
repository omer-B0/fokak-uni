import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { requireAdmin } from '../admin/hooks.js';
import {
  createManualSaleAdmin,
  getDashboardStatsAdmin,
  getOrderAdmin,
  listOrdersAdmin,
  transitionOrderStatusAdmin,
  verifyPaymentAdmin,
} from './service.js';
import {
  createManualSaleSchema,
  getDashboardStatsSchema,
  getOrderAdminSchema,
  listOrdersAdminSchema,
  transitionStatusSchema,
  verifyPaymentSchema,
} from './adminSchemas.js';

export async function registerAdminOrderRoutes(app: FastifyInstance) {
  const server = app.withTypeProvider<ZodTypeProvider>();

  server.get(
    '/admin/dashboard',
    { schema: getDashboardStatsSchema, preHandler: requireAdmin },
    async (request) => getDashboardStatsAdmin(request.server.db),
  );

  server.get(
    '/admin/orders',
    { schema: listOrdersAdminSchema, preHandler: requireAdmin },
    async (request) => ({
      items: await listOrdersAdmin(request.server.db, {
        status: request.query.status,
        channel: request.query.channel,
        limit: request.query.limit,
        offset: request.query.offset,
      }),
    }),
  );

  // FOKAK OS finance (Phase A) — "Sales" is not a separate resource, it's
  // this same orders pipeline entered manually instead of via checkout.
  server.post(
    '/admin/orders/manual',
    { schema: createManualSaleSchema, preHandler: requireAdmin },
    async (request, reply) => {
      const sale = await createManualSaleAdmin(request.server.db, request.body, request.admin!.id);
      reply.status(201);
      return sale;
    },
  );

  server.get(
    '/admin/orders/:id',
    { schema: getOrderAdminSchema, preHandler: requireAdmin },
    async (request) => getOrderAdmin(request.server.db, request.params.id),
  );

  server.post(
    '/admin/orders/:id/status',
    { schema: transitionStatusSchema, preHandler: requireAdmin },
    async (request) =>
      transitionOrderStatusAdmin(
        request.server.db,
        request.params.id,
        request.body.toStatus,
        request.admin!.id,
        request.body.note,
      ),
  );

  server.post(
    '/admin/orders/:id/payment-attempts/:paymentAttemptId/verify',
    { schema: verifyPaymentSchema, preHandler: requireAdmin },
    async (request) =>
      verifyPaymentAdmin(
        request.server.db,
        request.params.id,
        request.params.paymentAttemptId,
        request.body.status,
        request.body.reference,
        request.body.reason,
        request.admin!.id,
      ),
  );
}
