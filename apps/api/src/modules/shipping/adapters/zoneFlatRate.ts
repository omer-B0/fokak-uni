import { findShippingZoneByGovernorate } from '../repository.js';
import type { ShippingProvider } from '../provider.js';

// V1's only shipping method (decision #10): a flat fee per governorate,
// resolved by matching against shipping_zones.governorates.
export const zoneFlatRateProvider: ShippingProvider = {
  async resolve(db, governorate) {
    const zone = await findShippingZoneByGovernorate(db, governorate);
    if (!zone) return null;
    return {
      zoneId: zone.id,
      zoneNameEn: zone.nameEn,
      zoneNameAr: zone.nameAr,
      feeMinor: zone.feeMinor,
      freeShippingThresholdMinor: zone.freeShippingThresholdMinor,
    };
  },
};
