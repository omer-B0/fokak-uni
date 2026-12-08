import { sql } from 'drizzle-orm';
import { orders } from '../db/schema/index.js';

// A "live" order is one that still counts as business done or owed: not CANCELLED and not
// REFUNDED. Every dashboard figure, the receivables-aging report and the public team score use
// this ONE definition (shared, so no module imports another's repository for it), so they cannot disagree about an order.
//
// !!! REFUNDS ARE ASSUMED TO RETURN THE WHOLE ORDER. !!!
// FOKAK's only refund is an order-level status change with no amount, and it is always the entire
// order, so dropping a REFUNDED order from every figure (and from Book cash) is exactly right today.
// The day partial refunds, or a recorded refund amount, exist, this becomes WRONG: a partly refunded
// order would vanish from Collected/Booked entirely (or be subtracted in full). Whoever adds partial
// refunds must revisit this predicate, findSalesSummaryForFinance, Book cash (finance/service.ts),
// the aging report and the team-score queries in the same change. See docs/open-items.md.
export const LIVE_ORDER = sql`${orders.status} not in ('CANCELLED', 'REFUNDED')`;
