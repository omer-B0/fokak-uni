import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { requireAdmin } from '../admin/hooks.js';
import {
  createSupplierInvoiceSchema,
  createSupplierItemSchema,
  createSupplierSchema,
  createSupplyItemSchema,
  getSupplierApBalanceSchema,
  listPriceHistorySchema,
  listSupplierInvoicesSchema,
  listSupplierItemsSchema,
  listSupplierPaymentsSchema,
  listSuppliersSchema,
  listSupplyItemsSchema,
  recordSupplierPaymentSchema,
  recordSupplyItemPriceSchema,
  updateSupplierSchema,
  updateSupplyItemSchema,
} from './adminSchemas.js';
import {
  createSupplierAdmin,
  createSupplierInvoiceAdmin,
  createSupplierItemAdmin,
  createSupplyItemAdmin,
  getSupplierApBalanceAdmin,
  listPriceHistoryAdmin,
  listSupplierInvoicesAdmin,
  listSupplierItemsAdmin,
  listSupplierPaymentsAdmin,
  listSuppliersAdmin,
  listSupplyItemsAdmin,
  recordSupplierPaymentAdmin,
  recordSupplyItemPriceAdmin,
  updateSupplierAdmin,
  updateSupplyItemAdmin,
} from './service.js';

export async function registerAdminSupplyRoutes(app: FastifyInstance) {
  const server = app.withTypeProvider<ZodTypeProvider>();

  // --- Supply items ---

  server.get(
    '/admin/supply-items',
    { schema: listSupplyItemsSchema, preHandler: requireAdmin },
    async (request) => ({ items: await listSupplyItemsAdmin(request.server.db, request.query.itemType) }),
  );

  server.post(
    '/admin/supply-items',
    { schema: createSupplyItemSchema, preHandler: requireAdmin },
    async (request, reply) => {
      const item = await createSupplyItemAdmin(request.server.db, request.body);
      reply.status(201);
      return item;
    },
  );

  server.patch(
    '/admin/supply-items/:id',
    { schema: updateSupplyItemSchema, preHandler: requireAdmin },
    async (request) => updateSupplyItemAdmin(request.server.db, request.params.id, request.body),
  );

  server.get(
    '/admin/supply-items/:id/price-history',
    { schema: listPriceHistorySchema, preHandler: requireAdmin },
    async (request) => ({ items: await listPriceHistoryAdmin(request.server.db, request.params.id) }),
  );

  server.post(
    '/admin/supply-items/:id/price-history',
    { schema: recordSupplyItemPriceSchema, preHandler: requireAdmin },
    async (request, reply) => {
      const price = await recordSupplyItemPriceAdmin(
        request.server.db,
        request.params.id,
        request.body,
        request.admin!.id,
      );
      reply.status(201);
      return price;
    },
  );

  // --- Suppliers ---

  server.get('/admin/suppliers', { schema: listSuppliersSchema, preHandler: requireAdmin }, async (request) => ({
    items: await listSuppliersAdmin(request.server.db),
  }));

  server.post(
    '/admin/suppliers',
    { schema: createSupplierSchema, preHandler: requireAdmin },
    async (request, reply) => {
      const supplier = await createSupplierAdmin(request.server.db, request.body);
      reply.status(201);
      return supplier;
    },
  );

  server.patch(
    '/admin/suppliers/:id',
    { schema: updateSupplierSchema, preHandler: requireAdmin },
    async (request) => updateSupplierAdmin(request.server.db, request.params.id, request.body),
  );

  server.get(
    '/admin/suppliers/:id/balance',
    { schema: getSupplierApBalanceSchema, preHandler: requireAdmin },
    async (request) => getSupplierApBalanceAdmin(request.server.db, request.params.id),
  );

  // --- Supplier <-> item links ---

  server.get(
    '/admin/supplier-items',
    { schema: listSupplierItemsSchema, preHandler: requireAdmin },
    async (request) => ({
      items: await listSupplierItemsAdmin(request.server.db, {
        supplierId: request.query.supplierId,
        supplyItemId: request.query.supplyItemId,
      }),
    }),
  );

  server.post(
    '/admin/supplier-items',
    { schema: createSupplierItemSchema, preHandler: requireAdmin },
    async (request, reply) => {
      const link = await createSupplierItemAdmin(request.server.db, request.body);
      reply.status(201);
      return link;
    },
  );

  // --- Accounts payable ledger ---

  server.get(
    '/admin/supplier-invoices',
    { schema: listSupplierInvoicesSchema, preHandler: requireAdmin },
    async (request) => ({
      items: await listSupplierInvoicesAdmin(request.server.db, request.query.supplierId),
    }),
  );

  server.post(
    '/admin/supplier-invoices',
    { schema: createSupplierInvoiceSchema, preHandler: requireAdmin },
    async (request, reply) => {
      const invoice = await createSupplierInvoiceAdmin(request.server.db, request.body);
      reply.status(201);
      return invoice;
    },
  );

  server.get(
    '/admin/supplier-invoices/:id/payments',
    { schema: listSupplierPaymentsSchema, preHandler: requireAdmin },
    async (request) => ({ items: await listSupplierPaymentsAdmin(request.server.db, request.params.id) }),
  );

  server.post(
    '/admin/supplier-invoices/:id/payments',
    { schema: recordSupplierPaymentSchema, preHandler: requireAdmin },
    async (request, reply) => {
      const payment = await recordSupplierPaymentAdmin(
        request.server.db,
        request.params.id,
        request.body,
        request.admin!.id,
      );
      reply.status(201);
      return payment;
    },
  );
}
