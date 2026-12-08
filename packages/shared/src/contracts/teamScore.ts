import { z } from 'zod';

// GET /orders/team-score — a live, real-data-only running tally of Team
// Cookie vs Team Brownie (post-Phase-8 redesign, the project's design notes §1). Every
// number here is computed fresh from real order line items at request
// time (apps/api/src/modules/orders/repository.ts's findTeamScoreTotals) —
// nothing cached, nothing estimated. `hasEnoughData` is the honest
// "not enough orders yet" gate: the frontend must not render a leaderboard
// narrative when it's false, even though the underlying counts are real.
export const teamScoreResponseSchema = z.object({
  cookieUnits: z.number().int(),
  brownieUnits: z.number().int(),
  bothUnits: z.number().int(),
  hasEnoughData: z.boolean(),
  // Only ever set when hasEnoughData is true; null on a genuine tie.
  leadingTeam: z.enum(['cookie', 'brownie']).nullable(),
});
export type TeamScoreResponse = z.infer<typeof teamScoreResponseSchema>;

// (The PERSONAL tally — any phone number's own cookie / brownie counts — was REMOVED on 2026-10-25, owner's decision:
// it answered for any number with no check, so anyone could learn a stranger's purchase history from their phone
// number alone. It returns behind sign-in when customer accounts launch. Only the site-wide score above is public.)
