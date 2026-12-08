import { eq } from 'drizzle-orm';
import type { Queryable } from '../../db/client.js';
import { customers } from '../../db/schema/index.js';

export async function findCustomerByPhone(db: Queryable, phone: string) {
  const [row] = await db.select().from(customers).where(eq(customers.phone, phone)).limit(1);
  return row ?? null;
}

export async function insertCustomer(db: Queryable, values: typeof customers.$inferInsert) {
  const [row] = await db.insert(customers).values(values).returning();
  if (!row) throw new Error('Failed to insert customer');
  return row;
}
