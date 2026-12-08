import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { defaultSauceSelection, MAX_PAID_SAUCE_CUPS, SAUCES_CATEGORY_SLUG, type ProductListResponse, type ProductSummary } from '@fokak/shared';
import Button from '../../components/ui/Button';
import Card from '../../components/ui/Card';
import SauceCup from '../../components/ui/SauceCup';
import SwapLabel from '../../components/ui/SwapLabel';
import { IconCheckCircle } from '../../components/ui/icons';
import { useLanguage } from '../../i18n/provider';
import { apiGet } from '../../lib/apiClient';
import { formatMoney } from '../../lib/formatMoney';
import { useCart } from '../../stores/cart';
import SaucePicker, { toSauceOptions, type SauceOption } from './SaucePicker';

// THE SIZE LIST, ONE COMPONENT (owner, 2026-12-01): the product page and the quick view show the SAME thing — every size
// with its price and its own Add, the free-sauce picker under each size that includes sauce, and the PAID extra sauces
// below — so "Choose size" / "Choose sauce" can finish the purchase in the quick view without leaving the menu.
//
// CART CALLS: only the existing `addProductLine` — the size with its free sauces (`addProductLine(variantId, 1,
// sauces)`, exactly the product page's old call), and an extra sauce as its OWN line (`addProductLine(sauceVariantId)`,
// exactly what that sauce's own card does). Nothing here prices anything: the server does (priceCart).
//
// FREE vs PAID, never confused (owner: "a customer must never be surprised at the total"):
//   - free cups: chosen in each size's picker, headed "Your free sauces — Included in the price", never a price shown;
//   - paid cups: their own section, "Extra sauce, paid", each sauce with its price, added as its own cart line — so the
//     cart and the checkout total show it as a separate priced line. Capped at MAX_PAID_SAUCE_CUPS per order (shared;
//     the server refuses more).

// The sauce list is the same for every product: fetched once per page load and shared (a failure is not cached, so
// the next open tries again). A list that will not load is quiet on purpose: the size still adds, and the server fills
// the free cups with their defaults — a sauce list must never stop someone buying.
let saucesRequest: Promise<SauceOption[]> | null = null;
function loadSauceOptions(): Promise<SauceOption[]> {
  saucesRequest ??= apiGet<ProductListResponse>('/products')
    .then((response) => toSauceOptions(response.items.filter((item) => item.category?.slug === SAUCES_CATEGORY_SLUG)))
    .catch(() => {
      saucesRequest = null;
      return [];
    });
  return saucesRequest;
}

