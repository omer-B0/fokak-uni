import type { Queryable } from '../../db/client.js';
import { findCustomerByPhone, insertCustomer } from './repository.js';

// Silent linkage only (the project's design notes decision #7 stands — no accounts, no
// login, nothing visible to the guest checkout flow). Called from
// orders/service.ts for both website checkout and admin-recorded manual
// sales, so receivables/CRM reporting can group orders by person. Returns
// null when no phone is available to link on (an anonymous manual sale).
export async function findOrCreateCustomerByPhone(
  db: Queryable,
  input: { name: string; phone: string | null; email: string | null },
): Promise<string | null> {
  if (!input.phone) return null;

  const existing = await findCustomerByPhone(db, input.phone);
  if (existing) return existing.id;

  const created = await insertCustomer(db, { name: input.name, phone: input.phone, email: input.email });
  return created.id;
}

// A plain, read-only lookup — used by accounts/service.ts at sign-in to resolve a phone number to the customer id its
// orders were silently linked to (the public personal team score that also used it was removed on 2026-10-25),
// without a second module reaching into
// this module's own repository/table directly (the module-boundary rule:
// cross-module calls go service -> service). Returns null for a phone
// with no order history at all — not an error, since "you've never
// ordered" is a perfectly normal, honestly-reportable answer.
export async function getCustomerIdByPhone(db: Queryable, phone: string): Promise<string | null> {
  const customer = await findCustomerByPhone(db, phone);
  return customer?.id ?? null;
}

// Customer accounts (2026-09-25). Resolves the customers row a sign-in
// attaches to, creating one when this phone has never ordered.
//
// customers.name is NOT NULL and a sign-in gives us nothing but a phone
// number, so a brand-new row is named for its own phone number rather than
// with an invented placeholder — it is the only true thing we know, and it
// is what an admin looking at the CRM list needs to recognise the row. The
// account's own displayName is seeded separately, from the most recent
// order's checkout name, and stays null when there is no order to take it
// from (docs/accounts-foundation-plan.md §4.1). Nothing here fabricates a
// name, and nothing here rewrites an existing customers row.
export async function findOrCreateCustomerForSignIn(db: Queryable, phone: string): Promise<string> {
  const existing = await findCustomerByPhone(db, phone);
  if (existing) return existing.id;
  const created = await insertCustomer(db, { name: phone, phone, email: null });
  return created.id;
}
