import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import QRCode from 'qrcode';
import type { CreatePosSaleRequest, PosPaymentMethod, ProductSummary } from '@fokak/shared';
import Button from '../../components/ui/Button';
import Card from '../../components/ui/Card';
import ErrorState from '../../components/ui/ErrorState';
import LoadingBlock from '../../components/ui/LoadingBlock';
import { useLanguage } from '../../i18n/provider';
import { apiGet } from '../../lib/apiClient';
import { formatMoney } from '../../lib/formatMoney';
import { ringSale } from '../../lib/posQueue';
import { staffApiGet } from '../../lib/staffApiClient';
import { useStaffAuth } from '../../stores/staffAuth';
import { usePosSession } from '../../stores/posSession';
import { randomUuid } from '../../lib/randomUuid';

type GridTile = {
  flavorVariantId: string;
  nameEn: string;
  nameAr: string;
  priceMinor: number;
};

type CartLine = {
  flavorVariantId: string;
  nameEn: string;
  nameAr: string;
  unitPriceMinor: number;
  quantity: number;
};

type StockLevel = { stockableId: string; quantityOnHand: number };

type SaleOutcome = {
  status: 'synced' | 'queued';
  idempotencyKey: string;
  orderNumber: string | null;
  totalMinor: number;
  stockWarning: boolean;
};

function buildLocalReceiptNumber(): string {
  return `LR-${Date.now().toString(36).toUpperCase()}`;
}

