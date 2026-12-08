import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { BoxSizeSummary, QuoteResponse } from '@fokak/shared';
import { ButtonLink } from '../../components/ui/Button';
import Card from '../../components/ui/Card';
import EmptyState from '../../components/ui/EmptyState';
import ErrorState from '../../components/ui/ErrorState';
import { SelectField } from '../../components/ui/Field';
import FreeShippingNudge from '../../components/ui/FreeShippingNudge';
import MinOrderNudge from '../../components/ui/MinOrderNudge';
import TeamMascot from '../../components/mascots/TeamMascot';
import { IconChevronStart, IconPencil, IconTrash } from '../../components/ui/icons';
import Spinner from '../../components/ui/Spinner';
import PageTitle from '../../components/ui/PageTitle';
import { useLanguage } from '../../i18n/provider';
import {
  buildBoxSizeLookup,
  buildVariantLookup,
  formatBoxComposition,
  formatItemName,
  formatLineLabel,
  formatSauceSelection,
  type VariantLookupEntry,
} from '../../lib/cartDisplay';
import { apiPost } from '../../lib/apiClient';
import { formatMoney } from '../../lib/formatMoney';
import { useCatalog } from '../../lib/useCatalog';
import { BOX_FROM_CART_HREF, cartBoxUpsell } from '../../lib/cartBoxUpsell';
import { boxUnitPriceMinor } from '../../lib/boxSizes';
import { flattenGovernorates, useShippingZones } from '../../lib/useShippingZones';
import { useSharedGovernorate } from '../../lib/useSharedGovernorate';
import { useCart } from '../../stores/cart';
import { useTeam } from '../../stores/team';

