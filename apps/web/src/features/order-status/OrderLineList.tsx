import type { PricedLine } from '@fokak/shared';
import Card from '../../components/ui/Card';
import { useLanguage } from '../../i18n/provider';
import { formatItemName, formatLineLabel } from '../../lib/cartDisplay';
import { formatMoney } from '../../lib/formatMoney';

// Order lines already carry their own name/component snapshots from the
// server (decision #8), so — unlike the cart/checkout pages — this never
// needs a catalog fetch to resolve a box's contents.
export default function OrderLineList({ lines }: { lines: PricedLine[] }) {
  const { language, t } = useLanguage();

  return (
    <ul className="space-y-2">
      {lines.map((line, index) => (
        <li key={index}>
          <Card>
            <div className="flex items-center justify-between gap-3">
              <span className="font-medium text-fokak-purple">
                {formatLineLabel(
                  formatItemName(
                    language === 'ar' ? line.nameAr : line.nameEn,
                    // Only a PRODUCT line has one. A BOX line's name is
                    // already the box size's, which needs nothing added.
                    line.kind === 'PRODUCT'
                      ? (language === 'ar' ? line.productNameAr : line.productNameEn)
                      : undefined,
                  ),
                  line.quantity,
                )}
              </span>
              <span className="font-bold text-fokak-purple">{formatMoney(line.lineTotalMinor, language)}</span>
            </div>
            {/* A PRODUCT line's extras are its free sauces; a BOX line's
                are its contents. Same rendering, different label — the
                sauce line says "free" explicitly so nobody reads it as an
                unpriced add-on they'll be charged for later. */}
            {line.kind === 'PRODUCT' && line.sauces && line.sauces.length > 0 && (
              <p className="mt-1 text-sm latin:font-medium text-fokak-purple/70">
                {t('product.includedSauces')}{' '}
                {line.sauces
                  .map(
                    (sauce) =>
                      `${sauce.quantity} × ${language === 'ar' ? sauce.productNameAr : sauce.productNameEn}`,
                  )
                  .join(', ')}
              </p>
            )}
            {line.kind === 'BOX' && line.components.length > 0 && (
              <p className="mt-1 text-sm latin:font-medium text-fokak-purple/70">
                {/* The PRODUCT name, not the flavor name: every
                    box-eligible variant in the real catalog is named for
                    its size, so flavorName rendered a whole box as
                    "2 × 60g, 2 × 60g". Same bug, same fix, as
                    formatBoxComposition on the cart. */}
                {line.components
                  .map(
                    (component) =>
                      `${component.quantity} × ${language === 'ar' ? component.productNameAr : component.productNameEn}`,
                  )
                  .join(', ')}
              </p>
            )}
          </Card>
        </li>
      ))}
    </ul>
  );
}
