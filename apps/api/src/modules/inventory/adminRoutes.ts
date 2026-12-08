import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { requireAdmin } from '../admin/hooks.js';
import {
  createStockTransferSchema,
  createWasteRecordSchema,
  getMovementsForLocationSchema,
  getStockLevelsSchema,
  listStockTransfersSchema,
  listWasteRecordsSchema,
  recordAdjustmentSchema,
} from './adminSchemas.js';
import {
  getStockLevelsForLocationAdmin,
  listMovementsForLocationAdmin,
  listStockTransfersAdmin,
  listWasteRecordsAdmin,
  recordAdjustmentAdmin,
  recordStockTransferAdmin,
  recordWasteAdmin,
} from './service.js';

export async function registerAdminInventoryRoutes(app: FastifyInstance) {
  const server = app.withTypeProvider<ZodTypeProvider>();

  server.post(
    '/admin/inventory-movements/adjustment',
    { schema: recordAdjustmentSchema, preHandler: requireAdmin },
    async (request, reply) => {
      const movement = await recordAdjustmentAdmin(request.server.db, request.body, request.admin!.id);
      reply.status(201);
      return movement;
    },
  );

  server.get(
    '/admin/locations/:id/stock',
    { schema: getStockLevelsSchema, preHandler: requireAdmin },
    async (request) => ({ items: await getStockLevelsForLocationAdmin(request.server.db, request.params.id) }),
  );

  server.get(
    '/admin/locations/:id/movements',
    { schema: getMovementsForLocationSchema, preHandler: requireAdmin },
    async (request) => ({ items: await listMovementsForLocationAdmin(request.server.db, request.params.id) }),
  );

  server.get(
    '/admin/stock-transfers',
    { schema: listStockTransfersSchema, preHandler: requireAdmin },
    async (request) => ({ items: await listStockTransfersAdmin(request.server.db) }),
  );

  server.post(
    '/admin/stock-transfers',
    { schema: createStockTransferSchema, preHandler: requireAdmin },
    async (request, reply) => {
      const transfer = await recordStockTransferAdmin(request.server.db, request.body, request.admin!.id);
      reply.status(201);
      return transfer;
    },
  );

  server.get(
    '/admin/waste-records',
    { schema: listWasteRecordsSchema, preHandler: requireAdmin },
    async (request) => ({ items: await listWasteRecordsAdmin(request.server.db) }),
  );

  server.post(
    '/admin/waste-records',
    { schema: createWasteRecordSchema, preHandler: requireAdmin },
    async (request, reply) => {
      const waste = await recordWasteAdmin(request.server.db, request.body, request.admin!.id);
      reply.status(201);
      return waste;
    },
  );
}
