import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { requireAdmin, requireRole } from '../admin/hooks.js';
import {
  createExpenseCategorySchema,
  createPartnerSchema,
  createReimbursementSchema,
  listPartnerOptionsSchema,
  listPartnersSchema,
  listReimbursementsSchema,
  partnerBalancesSchema,
  setExpensePayerSchema,
  setFundingPartnerSchema,
  updatePartnerSchema,
  voidReimbursementSchema,
  createExpenseSchema,
  createFundingEntrySchema,
  createReconciliationSchema,
  EXPENSE_IMPORT_BODY_LIMIT,
  importExpensesSchema,
  getFinanceDashboardSchema,
  listCollectionsSchema,
  listExpenseCategoriesSchema,
  listExpensesSchema,
  listFundingEntriesSchema,
  listReconciliationsSchema,
  previewExpenseImportSchema,
  recordCollectionSchema,
  updateExpenseCategorySchema,
  voidCollectionSchema,
  voidExpenseSchema,
  voidFundingEntrySchema,
} from './adminSchemas.js';
import {
  createExpenseAdmin,
  createExpenseCategoryAdmin,
  createPartnerAdmin,
  createReimbursementAdmin,
  getPartnerBalancesAdmin,
  listPartnerOptionsAdmin,
  listPartnersAdmin,
  listReimbursementsAdmin,
  setExpensePayerAdmin,
  setFundingPartnerAdmin,
  setPartnerActiveAdmin,
  voidReimbursementAdmin,
  createFundingEntryAdmin,
  createReconciliationAdmin,
  getFinanceDashboardAdmin,
  importExpensesAdmin,
  listCollectionsForOrderAdmin,
  listExpenseCategoriesAdmin,
  listExpensesAdmin,
  listFundingEntriesAdmin,
  listReconciliationsAdmin,
  previewExpenseImportAdmin,
  recordCollectionAdmin,
  updateExpenseCategoryAdmin,
  voidCollectionAdmin,
  voidExpenseAdmin,
  voidFundingEntryAdmin,
} from './service.js';

