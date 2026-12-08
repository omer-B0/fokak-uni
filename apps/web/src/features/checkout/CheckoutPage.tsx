import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  normalizeEgyptianPhone,
  type BoxSizeSummary,
  type CartLineError,
  type OrderSummary,
  type PaymentProvider,
  type QuoteResponse,
  inPinArea,
  pinAreaFor,
  type Pin,
} from '@fokak/shared';
import PinMiniMap from '../../components/map/PinMiniMap';
import Button from '../../components/ui/Button';
import Card from '../../components/ui/Card';
import ErrorState from '../../components/ui/ErrorState';
import { SelectField, TextAreaField, TextField } from '../../components/ui/Field';
import FreeShippingNudge from '../../components/ui/FreeShippingNudge';
import { IconAlert } from '../../components/ui/icons';
import MinOrderNudge from '../../components/ui/MinOrderNudge';
import Skeleton from '../../components/ui/Skeleton';
import Spinner from '../../components/ui/Spinner';
import WobblyUnderline from '../../components/ui/WobblyUnderline';
import { useLanguage } from '../../i18n/provider';
import { ApiError, apiPost } from '../../lib/apiClient';
import { busyMessageKey } from '../../lib/busyError';
import { cartLineErrorMessage } from '../../lib/cartLineErrorMessages';
import {
  buildBoxSizeLookup,
  buildVariantLookup,
  formatBoxComposition,
  formatItemName,
  formatLineLabel,
  formatSauceSelection,
  type VariantLookupEntry,
} from '../../lib/cartDisplay';
import {
  validateAddressLine,
  validateCity,
  validateEmail,
  validateGovernorate,
  validateName,
  validateNotes,
  validatePhone,
  type FieldError,
} from '../../lib/checkoutValidation';
import { armBloom } from '../../lib/bloom';
import { focusFirstInvalid } from '../../lib/focusFirstInvalid';
import { formatMoney } from '../../lib/formatMoney';
import { italicUnlessArabic } from '../../lib/italic';
import { usePublicSettings } from '../../lib/usePublicSettings';
import { useCatalog } from '../../lib/useCatalog';
import { boxUnitPriceMinor } from '../../lib/boxSizes';
import { useAccount } from '../../stores/customerAuth';
import { flattenGovernorates, useShippingZones } from '../../lib/useShippingZones';
import { useSharedGovernorate } from '../../lib/useSharedGovernorate';
import { useCart } from '../../stores/cart';
import { randomUuid } from '../../lib/randomUuid';

type SubmitState = { status: 'idle' } | { status: 'submitting' } | { status: 'error'; message: string };

type FormErrors = {
  name: FieldError;
  phone: FieldError;
  email: FieldError;
  addressLine: FieldError;
  governorate: FieldError;
  city: FieldError;
  notes: FieldError;
};

const NO_ERRORS: FormErrors = {
  name: null,
  phone: null,
  email: null,
  addressLine: null,
  governorate: null,
  city: null,
  notes: null,
};

function PaymentOption({
  checked,
  onChange,
  label,
  name,
  value,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
  name: string;
  value: string;
}) {
  return (
    <label
      className={`flex cursor-pointer items-center gap-3 rounded-md border-2 px-4 py-3 transition-colors ${
        checked ? 'border-fokak-purple bg-fokak-yellow shadow-[4px_4px_0_#241F3A]' : 'border-fokak-purple bg-fokak-cream shadow-[4px_4px_0_#241F3A]'
      }`}
    >
      <input
        type="radio"
        name={name}
        value={value}
        checked={checked}
        onChange={onChange}
        className="h-4 w-4 accent-fokak-purple"
      />
      <span className="font-semibold latin:font-bold text-fokak-purple">{label}</span>
    </label>
  );
}

