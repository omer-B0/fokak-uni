import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { requireAdmin } from '../admin/hooks.js';
import {
  getCashFlowReportSchema,
  getExpensesByCategoryReportSchema,
  getProductProfitabilityReportSchema,
  getReceivablesAgingReportSchema,
} from './adminSchemas.js';
import {
  getCashFlowReportAdmin,
  getExpensesByCategoryReportAdmin,
  getProductProfitabilityReportAdmin,
  getReceivablesAgingReportAdmin,
} from './service.js';

export async function registerAdminReportsRoutes(app: FastifyInstance) {
  const server = app.withTypeProvider<ZodTypeProvider>();

  server.get(
    '/admin/reports/product-profitability',
    { schema: getProductProfitabilityReportSchema, preHandler: requireAdmin },
    async (request) => ({ items: await getProductProfitabilityReportAdmin(request.server.db) }),
  );

  server.get(
    '/admin/reports/expenses-by-category',
    { schema: getExpensesByCategoryReportSchema, preHandler: requireAdmin },
    async (request) => ({ items: await getExpensesByCategoryReportAdmin(request.server.db) }),
  );

  server.get(
    '/admin/reports/receivables-aging',
    { schema: getReceivablesAgingReportSchema, preHandler: requireAdmin },
    async (request) => ({ items: await getReceivablesAgingReportAdmin(request.server.db) }),
  );

  server.get(
    '/admin/reports/cash-flow',
    { schema: getCashFlowReportSchema, preHandler: requireAdmin },
    async (request) => ({ items: await getCashFlowReportAdmin(request.server.db) }),
  );
}
