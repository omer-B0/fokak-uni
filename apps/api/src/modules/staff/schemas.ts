import { z } from 'zod';

export const staffLoginRequestSchema = z.object({
  staffUserId: z.string().uuid(),
  pin: z.string().trim().min(4).max(6),
});

export const staffSummarySchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  role: z.literal('BOOTH_STAFF'),
});

export const staffLoginSchema = {
  body: staffLoginRequestSchema,
  response: { 200: staffSummarySchema },
};

export const staffMeSchema = {
  response: { 200: staffSummarySchema },
};

// Public, unauthenticated roster for the (future) POS login screen to
// render tappable name tiles — deliberately minimal (id + name only, no
// phone/isActive) since anyone with physical access to a booth device can
// see this without logging in yet.
export const staffRosterEntrySchema = z.object({ id: z.string().uuid(), name: z.string() });

export const listStaffRosterSchema = {
  response: { 200: z.object({ items: z.array(staffRosterEntrySchema) }) },
};
