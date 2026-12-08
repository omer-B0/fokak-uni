import { z } from 'zod';
import { pinAreasSchema } from '../lib/location.js';

// Public, unauthenticated view of an active shipping zone — just enough
// for the checkout governorate <select> to only ever offer a serviceable
// governorate. The full admin shape (fees, thresholds, ETA, isActive) lives
// only behind /admin/shipping-zones.
export const publicShippingZoneSchema = z.object({
  id: z.string().uuid(),
  nameEn: z.string(),
  nameAr: z.string(),
  governorates: z.array(z.string()),
  // Each governorate's pin box (migration 0021, lib/location.ts pinAreaFor) — public so the checkout and the account
  // page offer, bound and start the map exactly as the server will check it. Coordinates of a delivery area, nothing more.
  pinAreas: pinAreasSchema.nullable(),
});
export type PublicShippingZone = z.infer<typeof publicShippingZoneSchema>;
