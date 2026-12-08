import { sql } from 'drizzle-orm';
import { expenses } from '../db/schema/index.js';

// THE POT'S SIDE OF AN EXPENSE (owner, 2026-11-06): what left the business's own cash is every expense EXCEPT one a
// partner paid personally. An expense with no payer recorded — every expense before payers existed — still counts as
// paid from the pot, so Book cash did not move the day this shipped. The one definition, used by Book cash (finance
// dashboard and reconciliation) and the cash-flow report. Never write the condition out again elsewhere.
export const PAID_FROM_POT = sql`${expenses.paidFrom} IS DISTINCT FROM 'PARTNER'`;
