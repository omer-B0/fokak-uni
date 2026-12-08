import type { FlavorVariant, ProductSummary } from '@fokak/shared';
import { SelectField } from '../../components/ui/Field';
import { useLanguage } from '../../i18n/provider';
import { saucePotFor, type SaucePot } from '../../lib/sauceArt';

// One sauce a customer can pick: the product it belongs to (which is what
// carries the recognisable name — "Ghara2ha", not "Cup") paired with the
// single sellable variant underneath it.
export type SauceOption = {
  productId: string;
  variantId: string;
  nameEn: string;
  nameAr: string;
  /** The product's "Default sauce" place (1 = the first cup), or null. */
  defaultSauceRank: number | null;
  /** What one cup costs when bought as an EXTRA (its own cart line) — never charged for a free cup. */
  priceMinor: number;
  /** Its pot drawing (lib/sauceArt.ts), so the paid list shows the sauce, not just its name. */
  pot: SaucePot;
};

// Every sauce product has exactly one variant ('cup', see the seed), so
// "the sauce" and "the variant" are one-to-one in practice — but that's a
// seeding convention, not a guarantee, so this picks the first AVAILABLE
// variant rather than assuming there is only ever one. A sauce product
// with no available variant is dropped: offering it would put an id into
// the cart that the server then rejects as SOLD_OUT.
export function toSauceOptions(products: ProductSummary[]): SauceOption[] {
  return products.flatMap((product) => {
    const variant: FlavorVariant | undefined = product.variants.find((v) => v.status === 'AVAILABLE');
    if (!variant) return [];
    return [
      {
        productId: product.id,
        variantId: variant.id,
        defaultSauceRank: product.defaultSauceRank,
        nameEn: product.nameEn,
        nameAr: product.nameAr,
        priceMinor: variant.priceMinor,
        pot: saucePotFor(product),
      },
    ];
  });
}

// The defaults come from @fokak/shared's defaultSauceSelection (the "Default sauce" rank on each sauce).

/**
 * The free-sauce slots for one variant with free sauce cups (Bites, Cookie Fries) — one select per cup.
 *
 * Selects rather than a custom control on purpose: this has to work on a
 * phone in two languages, and a native select gets the OS picker,
 * keyboard support and RTL for free. There is no "none" option, because
 * the sauce is included whether or not the customer cares — leaving a slot
 * empty would send a short array, which the server correctly rejects.
 */
export default function SaucePicker({
  count,
  options,
  value,
  onChange,
  disabled = false,
}: {
  /** How many cups this variant includes — 1, 2 or 3 in practice. */
  count: number;
  options: SauceOption[];
  /** Current selection, one entry per slot. Length always equals `count`. */
  value: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
}) {
  const { language, t } = useLanguage();
  if (count <= 0 || options.length === 0) return null;

  return (
    <div className="mt-3 space-y-2 border-t border-fokak-purple/10 pt-3">
      {/* ink/70, not /60. At /60 this measured 4.44:1 on the ticket's white — under the 4.5 small
          text needs — and nothing caught it for months because the browser audit only ever opened a
          COOKIES and a BROWNIES product page, and this label appears on neither (it needs a variant
          with free sauce cups: Bites and Cookie Fries). The audit now opens one product page per
          category. Measured after the change: 6.17:1. */}
      <p className="text-xs font-bold uppercase tracking-wide text-fokak-purple/70">
        {t('product.chooseSauces')}
        {/* FREE, said in words beside the heading (2026-12-01): the paid extras below must never be mistaken for these. */}
        <span data-free-cups-note className="ms-1.5 normal-case tracking-normal">{t('product.freeSaucesNote')}</span>
      </p>
      {Array.from({ length: count }).map((_, slot) => (
        <SelectField
          key={slot}
          // Slot index is a stable key here: the list length is fixed by
          // the variant's own entitlement and slots are never reordered or
          // removed, only reassigned.
          label={count === 1 ? t('product.sauce') : `${t('product.sauce')} ${slot + 1}`}
          value={value[slot] ?? ''}
          disabled={disabled}
          onChange={(event) => {
            const next = [...value];
            next[slot] = event.target.value;
            onChange(next);
          }}
        >
          {options.map((option) => (
            <option key={option.variantId} value={option.variantId}>
              {language === 'ar' ? option.nameAr : option.nameEn}
            </option>
          ))}
        </SelectField>
      ))}
    </div>
  );
}
