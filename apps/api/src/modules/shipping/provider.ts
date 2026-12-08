import type { Queryable } from '../../db/client.js';

export type ShippingResolution = {
  zoneId: string;
  zoneNameEn: string;
  zoneNameAr: string;
  feeMinor: number;
  freeShippingThresholdMinor: number | null;
} | null;

export interface ShippingProvider {
  resolve(db: Queryable, governorate: string): Promise<ShippingResolution>;
}
