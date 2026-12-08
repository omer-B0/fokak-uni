// Team Cookie vs Team Brownie (post-Phase-8 customer-site redesign) — pure,
// framework-free classification logic, mirroring priceCart.ts/composition.ts's
// shape (plain data in, plain data out, no DB access, fully unit-testable).
// Which side a product is on is an EXPLICIT FIELD: the product's own `team` (Zay Ma Teegy is BOTH), else its
// category's. Until 2026-09-22 it was keyed on slugs, which turned out to be hand-edited in the admin.
import type { Team } from '@fokak/shared';

export type TeamRow = { team: Team | null; units: number };

/**
 * Sums sold units per team. A standalone product line counts for its team, BOTH included. A box component counts
 * only for COOKIE or BROWNIE: a box is the cookie-and-brownie product, and the BOTH product is not box-eligible.
 */
export function tallyTeams(productRows: TeamRow[], componentRows: TeamRow[]) {
  let cookieUnits = 0;
  let brownieUnits = 0;
  let bothUnits = 0;
  for (const row of productRows) {
    if (row.team === 'COOKIE') cookieUnits += row.units;
    else if (row.team === 'BROWNIE') brownieUnits += row.units;
    else if (row.team === 'BOTH') bothUnits += row.units;
  }
  for (const row of componentRows) {
    if (row.team === 'COOKIE') cookieUnits += row.units;
    else if (row.team === 'BROWNIE') brownieUnits += row.units;
  }
  return { cookieUnits, brownieUnits, bothUnits };
}

export type OrderTeam = 'cookie' | 'brownie' | 'both';

// Which team (if any) a single order backed, from real unit counts already
// tallied against that order's own lines — never estimated. A tie (including
// 0-0-0, an order with no cookie/brownie/both-eligible lines at all — sauces,
// drinks, cookie fries) returns null rather than an arbitrary pick, per
// the project's design notes §1's "nothing shown is fabricated": an order that didn't clearly
// back one side doesn't get a fabricated team label.
export function classifyOrderTeam(
  cookieUnits: number,
  brownieUnits: number,
  bothUnits: number,
): OrderTeam | null {
  const max = Math.max(cookieUnits, brownieUnits, bothUnits);
  if (max === 0) return null;
  const leaders = (
    [
      ['cookie', cookieUnits],
      ['brownie', brownieUnits],
      ['both', bothUnits],
    ] as const
  ).filter(([, units]) => units === max);
  return leaders.length === 1 ? leaders[0]![0] : null;
}
