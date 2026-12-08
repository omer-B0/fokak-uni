import type { FastifyInstance } from 'fastify';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app.js';
import { loadEnv } from '../../../config/env.js';
import { adminUsers, supplierInvoices, supplierPayments, suppliers } from '../../../db/schema/index.js';
import { recordSupplierPaymentAdmin } from '../service.js';

// Owner, 2026-10-06: "recordSupplierPaymentAdmin writes twice outside a transaction. Wrap it in one … This is money."
// The second write is made to FAIL for real, inside Postgres (a trigger), and the first must not survive it.

describe('recording a supplier payment is all-or-nothing', () => {
  let app: FastifyInstance;
  let adminId: string;
  let supplierId: string;

  beforeAll(async () => {
    app = await buildApp(loadEnv());
    const [admin] = await app.db
      .insert(adminUsers)
      .values({ name: 'AP Atomic', email: `ap-atomic-${Date.now()}@fokak.com`, passwordHash: 'x', role: 'OWNER' })
      .returning();
    adminId = admin!.id;
    const [supplier] = await app.db.insert(suppliers).values({ name: `AP Atomic Supplier ${Date.now()}` }).returning();
    supplierId = supplier!.id;
  });

  afterAll(async () => {
    await app.db.execute(sql.raw('DROP TRIGGER IF EXISTS ap_atomic_fail ON supplier_invoices'));
    await app.db.execute(sql.raw('DROP FUNCTION IF EXISTS ap_atomic_fail()'));
    const invoices = await app.db.select({ id: supplierInvoices.id }).from(supplierInvoices).where(eq(supplierInvoices.supplierId, supplierId));
    for (const invoice of invoices) await app.db.delete(supplierPayments).where(eq(supplierPayments.supplierInvoiceId, invoice.id));
    await app.db.delete(supplierInvoices).where(eq(supplierInvoices.supplierId, supplierId));
    await app.db.delete(suppliers).where(eq(suppliers.id, supplierId));
    await app.db.delete(adminUsers).where(eq(adminUsers.id, adminId));
    await app.close();
  });

  const newInvoice = async (amountMinor: number) => {
    const [invoice] = await app.db.insert(supplierInvoices).values({ supplierId, amountMinor }).returning();
    return invoice!;
  };
  const payments = (invoiceId: string) => app.db.select().from(supplierPayments).where(eq(supplierPayments.supplierInvoiceId, invoiceId));
  const pay = (invoiceId: string, amountMinor: number) =>
    recordSupplierPaymentAdmin(app.db, invoiceId, { date: '2026-10-06', amountMinor, method: 'CASH' }, adminId);

  it('a failure on the status update leaves NO payment behind', async () => {
    const invoice = await newInvoice(50000);
    await app.db.execute(
      sql.raw(`CREATE OR REPLACE FUNCTION ap_atomic_fail() RETURNS trigger AS $$
        BEGIN IF NEW.id = '${invoice.id}' THEN RAISE EXCEPTION 'injected failure on the second write'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql`),
    );
    await app.db.execute(sql.raw('CREATE TRIGGER ap_atomic_fail BEFORE UPDATE ON supplier_invoices FOR EACH ROW EXECUTE FUNCTION ap_atomic_fail()'));
    try {
      await expect(pay(invoice.id, 20000)).rejects.toThrow();
    } finally {
      await app.db.execute(sql.raw('DROP TRIGGER IF EXISTS ap_atomic_fail ON supplier_invoices'));
    }

    expect(await payments(invoice.id)).toHaveLength(0);
    const [after] = await app.db.select().from(supplierInvoices).where(eq(supplierInvoices.id, invoice.id));
    expect(after!.status).toBe('OPEN');

    // And with nothing in the way, the same payment records normally.
    await pay(invoice.id, 20000);
    expect(await payments(invoice.id)).toHaveLength(1);
  });

  // DETERMINISTIC (owner, 2026-10-06: "Force the interleaving … and confirm it fails against the pre-lock code"). The race
  // needs the first payment to write its status LATE, from a sum taken before the second payment existed. A
  // STATEMENT-level BEFORE UPDATE trigger runs before any row is locked, so a one-shot sleep there delays the first
  // payment's status write while the second payment runs start to finish. Pre-lock code: the second writes PAID,
  // then the first overwrites it with its stale PARTIALLY_PAID — always. With the invoice lock taken first, the
  // second payment waits for the first to commit and its sum sees both.
  it('two payments at once both count — the stale-status interleaving forced, not hoped for', async () => {
    const invoice = await newInvoice(40000);
    // The "only the first time" flag is a SEQUENCE: nextval never waits on another session and is never rolled
    // back. (A flag ROW was tried first and was wrong: the second payment's trigger blocked on the first's deleted
    // row, which serialised the two and let the pre-lock code pass.)
    await app.db.execute(sql.raw('DROP SEQUENCE IF EXISTS ap_race_seq'));
    await app.db.execute(sql.raw('CREATE SEQUENCE ap_race_seq'));
    await app.db.execute(
      sql.raw(`CREATE OR REPLACE FUNCTION ap_race_sleep() RETURNS trigger AS $$
        BEGIN IF nextval('ap_race_seq') = 1 THEN PERFORM pg_sleep(1.5); END IF; RETURN NULL; END $$ LANGUAGE plpgsql`),
    );
    await app.db.execute(sql.raw('CREATE TRIGGER ap_race_sleep BEFORE UPDATE ON supplier_invoices FOR EACH STATEMENT EXECUTE FUNCTION ap_race_sleep()'));
    try {
      const first = pay(invoice.id, 20000);
      await new Promise((resolve) => setTimeout(resolve, 300)); // the first is now asleep before its status write
      const second = pay(invoice.id, 20000);
      await Promise.all([first, second]);
    } finally {
      await app.db.execute(sql.raw('DROP TRIGGER IF EXISTS ap_race_sleep ON supplier_invoices'));
      await app.db.execute(sql.raw('DROP FUNCTION IF EXISTS ap_race_sleep()'));
      await app.db.execute(sql.raw('DROP SEQUENCE IF EXISTS ap_race_seq'));
    }
    expect(await payments(invoice.id)).toHaveLength(2);
    const [after] = await app.db.select().from(supplierInvoices).where(eq(supplierInvoices.id, invoice.id));
    expect(after!.status).toBe('PAID');
  }, 15_000);
});