function useSauceOptions(needed: boolean): SauceOption[] | null {
  const [options, setOptions] = useState<SauceOption[] | null>(null);
  useEffect(() => {
    if (!needed) return undefined;
    let cancelled = false;
    void loadSauceOptions().then((loaded) => {
      if (!cancelled) setOptions(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [needed]);
  return options;
}

// "ADD TO CART MUST NOT LOCK OUT" (owner, 2026-12-02): the button is never disabled by a press — a second press adds
// again at once. Each press is NUMBERED: the check re-pops on every press (keyed by the number), and only the LATEST
// press's timer puts the label back (the first press's timer used to clear "Added!" 1.5 s after IT, mid-second-press).
const ADDED_MS = 1500;
function useJustAdded() {
  const [added, setAdded] = useState<{ id: string; press: number } | null>(null);
  const presses = useRef(0);
  const mark = useCallback((id: string) => {
    const press = ++presses.current;
    setAdded({ id, press });
    window.setTimeout(() => setAdded((current) => (current?.press === press ? null : current)), ADDED_MS);
  }, []);
  return [added, mark] as const;
}

export default function SizeChooser({ product }: { product: Pick<ProductSummary, 'variants'> }) {
  const { language, t } = useLanguage();
  const { addProductLine } = useCart();
  const [added, markAdded] = useJustAdded();

  // How many free cups each size includes — empty for everything without free sauce, which keeps every other product
  // on exactly its previous path (no sauce request, no picker).
  const sauceCountByVariantId = useMemo(
    () => Object.fromEntries(product.variants.filter((variant) => variant.includedSauceCups > 0).map((variant) => [variant.id, variant.includedSauceCups])) as Record<string, number>,
    [product.variants],
  );
  const needsSauces = Object.keys(sauceCountByVariantId).length > 0;
  const sauceOptions = useSauceOptions(needsSauces);

  // Selections per size, prefilled once the options arrive with the "Default sauce" ranks. Never overwritten later: a
  // customer's own choice survives a re-render.
  const [sauceSelections, setSauceSelections] = useState<Record<string, string[]>>({});
  useEffect(() => {
    if (!sauceOptions || sauceOptions.length === 0) return;
    setSauceSelections((previous) => {
      let changed = false;
      const next = { ...previous };
      for (const [variantId, count] of Object.entries(sauceCountByVariantId)) {
        if (next[variantId]) continue;
        next[variantId] = defaultSauceSelection(count, sauceOptions);
        changed = true;
      }
      return changed ? next : previous;
    });
  }, [sauceOptions, sauceCountByVariantId]);

  function handleAdd(variantId: string) {
    // A size with free cups carries its chosen sauces; everything else passes `undefined` — "no picker was involved".
    addProductLine(variantId, 1, sauceSelections[variantId]);
    markAdded(variantId);
  }

  return (
    <div data-size-chooser>
      <ul className="space-y-3">
        {product.variants.map((variant) => {
          const isSoldOut = variant.status === 'SOLD_OUT';
          const name = language === 'ar' ? variant.nameAr : variant.nameEn;
          return (
            <li key={variant.id} aria-disabled={isSoldOut} data-size-row={variant.id}>
              <Card tone="neutral" sharp padding={false} className="border-[3px] border-fokak-purple p-3.5 shadow-[4px_4px_0_#241F3A]">
                <div className="flex items-center justify-between gap-3">
                  <span className={isSoldOut ? 'text-fokak-purple/60' : 'font-display text-lg font-extrabold text-fokak-purple'}>{name}</span>
                  <span className="flex items-center gap-3">
                    {isSoldOut ? (
                      <span className="rounded-full bg-fokak-purple/10 px-2.5 py-0.5 text-xs font-semibold latin:font-bold text-fokak-purple">
                        {t('product.soldOut')}
                      </span>
                    ) : (
                      <span className="font-bold latin:font-extrabold text-fokak-purple">{formatMoney(variant.priceMinor, language)}</span>
                    )}
                    {!isSoldOut && (
                      <Button type="button" size="sm" data-repeat-press aria-label={`${t('cart.add')}: ${name}`} onClick={() => handleAdd(variant.id)}>
                        <SwapLabel
                          shown={added?.id === variant.id ? 1 : 0}
                          labels={[
                            <span key="add">{t('cart.add')}</span>,
                            <>
                              <IconCheckCircle key={added?.press} className="h-4 w-4 animate-fokak-pop motion-reduce:animate-none" />
                              <span>{t('cart.added')}</span>
                            </>,
                          ]}
                        />
                        <span aria-live="polite" className="sr-only">
                          {added?.id === variant.id ? t('cart.added') : ''}
                        </span>
                      </Button>
                    )}
                  </span>
                </div>
                {/* Sold-out sizes get no picker: there is nothing to add. */}
                {!isSoldOut && sauceCountByVariantId[variant.id] && sauceOptions && (
                  <SaucePicker
                    count={sauceCountByVariantId[variant.id]!}
                    options={sauceOptions}
                    value={sauceSelections[variant.id] ?? []}
                    onChange={(next) => setSauceSelections((previous) => ({ ...previous, [variant.id]: next }))}
                  />
                )}
              </Card>
            </li>
          );
        })}
      </ul>
      {/* PAID EXTRAS: only for a product whose sizes include free cups, and only once the free cups are filled (they are
          prefilled the moment the sauce list arrives, so the free choice is always made before this appears). */}
      {needsSauces && sauceOptions && sauceOptions.length > 0 && <ExtraSauces options={sauceOptions} />}
    </div>
  );
}

function ExtraSauces({ options }: { options: SauceOption[] }) {
  const { language, t } = useLanguage();
  const { lines, addProductLine } = useCart();
  const [justAdded, markAdded] = useJustAdded();
  const sauceIds = new Set(options.map((option) => option.variantId));
  // What the cart already holds of each sauce as its OWN line — the paid cups. A free cup is part of its size's line and
  // never appears here.
  const inCart = (variantId: string) => lines.reduce((sum, line) => (line.kind === 'PRODUCT' && line.flavorVariantId === variantId && !line.sauceFlavorVariantIds?.length ? sum + line.quantity : sum), 0);
  const paidInCart = lines.reduce((sum, line) => (line.kind === 'PRODUCT' && sauceIds.has(line.flavorVariantId) ? sum + line.quantity : sum), 0);
  const atLimit = paidInCart >= MAX_PAID_SAUCE_CUPS;

  return (
    <section data-extra-sauces aria-labelledby="extra-sauces-heading" className="mt-4">
      <Card tone="neutral" sharp padding={false} className="border-[3px] border-fokak-purple p-3.5 shadow-[4px_4px_0_#241F3A]">
        <h3 id="extra-sauces-heading" className="font-display text-base font-extrabold text-fokak-purple">
          {t('product.extraSauce.heading')}
        </h3>
        <p className="mt-1 text-sm latin:font-medium text-fokak-purple/80">{t('product.extraSauce.note')}</p>
        <ul className="mt-3 space-y-2.5">
          {options.map((option) => {
            const name = language === 'ar' ? option.nameAr : option.nameEn;
            const price = formatMoney(option.priceMinor, language);
            const count = inCart(option.variantId);
            return (
              <li key={option.variantId} data-extra-sauce={option.variantId} className="flex items-center gap-3">
                <span aria-hidden="true" className="relative block h-10 w-10 shrink-0">
                  <SauceCup colour={option.pot.colour} swirl={option.pot.swirl} flakes={option.pot.flakes} className="absolute inset-0" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-bold text-fokak-purple">{name}</span>
                  {count > 0 && (
                    <span data-extra-sauce-count className="block text-xs latin:font-medium text-fokak-purple/80">
                      {t('product.extraSauce.inCart').replace('{n}', String(count))}
                    </span>
                  )}
                </span>
                <span className="whitespace-nowrap font-bold latin:font-extrabold text-fokak-purple">{price}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  data-repeat-press
                  disabled={atLimit}
                  aria-describedby={atLimit ? 'extra-sauces-limit' : undefined}
                  aria-label={`${t('product.extraSauce.add')}: ${name}, ${price}`}
                  onClick={() => {
                    addProductLine(option.variantId);
                    markAdded(option.variantId);
                  }}
                >
                  <SwapLabel
                    shown={justAdded?.id === option.variantId ? 1 : 0}
                    labels={[
                      <span key="add">{t('product.extraSauce.add')}</span>,
                      <>
                        <IconCheckCircle key={justAdded?.press} className="h-4 w-4 animate-fokak-pop motion-reduce:animate-none" />
                        <span>{t('cart.added')}</span>
                      </>,
                    ]}
                  />
                  <span aria-live="polite" className="sr-only">
                    {justAdded?.id === option.variantId ? t('cart.added') : ''}
                  </span>
                </Button>
              </li>
            );
          })}
        </ul>
        <p id="extra-sauces-limit" aria-live="polite" className="mt-2 min-h-[1.25rem] text-sm font-bold text-fokak-purple">
          {atLimit ? t('product.extraSauce.limit').replace('{max}', String(MAX_PAID_SAUCE_CUPS)) : ''}
        </p>
      </Card>
    </section>
  );
}