export default function PosSalePage() {
  const { t, language } = useLanguage();
  const navigate = useNavigate();
  const { state } = useStaffAuth();
  const { locationId, cashSession, cashSessionError, refreshCashSession, triggerSync } = usePosSession();
  const staffName = state.status === 'authenticated' ? state.staff.name : '';

  const [tiles, setTiles] = useState<GridTile[] | null>(null);
  const [catalogError, setCatalogError] = useState(false);
  const [stockByVariant, setStockByVariant] = useState<Record<string, number>>({});
  const [cart, setCart] = useState<CartLine[]>([]);
  const [checkingOut, setCheckingOut] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PosPaymentMethod | null>(null);
  const [ringing, setRinging] = useState(false);
  const [ringError, setRingError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<SaleOutcome | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  const loadCatalog = useCallback(async () => {
    setCatalogError(false);
    setTiles(null);
    try {
      const { items } = await apiGet<{ items: ProductSummary[] }>('/products');
      const flat: GridTile[] = items.flatMap((product) =>
        product.variants.map((variant) => ({
          flavorVariantId: variant.id,
          nameEn: `${product.nameEn} — ${variant.nameEn}`,
          nameAr: `${product.nameAr} — ${variant.nameAr}`,
          priceMinor: variant.priceMinor,
        })),
      );
      setTiles(flat);
    } catch {
      setCatalogError(true);
    }
  }, []);

  const loadStock = useCallback(async () => {
    if (!locationId) return;
    try {
      const { items } = await staffApiGet<{ items: StockLevel[] }>(`/pos/stock?locationId=${locationId}`);
      const next: Record<string, number> = {};
      for (const item of items) next[item.stockableId] = item.quantityOnHand;
      setStockByVariant(next);
    } catch {
      // Offline or a transient error — keep whatever was cached from the
      // last successful fetch rather than blanking the grid's stock badges.
    }
  }, [locationId]);

  useEffect(() => {
    loadCatalog();
    loadStock();
  }, [loadCatalog, loadStock]);

  const totalMinor = useMemo(() => cart.reduce((sum, line) => sum + line.unitPriceMinor * line.quantity, 0), [cart]);

  function addToCart(tile: GridTile) {
    setCart((current) => {
      const existing = current.find((line) => line.flavorVariantId === tile.flavorVariantId);
      if (existing) {
        return current.map((line) =>
          line.flavorVariantId === tile.flavorVariantId ? { ...line, quantity: line.quantity + 1 } : line,
        );
      }
      return [
        ...current,
        {
          flavorVariantId: tile.flavorVariantId,
          nameEn: tile.nameEn,
          nameAr: tile.nameAr,
          unitPriceMinor: tile.priceMinor,
          quantity: 1,
        },
      ];
    });
    // Optimistic local decrement — the real SALE_OUT movement is only
    // written server-side once the sale actually rings up (confirmSale
    // below), but the counter on the grid should reflect it immediately,
    // matching the instruction's "decrements optimistically against the
    // device's cached booth quantities" — reserving the unit the moment
    // it's added to the cart, not just after checkout, avoids two staff
    // both adding "the last one" to two different in-progress sales.
    setStockByVariant((current) => ({
      ...current,
      [tile.flavorVariantId]: (current[tile.flavorVariantId] ?? 0) - 1,
    }));
  }

  function removeFromCart(flavorVariantId: string) {
    setCart((current) => {
      const existing = current.find((line) => line.flavorVariantId === flavorVariantId);
      if (!existing) return current;
      setStockByVariant((stock) => ({ ...stock, [flavorVariantId]: (stock[flavorVariantId] ?? 0) + 1 }));
      if (existing.quantity <= 1) return current.filter((line) => line.flavorVariantId !== flavorVariantId);
      return current.map((line) =>
        line.flavorVariantId === flavorVariantId ? { ...line, quantity: line.quantity - 1 } : line,
      );
    });
  }

  function resetForNewSale() {
    setCart([]);
    setCheckingOut(false);
    setPaymentMethod(null);
    setOutcome(null);
    setQrDataUrl(null);
    setRingError(null);
    loadStock();
  }

  async function confirmSale() {
    if (!cashSession || !paymentMethod || cart.length === 0) return;
    setRinging(true);
    setRingError(null);
    const idempotencyKey = randomUuid();
    const localReceiptNumber = buildLocalReceiptNumber();
    const request: CreatePosSaleRequest = {
      idempotencyKey,
      cashSessionId: cashSession.id,
      locale: language,
      paymentMethod,
      items: cart.map((line) => ({
        flavorVariantId: line.flavorVariantId,
        quantity: line.quantity,
        unitPriceMinor: line.unitPriceMinor,
      })),
      localReceiptNumber,
      soldAt: new Date().toISOString(),
    };

    // What each line was, kept on the device only in case the sale is later refused on sync (posQueue.ts).
    const labels = Object.fromEntries(
      cart.map((line) => [line.flavorVariantId, { nameEn: line.nameEn, nameAr: line.nameAr }]),
    );

    try {
      const response = await ringSale(request, labels);
      if (response) {
        setOutcome({
          status: 'synced',
          idempotencyKey,
          orderNumber: response.order.orderNumber,
          totalMinor: response.order.totalMinor,
          stockWarning: response.stockWarning,
        });
      } else {
        // Queued locally — never blocks the sale. The receipt QR still
        // works once this syncs (it's keyed on idempotencyKey, resolvable
        // before OR after the real order number exists).
        triggerSync();
        setOutcome({
          status: 'queued',
          idempotencyKey,
          orderNumber: null,
          totalMinor,
          stockWarning: false,
        });
      }
      const qrUrl = `${window.location.origin}/orders/receipt/${idempotencyKey}`;
      setQrDataUrl(await QRCode.toDataURL(qrUrl, { margin: 1, width: 240 }));
    } catch {
      setRingError(t('pos.sale.ringError'));
    } finally {
      setRinging(false);
    }
  }

  if (cashSessionError) {
    return (
      <div className="mx-auto max-w-md px-4 py-10">
        <ErrorState
          message={t('pos.session.checkError')}
          onRetry={refreshCashSession}
          retryLabel={t('common.retry')}
        />
      </div>
    );
  }

  if (!cashSession) {
    return (
      <div className="p-8 text-center font-medium text-fokak-navy/60">{t('pos.sale.noSession')}</div>
    );
  }

  if (outcome) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-4 px-4 py-10 text-center">
        <h1 className="font-display text-2xl font-extrabold">{t('pos.receipt.title')}</h1>
        {outcome.status === 'queued' && (
          <p className="rounded-xl bg-fokak-yellow px-4 py-2 font-semibold text-fokak-navy">
            {t('pos.receipt.queuedNotice')}
          </p>
        )}
        {outcome.stockWarning && (
          <p className="rounded-xl bg-red-100 px-4 py-2 font-semibold text-red-800">{t('pos.receipt.stockWarning')}</p>
        )}
        {outcome.orderNumber && <p className="font-bold text-fokak-navy/70">{outcome.orderNumber}</p>}
        <p className="font-display text-3xl font-extrabold">{formatMoney(outcome.totalMinor, language)}</p>
        {qrDataUrl && (
          <>
            <img src={qrDataUrl} alt={t('pos.receipt.qrAlt')} className="h-56 w-56" />
            <p className="max-w-xs text-sm text-fokak-navy/60">{t('pos.receipt.qrHint')}</p>
          </>
        )}
        <Button type="button" className="mt-4 w-full" onClick={resetForNewSale}>
          {t('pos.receipt.newSale')}
        </Button>
      </div>
    );
  }

  if (checkingOut) {
    return (
      <div className="mx-auto flex max-w-md flex-col gap-4 px-4 py-10">
        <h1 className="text-center font-display text-2xl font-extrabold">{t('pos.payment.title')}</h1>
        <p className="text-center font-display text-3xl font-extrabold">{formatMoney(totalMinor, language)}</p>
        {ringError && (
          <p role="alert" className="text-center text-sm font-semibold text-red-700">
            {ringError}
          </p>
        )}
        {!paymentMethod && (
          <>
            <div className="grid grid-cols-2 gap-4">
              <Button type="button" size="md" onClick={() => setPaymentMethod('CASH')}>
                {t('pos.payment.cash')}
              </Button>
              <Button type="button" size="md" onClick={() => setPaymentMethod('INSTAPAY')}>
                {t('pos.payment.instapay')}
              </Button>
            </div>
            <Button type="button" variant="ghost" onClick={() => setCheckingOut(false)}>
              {t('pos.payment.back')}
            </Button>
          </>
        )}
        {paymentMethod && (
          <>
            <p className="text-center font-semibold text-fokak-navy/70">
              {paymentMethod === 'CASH' ? t('pos.payment.cash') : t('pos.payment.instapay')}
            </p>
            <div className="flex gap-3">
              <Button type="button" variant="ghost" disabled={ringing} onClick={() => setPaymentMethod(null)}>
                {t('pos.payment.back')}
              </Button>
              <Button type="button" className="flex-1" disabled={ringing} onClick={confirmSale}>
                {ringing ? t('pos.payment.recording') : t('pos.payment.confirm')}
              </Button>
            </div>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 p-6 lg:flex-row">
      <div className="flex-1">
        <div className="mb-4 flex items-center justify-between">
          <h1 className="font-display text-xl font-extrabold">{t('pos.sale.gridTitle')}</h1>
          <span className="text-sm font-medium text-fokak-navy/60">{staffName}</span>
        </div>
        {tiles === null && !catalogError && <LoadingBlock message={t('pos.sale.loadingCatalog')} />}
        {catalogError && <ErrorState message={t('pos.sale.catalogError')} onRetry={loadCatalog} retryLabel={t('common.retry')} />}
        {tiles && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
            {tiles.map((tile) => {
              const stock = stockByVariant[tile.flavorVariantId];
              const low = stock !== undefined && stock <= 0;
              return (
                <Card key={tile.flavorVariantId} padding={false} className="overflow-hidden">
                  <button
                    type="button"
                    onClick={() => addToCart(tile)}
                    className="flex w-full flex-col items-start gap-1 px-4 py-4 text-start transition-colors hover:bg-fokak-purple/5"
                  >
                    <span className="font-display text-sm font-extrabold leading-snug">
                      {language === 'ar' ? tile.nameAr : tile.nameEn}
                    </span>
                    <span className="font-bold text-fokak-purple">{formatMoney(tile.priceMinor, language)}</span>
                    {stock !== undefined && (
                      <span className={`text-xs font-semibold ${low ? 'text-red-600' : 'text-fokak-navy/50'}`}>
                        {t('pos.sale.stockLabel').replace('{count}', String(stock))}
                      </span>
                    )}
                  </button>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      <aside className="w-full shrink-0 lg:w-80">
        <Card>
          <h2 className="mb-3 font-display text-lg font-extrabold">{t('pos.cart.title')}</h2>
          {cart.length === 0 && <p className="text-sm font-medium text-fokak-navy/50">{t('pos.cart.empty')}</p>}
          <ul className="flex flex-col gap-2">
            {cart.map((line) => (
              <li key={line.flavorVariantId} className="flex items-center justify-between gap-2 text-sm">
                <div className="flex-1">
                  <p className="font-semibold">{language === 'ar' ? line.nameAr : line.nameEn}</p>
                  <p className="text-fokak-navy/50">
                    {line.quantity} × {formatMoney(line.unitPriceMinor, language)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => removeFromCart(line.flavorVariantId)}
                  aria-label={`${t('common.decrease')} ${language === 'ar' ? line.nameAr : line.nameEn}`}
                  className="h-8 w-8 shrink-0 rounded-full border-2 border-fokak-navy/15 font-bold hover:bg-fokak-navy/5"
                >
                  −
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex items-center justify-between border-t-2 border-fokak-navy/10 pt-3">
            <span className="font-display text-lg font-extrabold">{t('pos.cart.total')}</span>
            <span className="font-display text-2xl font-extrabold">{formatMoney(totalMinor, language)}</span>
          </div>
          <Button
            type="button"
            className="mt-4 w-full"
            disabled={cart.length === 0}
            onClick={() => setCheckingOut(true)}
          >
            {t('pos.cart.checkout')}
          </Button>
          {cart.length > 0 && (
            <Button
              type="button"
              variant="ghost"
              className="mt-2 w-full"
              onClick={() => {
                setCart([]);
                loadStock();
              }}
            >
              {t('pos.cart.clear')}
            </Button>
          )}
          <Button
            type="button"
            variant="secondary"
            className="mt-4 w-full"
            onClick={() => navigate('/pos/close-session')}
          >
            {t('pos.sale.closeSession')}
          </Button>
        </Card>
      </aside>
    </div>
  );
}