export async function registerAdminFinanceRoutes(app: FastifyInstance) {
  const server = app.withTypeProvider<ZodTypeProvider>();

  server.get(
    '/admin/finance/dashboard',
    { schema: getFinanceDashboardSchema, preHandler: requireAdmin },
    async (request) => getFinanceDashboardAdmin(request.server.db),
  );

  // --- Funding ---

  server.get(
    '/admin/finance/funding',
    { schema: listFundingEntriesSchema, preHandler: requireAdmin },
    async (request) => ({ items: await listFundingEntriesAdmin(request.server.db) }),
  );

  server.post(
    '/admin/finance/funding',
    { schema: createFundingEntrySchema, preHandler: requireAdmin },
    async (request, reply) => {
      const entry = await createFundingEntryAdmin(request.server.db, request.body, request.admin!.id);
      reply.status(201);
      return entry;
    },
  );

  server.post(
    '/admin/finance/funding/:id/void',
    { schema: voidFundingEntrySchema, preHandler: requireAdmin },
    async (request) =>
      voidFundingEntryAdmin(request.server.db, request.params.id, request.body.reason, request.admin!.id),
  );

  // Whose money it was, set once while not recorded (owner, 2026-11-08): any admin, like the expense payer.
  server.patch(
    '/admin/finance/funding/:id/partner',
    { schema: setFundingPartnerSchema, preHandler: requireAdmin },
    async (request) => setFundingPartnerAdmin(request.server.db, request.params.id, request.body.partnerId),
  );

  // --- Expense categories ---

  server.get(
    '/admin/finance/expense-categories',
    { schema: listExpenseCategoriesSchema, preHandler: requireAdmin },
    async (request) => ({ items: await listExpenseCategoriesAdmin(request.server.db) }),
  );

  server.post(
    '/admin/finance/expense-categories',
    { schema: createExpenseCategorySchema, preHandler: requireAdmin },
    async (request, reply) => {
      const category = await createExpenseCategoryAdmin(request.server.db, request.body);
      reply.status(201);
      return category;
    },
  );

  server.patch(
    '/admin/finance/expense-categories/:id',
    { schema: updateExpenseCategorySchema, preHandler: requireAdmin },
    async (request) => updateExpenseCategoryAdmin(request.server.db, request.params.id, request.body),
  );

  // --- Expenses ---

  server.get(
    '/admin/finance/expenses',
    { schema: listExpensesSchema, preHandler: requireAdmin },
    async (request) => ({ items: await listExpensesAdmin(request.server.db, request.query) }),
  );

  server.post(
    '/admin/finance/expenses',
    { schema: createExpenseSchema, preHandler: requireAdmin },
    async (request, reply) => {
      const expense = await createExpenseAdmin(request.server.db, request.body, request.admin!.id);
      reply.status(201);
      return expense;
    },
  );

  // CSV import (owner, 2026-11-03): OWNER and STAFF, like every expense route. Preview writes nothing.
  server.post(
    '/admin/finance/expenses/import/preview',
    { schema: previewExpenseImportSchema, preHandler: requireAdmin, bodyLimit: EXPENSE_IMPORT_BODY_LIMIT },
    async (request) => previewExpenseImportAdmin(request.server.db, request.body.csv),
  );

  server.post(
    '/admin/finance/expenses/import',
    { schema: importExpensesSchema, preHandler: requireAdmin, bodyLimit: EXPENSE_IMPORT_BODY_LIMIT },
    async (request, reply) => {
      const result = await importExpensesAdmin(
        request.server.db,
        request.body.csv,
        request.body.confirmDuplicates ?? false,
        request.admin!.id,
      );
      reply.status(201);
      return result;
    },
  );

  server.post(
    '/admin/finance/expenses/:id/void',
    { schema: voidExpenseSchema, preHandler: requireAdmin },
    async (request) =>
      voidExpenseAdmin(request.server.db, request.params.id, request.body.reason, request.admin!.id),
  );

  // Who paid, set once while not recorded (owner, 2026-11-06): any admin, like recording the expense itself.
  server.patch(
    '/admin/finance/expenses/:id/payer',
    { schema: setExpensePayerSchema, preHandler: requireAdmin },
    async (request) => setExpensePayerAdmin(request.server.db, request.params.id, request.body),
  );

  // --- Partners (owner, 2026-11-06): OWNER only. The one exception is the active partners' names, which the
  // Expenses and Funding forms need for their dropdowns and STAFF use those forms. ---
  const ownerOnly = requireRole('OWNER');

  server.get('/admin/finance/partner-options', { schema: listPartnerOptionsSchema, preHandler: requireAdmin }, async (request) => ({
    items: await listPartnerOptionsAdmin(request.server.db),
  }));

  server.get('/admin/finance/partners', { schema: listPartnersSchema, preHandler: ownerOnly }, async (request) => ({
    items: await listPartnersAdmin(request.server.db),
  }));

  server.post('/admin/finance/partners', { schema: createPartnerSchema, preHandler: ownerOnly }, async (request, reply) => {
    const partner = await createPartnerAdmin(request.server.db, request.body.name);
    reply.status(201);
    return partner;
  });

  server.patch('/admin/finance/partners/:id', { schema: updatePartnerSchema, preHandler: ownerOnly }, async (request) =>
    setPartnerActiveAdmin(request.server.db, request.params.id, request.body.isActive),
  );

  server.get('/admin/finance/partners/balances', { schema: partnerBalancesSchema, preHandler: ownerOnly }, async (request) =>
    getPartnerBalancesAdmin(request.server.db),
  );

  server.get('/admin/finance/reimbursements', { schema: listReimbursementsSchema, preHandler: ownerOnly }, async (request) => ({
    items: await listReimbursementsAdmin(request.server.db),
  }));

  server.post(
    '/admin/finance/reimbursements',
    { schema: createReimbursementSchema, preHandler: ownerOnly },
    async (request, reply) => {
      const row = await createReimbursementAdmin(request.server.db, request.body, request.admin!.id);
      reply.status(201);
      return row;
    },
  );

  server.post(
    '/admin/finance/reimbursements/:id/void',
    { schema: voidReimbursementSchema, preHandler: ownerOnly },
    async (request) => voidReimbursementAdmin(request.server.db, request.params.id, request.body.reason, request.admin!.id),
  );

  // --- Collections ---

  server.get(
    '/admin/finance/collections',
    { schema: listCollectionsSchema, preHandler: requireAdmin },
    async (request) => ({
      items: await listCollectionsForOrderAdmin(request.server.db, request.query.orderId),
    }),
  );

  server.post(
    '/admin/finance/collections',
    { schema: recordCollectionSchema, preHandler: requireAdmin },
    async (request, reply) => {
      const collection = await recordCollectionAdmin(request.server.db, request.body, request.admin!.id);
      reply.status(201);
      return collection;
    },
  );

  server.post(
    '/admin/finance/collections/:id/void',
    { schema: voidCollectionSchema, preHandler: requireAdmin },
    async (request) =>
      voidCollectionAdmin(request.server.db, request.params.id, request.body.reason, request.admin!.id),
  );

  // --- Reconciliation ---

  server.get(
    '/admin/finance/reconciliations',
    { schema: listReconciliationsSchema, preHandler: requireAdmin },
    async (request) => ({ items: await listReconciliationsAdmin(request.server.db) }),
  );

  server.post(
    '/admin/finance/reconciliations',
    { schema: createReconciliationSchema, preHandler: requireAdmin },
    async (request, reply) => {
      const reconciliation = await createReconciliationAdmin(request.server.db, request.body, request.admin!.id);
      reply.status(201);
      return reconciliation;
    },
  );
}