export default function CartPage() {
  const { language, t } = useLanguage();
  const { team } = useTeam();
  const { lines, removeLine, toCartLineInputs } = useCart();
  const catalog = useCatalog();
  const shippingZones = useShippingZones();
  const [quote, setQuote] = useState<QuoteResponse | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  // Distinct from `quote === null` while loading — a persistent quote
  // fetch failure must show a real error, never a fabricated "EGP 0.00"
  // subtotal (the project's design notes §1: "nothing shown is fabricated").
  const [quoteError, setQuoteError] = useState(false);
  // Optional — the cart doesn't collect a real address, but resolving a
  // shipping zone here (same endpoint checkout uses) is the only honest way
  // to show a real shipping fee / free-shipping progress this early, rather
  // than guessing. Leaving it blank just means neither shows yet. Limited to
  // configured zones (same governorate list checkout uses), so this preview
  // can never suggest a governorate that later turns out unserviceable.
  // Shared with CheckoutPage (useSharedGovernorate) — picking it here
  // carries it forward instead of asking again at checkout.
  const [governorate, setGovernorate] = useSharedGovernorate(
    shippingZones.status === 'ready' ? flattenGovernorates(shippingZones.zones) : null,
  );
  const governorateOptions = shippingZones.status === 'ready' ? flattenGovernorates(shippingZones.zones) : [];

  useEffect(() => {
    if (lines.length === 0) {
      setQuote(null);
      setQuoteLoading(false);
      setQuoteError(false);
      return;
    }
    let cancelled = false;
    setQuoteLoading(true);
    apiPost<QuoteResponse>('/checkout/quote', {
      items: toCartLineInputs(),
      ...(governorate.trim() ? { governorate: governorate.trim() } : {}),
    })
      .then((result) => {
        if (!cancelled) {
          setQuote(result);
          setQuoteError(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setQuote(null);
          setQuoteError(true);
        }
      })
      .finally(() => {
        if (!cancelled) setQuoteLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [lines, governorate, toCartLineInputs]);

  const variantsById = useMemo(
    () =>
      catalog.status === 'ready'
        ? buildVariantLookup(catalog.products)
        : new Map<string, VariantLookupEntry>(),
    [catalog],
  );
  const boxSizesById = useMemo(
    () =>
      catalog.status === 'ready' ? buildBoxSizeLookup(catalog.boxSizes) : new Map<string, BoxSizeSummary>(),
    [catalog],
  );
  // Distinguishes "the catalog fetch failed, so we don't know this item's
  // name/price" from "the server says this exact line is genuinely stale/
  // sold out" (`hasError`, from quote.lineErrors) — both used to render as
  // the same "unavailable" text, which told a customer with a flaky
  // connection their item was gone when it wasn't.
  const catalogFailed = catalog.status === 'error';
  // ONE MORE AND IT'S A BOX (owner, 2026-12-02): the saving is computed from this cart by the shared rule — absent when
  // there is none (lib/cartBoxUpsell.ts → boxUpsell).
  const upsell = useMemo(
    () => (catalog.status === 'ready' ? cartBoxUpsell(lines, catalog.products, catalog.boxSizes) : null),
    [catalog, lines],
  );

  function unavailableLabel(hasError: boolean, resolved: boolean): string {
    if (hasError) return t('cart.unavailable');
    if (!resolved && catalogFailed) return t('cart.detailsUnavailable');
    return t('cart.unavailable');
  }

  return (
    <>
      <PageTitle tone="teal">{t('cart.title')}</PageTitle>
    <div className="mx-auto max-w-2xl px-4 py-8">

      {lines.length === 0 ? (
        <EmptyState
          message={t('cart.empty')}
          action={<ButtonLink to="/">{t('cart.browse')}</ButtonLink>}
          icon={team ? <TeamMascot team={team} pose="shrugging" title={t(`team.${team}`)} className="h-12 w-12" /> : undefined}
        />
      ) : (
        <>
          <Link
            to="/"
            className="link-pop mb-4 inline-flex items-center gap-1 text-sm font-semibold latin:font-bold text-fokak-purple [--link-hover:#471E87]"
          >
            <IconChevronStart className="h-4 w-4 rtl:rotate-180" />
            {t('product.back')}
          </Link>

          {catalogFailed && (
            <div className="mb-4">
              <ErrorState message={t('cart.catalogError')} onRetry={catalog.retry} retryLabel={t('common.retry')} />
            </div>
          )}

          <ul className="space-y-3">
            {lines.map((line, lineIndex) => {
              // lineErrors carry the request-array index, which matches
              // `lines` 1:1 (toCartLineInputs preserves order) — unlike
              // matching by boxSizeId/flavorVariantId, this stays correct
              // even when two lines share the same box size.
              const hasError = quote?.lineErrors.some((e) => e.lineIndex === lineIndex) ?? false;

              if (line.kind === 'PRODUCT') {
                const variant = variantsById.get(line.flavorVariantId);
                const name = variant
                  ? formatItemName(
                      language === 'ar' ? variant.nameAr : variant.nameEn,
                      language === 'ar' ? variant.productNameAr : variant.productNameEn,
                    )
                  : null;
                // Same role the box composition line plays below: without
                // it, two identical-looking Bites lines can't be told apart
                // and "remove" becomes a guess.
                const sauces = formatSauceSelection(line.sauceFlavorVariantIds, variantsById, language);
                return (
                  <li key={line.localId}>
                    <Card sharp>
                      <div className="flex items-center justify-between gap-3">
                        <span className={hasError || !name ? 'font-medium text-red-700' : 'font-medium text-fokak-purple'}>
                          {hasError || !name ? unavailableLabel(hasError, Boolean(name)) : formatLineLabel(name, line.quantity)}
                        </span>
                        <span className="flex items-center gap-3">
                          {variant && !hasError && (
                            <span className="font-bold latin:font-extrabold text-fokak-purple">
                              {formatMoney(variant.priceMinor * line.quantity, language)}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => removeLine(line.localId)}
                            /* The label carries the sauces too, so a screen
                               reader hearing two "Remove 1kg Bites" buttons
                               gets the same distinction a sighted user gets
                               from the line underneath. */
                            aria-label={sauces ? `${t('cart.remove')} — ${name ?? ''} (${sauces})` : t('cart.remove')}
                            className="rounded-full p-1.5 text-red-600 hover:bg-red-50"
                          >
                            <IconTrash className="h-4 w-4" />
                          </button>
                        </span>
                      </div>
                      {sauces && <p className="mt-1 text-sm latin:font-medium text-fokak-purple/70">{sauces}</p>}
                    </Card>
                  </li>
                );
              }

              const boxSize = boxSizesById.get(line.boxSizeId);
              const boxName = boxSize ? (language === 'ar' ? boxSize.nameAr : boxSize.nameEn) : null;
              const composition = formatBoxComposition(line.items, variantsById, language);
              // "Box 4 — box 2 of 3": which of several same-size boxes this
              // line is. The box builder now makes one line per box filled,
              // so "Box 4" three times over is the normal case, and the
              // contents alone are a poor way to tell them apart at a
              // glance. Derived from what is in the cart right now rather
              // than stored, so removing one renumbers the rest honestly
              // instead of leaving a gap.
              const sameSize = lines.filter((other) => other.kind === 'BOX' && other.boxSizeId === line.boxSizeId);
              const boxIndex = sameSize.length > 1
                ? t('cart.boxIndex')
                    .replace('{index}', String(sameSize.findIndex((other) => other.localId === line.localId) + 1))
                    .replace('{total}', String(sameSize.length))
                : null;

              return (
                <li key={line.localId}>
                  <Card sharp>
                    <div className="flex items-center justify-between gap-3">
                      <span className={hasError || !boxName ? 'font-medium text-red-700' : 'font-medium text-fokak-purple'}>
                        {hasError || !boxName ? unavailableLabel(hasError, Boolean(boxName)) : formatLineLabel(boxName, line.quantity)}
                        {!hasError && boxName && boxIndex && (
                          <span className="font-normal text-fokak-purple/70"> — {boxIndex}</span>
                        )}
                      </span>
                      <span className="flex items-center gap-1">
                        {boxSize && !hasError && (
                          <span className="me-1 font-bold latin:font-extrabold text-fokak-purple">
                            {formatMoney(boxUnitPriceMinor(boxSize, line.items, catalog.status === 'ready' ? catalog.products : []) * line.quantity, language)}
                          </span>
                        )}
                        <Link
                          to={`/build-a-box?edit=${line.localId}`}
                          aria-label={boxIndex ? `${t('cart.edit')} — ${boxName ?? ''} (${boxIndex})` : t('cart.edit')}
                          className="rounded-full p-1.5 text-fokak-purple/70 hover:bg-fokak-purple/5"
                        >
                          <IconPencil className="h-4 w-4" />
                        </Link>
                        <button
                          type="button"
                          onClick={() => removeLine(line.localId)}
                          aria-label={boxIndex ? `${t('cart.remove')} — ${boxName ?? ''} (${boxIndex})` : t('cart.remove')}
                          className="rounded-full p-1.5 text-red-600 hover:bg-red-50"
                        >
                          <IconTrash className="h-4 w-4" />
                        </button>
                      </span>
                    </div>
                    {composition && <p className="mt-1.5 text-sm latin:font-medium text-fokak-purple/70">{composition}</p>}
                  </Card>
                </li>
              );
            })}
          </ul>

          {upsell && (
            <div
              data-box-upsell
              className="mt-4 flex flex-col gap-3 rounded-[20px] border-[3px] border-fokak-purple bg-fokak-teal p-4 text-fokak-navy shadow-[4px_4px_0_#241F3A] rtl:shadow-[-4px_4px_0_#241F3A] sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <p className="font-display text-lg font-extrabold">
                  {t('cart.boxUpsell.title').replace('{capacity}', String(upsell.box.capacity))}
                </p>
                <p className="mt-1 text-sm latin:font-medium">
                  {t('cart.boxUpsell.body')
                    .replace('{count}', String(upsell.box.capacity - upsell.addCount))
                    .replace('{amount}', formatMoney(upsell.savingMinor, language))}
                </p>
              </div>
              <ButtonLink to={BOX_FROM_CART_HREF} variant="secondary" size="sm" className="shrink-0">
                {t('cart.boxUpsell.action')}
              </ButtonLink>
            </div>
          )}

          <div className="mt-4">
            {/* Same label as CheckoutPage's governorate field, deliberately
                — this is the same question, not a separate one, and the
                value carries forward via useSharedGovernorate. */}
            <SelectField
              label={t('checkout.governorate')}
              value={governorate}
              onChange={(event) => setGovernorate(event.target.value)}
            >
              <option value="">{t('checkout.governoratePlaceholder')}</option>
              {governorateOptions.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </SelectField>
            <p className="mt-1 text-xs latin:font-medium text-fokak-purple/50">{t('cart.governorateHint')}</p>
            {shippingZones.status === 'loading' && (
              <p className="mt-1 flex items-center gap-1.5 text-xs latin:font-medium text-fokak-purple/50">
                <Spinner className="h-3 w-3" />
                {t('checkout.shippingZonesLoading')}
              </p>
            )}
            {shippingZones.status === 'error' && (
              <p className="mt-1 flex items-center gap-2 text-xs font-medium text-red-700">
                {t('checkout.shippingZonesError')}
                <button type="button" onClick={shippingZones.retry} className="link-pop font-bold underline">
                  {t('common.retry')}
                </button>
              </p>
            )}
          </div>

          {quote && (
            <div className="mt-3 space-y-2">
              <FreeShippingNudge quote={quote} />
              <MinOrderNudge quote={quote} />
            </div>
          )}

          <div
            className="mt-4 flex items-center justify-between rounded-md bg-fokak-purple px-5 py-4 font-display text-xl font-extrabold text-white"
            aria-live="polite"
          >
            <span>{t('cart.subtotal')}</span>
            {quoteLoading ? (
              <Spinner className="h-5 w-5" />
            ) : quoteError ? (
              <span className="text-sm font-semibold latin:font-bold text-fokak-yellow">{t('cart.quoteError')}</span>
            ) : (
              <span className="text-fokak-yellow">{formatMoney(quote?.subtotalMinor ?? 0, language)}</span>
            )}
          </div>

          <ButtonLink to="/checkout" className="mt-4 w-full">
            {t('cart.checkout')}
          </ButtonLink>
        </>
      )}
    </div>
    </>
  );
}
