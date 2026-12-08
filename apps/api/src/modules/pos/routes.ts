import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { requireStaff } from '../staff/hooks.js';
import { getStockLevelsForLocationAdmin } from '../inventory/service.js';
import {
  closeCashSessionSchema,
  currentCashSessionSchema,
  getStockForStaffSchema,
  listBoothLocationsSchema,
  openCashSessionSchema,
  recordSaleSchema,
} from './schemas.js';
import {
  closeCashSession,
  getCurrentCashSession,
  listBoothLocationsForStaff,
  openCashSession,
  recordSale,
} from './service.js';

// FOKAK OS Phase E — every route here requires a staff session
// (requireStaff), structurally separate from requireAdmin (see
// modules/staff/hooks.ts's comment): a booth device's cookie can never
// satisfy an admin route, and vice versa.
export async function registerPosRoutes(app: FastifyInstance) {
  const server = app.withTypeProvider<ZodTypeProvider>();

  server.get(
    '/pos/locations',
    { schema: listBoothLocationsSchema, preHandler: requireStaff },
    async (request) => ({ items: await listBoothLocationsForStaff(request.server.db) }),
  );

  server.post(
    '/pos/cash-sessions',
    { schema: openCashSessionSchema, preHandler: requireStaff },
    async (request, reply) => {
      const session = await openCashSession(request.server.db, request.body, request.staff!.id);
      reply.status(201);
      return session;
    },
  );

  server.get(
    '/pos/cash-sessions/current',
    { schema: currentCashSessionSchema, preHandler: requireStaff },
    async (request) => ({
      session: await getCurrentCashSession(request.server.db, request.query.locationId),
    }),
  );

  server.post(
    '/pos/cash-sessions/:id/close',
    { schema: closeCashSessionSchema, preHandler: requireStaff },
    async (request) => closeCashSession(request.server.db, request.params.id, request.body, request.staff!.id),
  );

  server.get(
    '/pos/stock',
    { schema: getStockForStaffSchema, preHandler: requireStaff },
    async (request) => ({
      items: await getStockLevelsForLocationAdmin(request.server.db, request.query.locationId),
    }),
  );

  server.post(
    '/pos/sales',
    { schema: recordSaleSchema, preHandler: requireStaff },
    async (request, reply) => {
      const result = await recordSale(request.server.db, request.body, request.staff!.id);
      reply.status(201);
      return result;
    },
  );
}
