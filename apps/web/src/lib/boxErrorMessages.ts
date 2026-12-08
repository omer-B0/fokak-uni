import type { BoxCompositionError } from '@fokak/shared';
import type { TranslationKey } from '../i18n/provider';

export const BOX_ERROR_I18N_KEY: Record<BoxCompositionError['code'], TranslationKey> = {
  EMPTY_SELECTION: 'boxBuilder.errors.emptySelection',
  VARIANT_NOT_FOUND: 'boxBuilder.errors.variantNotFound',
  VARIANT_NOT_BOX_ELIGIBLE: 'boxBuilder.errors.variantNotEligible',
  VARIANT_SOLD_OUT: 'boxBuilder.errors.variantSoldOut',
  VARIANT_BELOW_MIN: 'boxBuilder.errors.variantBelowMin',
  VARIANT_ABOVE_MAX: 'boxBuilder.errors.variantAboveMax',
  CAPACITY_EXCEEDED: 'boxBuilder.errors.capacityExceeded',
  CAPACITY_NOT_FULL: 'boxBuilder.errors.capacityNotFull',
};

export function boxErrorMessage(error: BoxCompositionError, t: (key: TranslationKey) => string): string {
  const template = t(BOX_ERROR_I18N_KEY[error.code]);
  return template
    .replace('{min}', String(error.min ?? ''))
    .replace('{max}', String(error.max ?? ''))
    .replace('{actual}', String(error.actual ?? ''))
    .replace('{capacity}', String(error.capacity ?? ''));
}