export default function CheckoutPage() {
  const { language, t } = useLanguage();
  const navigate = useNavigate();
  const { lines, toCartLineInputs, clearCart } = useCart();
  const catalog = useCatalog();
  const shippingZones = useShippingZones();
  const publicSettings = usePublicSettings();
  const formRef = useRef<HTMLFormElement>(null);
  const idempotencyKeyRef = useRef(randomUuid());

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [addressLine, setAddressLine] = useState('');
  // Shared with CartPage's shipping-estimate field (useSharedGovernorate) —
  // picking it there pre-fills it here instead of asking again.
  const [governorate, setGovernorate] = useSharedGovernorate(
    shippingZones.status === 'ready' ? flattenGovernorates(shippingZones.zones) : null,
  );
  // Captured once, at mount, before any edit — stays true even if the
  // customer changes the field afterward, so the "carried over" hint only
  // ever reflects whether this page actually started with a value.
  const wasGovernoratePrefilledRef = useRef(governorate !== '');
  const [city, setCity] = useState('');
  // THE DELIVERY PIN: optional, offered wherever the chosen governorate has a pin box (pinAreaFor over the delivery
  // zones — the rule the server checks; Giza keeps its fallback box). Never required — an order with no pin is complete —
  // and dropped the moment the governorate changes so that the pin no longer falls inside its box.
  const [pin, setPin] = useState<Pin | null>(null);
  const zonesForPin = shippingZones.status === 'ready' ? shippingZones.zones : [];
  const pinArea = pinAreaFor(governorate, zonesForPin);
  useEffect(() => {
    if (pin && (!pinArea || !inPinArea(pin, pinArea))) setPin(null);
  }, [pin, pinArea]);
  const [paymentProvider, setPaymentProvider] = useState<PaymentProvider>('COD');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<FormErrors>(NO_ERRORS);

  // ── Prefill for a signed-in customer ──────────────────────────────────────────────────────
  //
  // GUEST CHECKOUT IS UNCHANGED. This adds no required field, no branch a guest can fall into and
  // no account wall (decision #7, revised). A guest sees exactly the page they saw before, and a
  // signed-in customer sees the same page with some boxes already filled — every one of them still
  // editable, because what they type here is what the order records (decision #8).
  //
  // It runs ONCE, and only into fields that are still empty. Re-running would overwrite an edit
  // mid-typing, and filling a field somebody has already changed is the same bug in slower motion.
  const account = useAccount();
  const [prefilled, setPrefilled] = useState(false);
  const prefillDoneRef = useRef(false);
  useEffect(() => {
    if (prefillDoneRef.current || !account) return;
    prefillDoneRef.current = true;
    let touched = false;
    const fill = (current: string, next: string | null | undefined, set: (value: string) => void) => {
      if (current.trim() || !next) return;
      set(next);
      touched = true;
    };
    fill(name, account.displayName, setName);
    fill(phone, account.phone, setPhone);
    const saved = account.defaultAddress;
    if (saved) {
      fill(addressLine, saved.addressLine, setAddressLine);
      fill(governorate, saved.governorate, setGovernorate);
      fill(city, saved.city, setCity);
      // The saved pin comes too, under the same rule: only into an empty pin, and only inside its governorate's box.
      const savedArea = pinAreaFor(saved.governorate, zonesForPin);
      if (saved.pin && !pin && savedArea && inPinArea(saved.pin, savedArea)) {
        setPin(saved.pin);
        touched = true;
      }
    }
    if (touched) setPrefilled(true);
    // Keyed on the account alone, on purpose: the field values are read through the guard above
    // and through prefillDoneRef, so listing them would re-run this on every keystroke for no gain.
  }, [account]);

  const [quote, setQuote] = useState<QuoteResponse | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(true);
  // Distinct from `quote === null` while loading — a persistent quote
  // fetch failure must keep the order-summary card on screen with a real
  // error and a retry, not just vanish (the project's design notes §1: "nothing shown is
  // fabricated" cuts both ways — showing nothing isn't honest either).
  const [quoteError, setQuoteError] = useState(false);
  const [quoteRetryToken, setQuoteRetryToken] = useState(0);
  const [submitState, setSubmitState] = useState<SubmitState>({ status: 'idle' });
  const [staleLines, setStaleLines] = useState<CartLineError[] | null>(null);

  useEffect(() => {
    if (lines.length === 0) return;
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
  }, [lines, governorate, toCartLineInputs, quoteRetryToken]);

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
  const governorateOptions = shippingZones.status === 'ready' ? flattenGovernorates(shippingZones.zones) : [];
  // Same distinction CartPage makes: a catalog-fetch failure ("we don't
  // know this line's name/price") is not the same thing as the server
  // saying this exact line is stale (`hasError`, from quote.lineErrors) —
  // both used to render identically as "unavailable".
  const catalogFailed = catalog.status === 'error';

  function unavailableLabel(hasError: boolean, resolved: boolean): string {
    if (hasError) return t('cart.unavailable');
    if (!resolved && catalogFailed) return t('cart.detailsUnavailable');
    return t('cart.unavailable');
  }

  // Server is the actual authority either way (createOrder re-checks both),
  // so while settings are still loading/unreachable we fail open here —
  // the client-side gate is a UX nicety, not the real enforcement.
  const storeClosed = publicSettings.status === 'ready' && !publicSettings.settings.storeOpen;
  // InstaPay is OFFERED only once the settings say a real handle exists (2026-09-28): never while loading, never
  // while it is a placeholder — nobody reaches a payment screen with no handle on it. Live, so a real handle set in
  // the admin brings it back on the next visit.
  const instapayAvailable = publicSettings.status === 'ready' && publicSettings.settings.instapayAvailable === true;
  useEffect(() => {
    if (!instapayAvailable && paymentProvider === 'INSTAPAY_MANUAL') setPaymentProvider('COD');
  }, [instapayAvailable, paymentProvider]);
  const belowMinimum =
    quote != null && quote.minOrderMinor != null && quote.subtotalMinor < quote.minOrderMinor;

  if (lines.length === 0) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-8">
        <p className="text-fokak-purple/70">{t('checkout.emptyCart')}</p>
        <Link to="/" className="link-pop inline-block font-semibold latin:font-bold text-fokak-purple [--link-hover:#471E87]">
          {t('cart.browse')}
        </Link>
      </div>
    );
  }

  function validateForm(): FormErrors {
    return {
      name: validateName(name),
      phone: validatePhone(phone),
      email: validateEmail(email),
      addressLine: validateAddressLine(addressLine),
      governorate: validateGovernorate(governorate, governorateOptions),
      city: validateCity(city),
      notes: validateNotes(notes),
    };
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setStaleLines(null);

    const fieldErrors = validateForm();
    if (Object.values(fieldErrors).some((error) => error !== null)) {
      setErrors(fieldErrors);
      // After the re-render, not before: the `aria-invalid` attributes this
      // scans for don't exist until React has painted the errors.
      requestAnimationFrame(() => focusFirstInvalid(formRef.current));
      return;
    }
    setErrors(NO_ERRORS);
    setSubmitState({ status: 'submitting' });
    // Where the bloom on the confirmation page starts: the centre of the button that was pressed.
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const rect = submitter?.getBoundingClientRect();
    const bloomOrigin = rect
      ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
      : { x: window.innerWidth / 2, y: window.innerHeight * 0.85 };

    try {
      const order = await apiPost<OrderSummary>('/orders', {
        idempotencyKey: idempotencyKeyRef.current,
        customer: {
          name: name.trim(),
          phone: normalizeEgyptianPhone(phone.trim()),
          email: email.trim() || undefined,
        },
        shippingAddress: {
          addressLine: addressLine.trim(),
          governorate: governorate.trim(),
          city: city.trim() || undefined,
          // Only when the customer dropped one inside the chosen governorate's box; otherwise the address goes as before.
          ...(pin && pinArea && inPinArea(pin, pinArea) ? { pin } : {}),
        },
        paymentProvider,
        locale: language,
        items: toCartLineInputs(),
        notes: notes.trim() || undefined,
      });

      clearCart();
      armBloom(bloomOrigin); // consumed on arrival, so it plays once per order
      navigate('/orders/confirmation', { state: order });
    } catch (error) {
      // Busy: say whether the order was saved. (POST /orders is one transaction and idempotent, so in
      // practice it is "nothing was saved" — and resubmitting the same cart can never create two orders.)
      const busy = busyMessageKey(error);
      if (busy) {
        setSubmitState({ status: 'error', message: t(busy) });
        return;
      }
      if (error instanceof ApiError && error.status === 409) {
        const body = error.body as { error?: { code?: string; details?: unknown } } | undefined;
        const code = body?.error?.code;

        if (code === 'STORE_CLOSED') {
          const details = body?.error?.details as { messageEn?: string; messageAr?: string } | undefined;
          const message = language === 'ar' ? details?.messageAr : details?.messageEn;
          setSubmitState({ status: 'error', message: message || t('checkout.errors.storeClosedFallback') });
          return;
        }
        if (code === 'BELOW_MINIMUM_ORDER') {
          setSubmitState({ status: 'error', message: t('checkout.errors.belowMinimum') });
          return;
        }
        if (code === 'INSTAPAY_UNAVAILABLE') {
          // The handle was cleared between loading the page and placing the order.
          setPaymentProvider('COD');
          setSubmitState({ status: 'error', message: t('checkout.errors.instapayUnavailable') });
          return;
        }
        if (code === 'UNSERVICEABLE_GOVERNORATE') {
          setSubmitState({ status: 'error', message: t('checkout.errors.governorateUnserviceable') });
          return;
        }

        setStaleLines((body?.error?.details as CartLineError[]) ?? []);
        setSubmitState({ status: 'error', message: t('checkout.staleCart') });
        return;
      }
      setSubmitState({ status: 'error', message: t('checkout.error') });
    } finally {
      // Every branch above — store closed, below minimum, unserviceable
      // governorate, stale cart lines, generic failure — renders a banner
      // that is just as invisible as a field error when the page hasn't
      // moved. One call here covers all of them; it's a no-op on success,
      // where nothing matches the invalid/alert selectors.
      requestAnimationFrame(() => focusFirstInvalid(formRef.current));
    }
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-8">
      <h1 className="mb-4 font-brand text-4xl font-extrabold leading-[0.95] tracking-tight text-fokak-purple sm:text-5xl">
        <WobblyUnderline color="text-fokak-orange">{t('checkout.title')}</WobblyUnderline>
      </h1>

      {publicSettings.status === 'ready' &&
        (publicSettings.settings.storeHoursEn || publicSettings.settings.storeHoursAr) && (
          <p className="mb-4 text-sm latin:font-medium text-fokak-purple/60">
            {t('checkout.storeHoursLabel')}:{' '}
            {language === 'ar' ? publicSettings.settings.storeHoursAr : publicSettings.settings.storeHoursEn}
          </p>
        )}

      {storeClosed && publicSettings.status === 'ready' && (
        <p role="alert" className="mb-4 flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2.5 text-sm font-medium text-red-800">
          <IconAlert className="mt-0.5 h-4 w-4 flex-shrink-0" />
          {language === 'ar'
            ? publicSettings.settings.storeClosedMessageAr || t('checkout.errors.storeClosedFallback')
            : publicSettings.settings.storeClosedMessageEn || t('checkout.errors.storeClosedFallback')}
        </p>
      )}

      <form ref={formRef} onSubmit={handleSubmit} className="space-y-4" noValidate>
        <TextField
          label={t('checkout.name')}
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            setErrors((prev) => ({ ...prev, name: null }));
          }}
          error={errors.name && t(errors.name)}
        />
        <TextField
          type="tel"
          dir="ltr"
          placeholder="01012345678"
          label={t('checkout.phone')}
          value={phone}
          onChange={(event) => {
            setPhone(event.target.value);
            setErrors((prev) => ({ ...prev, phone: null }));
          }}
          error={errors.phone && t(errors.phone)}
        />
        <TextField
          type="email"
          label={t('checkout.email')}
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
            setErrors((prev) => ({ ...prev, email: null }));
          }}
          error={errors.email && t(errors.email)}
        />
        {/* Says plainly where the values came from and that they can be changed. A form that
            silently fills itself in is a form people stop reading. */}
        {prefilled && (
          <p className="-mt-2 text-xs font-medium text-fokak-purple/60">{t('checkout.savedAddressFilled')}</p>
        )}
        <TextField
          label={t('checkout.addressLine')}
          value={addressLine}
          onChange={(event) => {
            setAddressLine(event.target.value);
            setErrors((prev) => ({ ...prev, addressLine: null }));
          }}
          error={errors.addressLine && t(errors.addressLine)}
        />
        <SelectField
          label={t('checkout.governorate')}
          value={governorate}
          onChange={(event) => {
            setGovernorate(event.target.value);
            setErrors((prev) => ({ ...prev, governorate: null }));
          }}
          error={errors.governorate && t(errors.governorate)}
        >
          <option value="">{t('checkout.governoratePlaceholder')}</option>
          {governorateOptions.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </SelectField>
        {wasGovernoratePrefilledRef.current && governorate !== '' && !errors.governorate && (
          <p className="-mt-2 text-xs latin:font-medium text-fokak-purple/50">{t('checkout.governoratePrefilledHint')}</p>
        )}
        {shippingZones.status === 'loading' && (
          <p className="-mt-2 flex items-center gap-1.5 text-xs latin:font-medium text-fokak-purple/50">
            <Spinner className="h-3 w-3" />
            {t('checkout.shippingZonesLoading')}
          </p>
        )}
        {shippingZones.status === 'error' && (
          <p className="-mt-2 flex items-center gap-2 text-xs font-medium text-red-700">
            {t('checkout.shippingZonesError')}
            <button type="button" onClick={shippingZones.retry} className="link-pop font-bold underline">
              {t('common.retry')}
            </button>
          </p>
        )}
        <TextField
          label={t('checkout.city')}
          value={city}
          onChange={(event) => {
            setCity(event.target.value);
            setErrors((prev) => ({ ...prev, city: null }));
          }}
          error={errors.city && t(errors.city)}
        />

        {pinArea && (
          <div data-checkout-pin>
            <p className="mb-1.5 text-sm font-semibold latin:font-bold text-fokak-navy">
              {t('maps.pinTitle')} <span className="font-normal text-fokak-navy/80">({t('maps.optional')})</span>
            </p>
            <p className="mb-2 text-xs latin:font-medium text-fokak-navy/80">{t('maps.pinHelp')}</p>
            <PinMiniMap pin={pin} area={pinArea} addressText={[addressLine.trim(), city.trim()].filter(Boolean).join(', ')} onSave={(next) => setPin(next)} />
          </div>
        )}

        <fieldset>
          <legend className="mb-1.5 text-sm font-semibold latin:font-bold text-fokak-purple">{t('checkout.paymentProvider')}</legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <PaymentOption
              name="paymentProvider"
              value="COD"
              checked={paymentProvider === 'COD'}
              onChange={() => setPaymentProvider('COD')}
              label={t('checkout.paymentCod')}
            />
            {instapayAvailable && (
              <PaymentOption
                name="paymentProvider"
                value="INSTAPAY_MANUAL"
                checked={paymentProvider === 'INSTAPAY_MANUAL'}
                onChange={() => setPaymentProvider('INSTAPAY_MANUAL')}
                label={t('checkout.paymentInstapay')}
              />
            )}
          </div>
        </fieldset>

        <TextAreaField
          label={t('checkout.notes')}
          value={notes}
          rows={3}
          onChange={(event) => {
            setNotes(event.target.value);
            setErrors((prev) => ({ ...prev, notes: null }));
          }}
          error={errors.notes && t(errors.notes)}
        />

        {catalogFailed && (
          <ErrorState message={t('cart.catalogError')} onRetry={catalog.retry} retryLabel={t('common.retry')} />
        )}

        {!quote && quoteLoading && (
          <Card sharp className="space-y-2">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-5 w-1/2" />
          </Card>
        )}

        {!quote && !quoteLoading && quoteError && (
          <Card sharp>
            <ErrorState
              message={t('checkout.quoteError')}
              onRetry={() => setQuoteRetryToken((n) => n + 1)}
              retryLabel={t('common.retry')}
            />
          </Card>
        )}

        {quote && (
          <Card sharp aria-live="polite">
            <ul className="mb-3 space-y-2 border-b border-fokak-purple/10 pb-3 text-sm latin:font-medium">
              {lines.map((line, lineIndex) => {
                const hasError = quote.lineErrors.some((e) => e.lineIndex === lineIndex);

                if (line.kind === 'PRODUCT') {
                  const variant = variantsById.get(line.flavorVariantId);
                  const name = variant
                    ? formatItemName(
                        language === 'ar' ? variant.nameAr : variant.nameEn,
                        language === 'ar' ? variant.productNameAr : variant.productNameEn,
                      )
                    : null;
                  // Same role the box composition line plays below: without
                  // it, two identical-looking Bites lines can't be told
                  // apart on the page where the order is confirmed.
                  const sauces = formatSauceSelection(line.sauceFlavorVariantIds, variantsById, language);
                  return (
                    <li key={line.localId}>
                      <div className="flex justify-between">
                        <span className={hasError || !name ? 'text-red-700' : ''}>
                          {hasError || !name ? unavailableLabel(hasError, Boolean(name)) : formatLineLabel(name, line.quantity)}
                        </span>
                        {variant && !hasError && (
                          <span className="font-semibold latin:font-extrabold">{formatMoney(variant.priceMinor * line.quantity, language)}</span>
                        )}
                      </div>
                      {sauces && <p className="mt-0.5 text-xs latin:font-medium text-fokak-purple/60">{sauces}</p>}
                    </li>
                  );
                }

                const boxSize = boxSizesById.get(line.boxSizeId);
                const boxName = boxSize ? (language === 'ar' ? boxSize.nameAr : boxSize.nameEn) : null;
                const composition = formatBoxComposition(line.items, variantsById, language);
                // Same "box 2 of 3" marker the cart shows, and derived the
                // same way — the summary a customer confirms an order
                // against must name the lines exactly as the cart did.
                const sameSize = lines.filter((other) => other.kind === 'BOX' && other.boxSizeId === line.boxSizeId);
                const boxIndex = sameSize.length > 1
                  ? t('cart.boxIndex')
                      .replace('{index}', String(sameSize.findIndex((other) => other.localId === line.localId) + 1))
                      .replace('{total}', String(sameSize.length))
                  : null;
                return (
                  <li key={line.localId}>
                    <div className="flex justify-between">
                      <span className={hasError || !boxName ? 'text-red-700' : ''}>
                        {hasError || !boxName ? unavailableLabel(hasError, Boolean(boxName)) : formatLineLabel(boxName, line.quantity)}
                        {!hasError && boxName && boxIndex && (
                          <span className="text-fokak-purple/70"> — {boxIndex}</span>
                        )}
                      </span>
                      {boxSize && !hasError && (
                        <span className="font-semibold latin:font-extrabold">{formatMoney(boxUnitPriceMinor(boxSize, line.items, catalog.status === 'ready' ? catalog.products : []) * line.quantity, language)}</span>
                      )}
                    </div>
                    {composition && <p className="text-fokak-purple/70">{composition}</p>}
                  </li>
                );
              })}
            </ul>
            <div className="flex justify-between text-sm latin:font-medium">
              <span>{t('checkout.subtotal')}</span>
              <span>{formatMoney(quote.subtotalMinor, language)}</span>
            </div>
            {/* NOT CALCULATED is not ZERO (2026-09-28). With no delivery zone yet (no governorate chosen, or one
                not delivered to) the quote's fee is 0 only because nothing was charged — shown as "EGP 0.00" it
                read as free delivery, and the total then jumped when a governorate was picked. A genuine zero (a
                zone's free-shipping threshold) has a zone, and still shows as an amount. */}
            <div className="flex justify-between text-sm latin:font-medium">
              <span>{t('checkout.shipping')}</span>
              {quote.shippingZone ? (
                <span>{formatMoney(quote.shippingFeeMinor, language)}</span>
              ) : (
                <span data-shipping-pending className={`${italicUnlessArabic(language)} text-fokak-purple/75`}>{t('checkout.shippingPending')}</span>
              )}
            </div>

            <div className="mt-3 space-y-2">
              <FreeShippingNudge quote={quote} />
              <MinOrderNudge quote={quote} />
            </div>

            <div className="mt-3 flex items-center justify-between rounded-xl bg-fokak-purple px-4 py-3 font-display text-xl font-extrabold text-white">
              <span>{quote.shippingZone ? t('checkout.total') : t('checkout.totalBeforeShipping')}</span>
              {quoteLoading ? (
                <Spinner className="h-5 w-5" />
              ) : (
                <span className="text-fokak-yellow">{formatMoney(quote.totalMinor, language)}</span>
              )}
            </div>
          </Card>
        )}

        {submitState.status === 'error' && (
          <p role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2.5 text-sm font-medium text-red-800">
            <IconAlert className="mt-0.5 h-4 w-4 flex-shrink-0" />
            {submitState.message}
          </p>
        )}
        {staleLines && staleLines.length > 0 && (
          <ul className="space-y-1 rounded-xl bg-red-50 px-3 py-2.5 text-sm font-medium text-red-800">
            {staleLines.map((lineError, index) => (
              <li key={index}>{cartLineErrorMessage(lineError, t)}</li>
            ))}
          </ul>
        )}

        <Button
          type="submit"
          disabled={submitState.status === 'submitting' || storeClosed || belowMinimum}
          className="w-full"
        >
          {submitState.status === 'submitting' && <Spinner className="h-4 w-4" />}
          {submitState.status === 'submitting' ? t('checkout.submitting') : t('checkout.submit')}
        </Button>
      </form>
    </div>
  );
}
