import { publicShippingZoneSchema } from '@fokak/shared';
import { z } from 'zod';

export const listShippingZonesPublicSchema = {
  response: { 200: z.object({ items: z.array(publicShippingZoneSchema) }) },
};
