import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Button from '../../components/ui/Button';
import Card from '../../components/ui/Card';
import { TextField } from '../../components/ui/Field';
import { useLanguage, type TranslationKey } from '../../i18n/provider';
import { formatMoney } from '../../lib/formatMoney';
import {
  listRefusedSales,
  markRefusedSaleHandled,
  retryRefusedSale,
  saleLineLabels,
  type RefusedSale,
} from '../../lib/posQueue';
import { usePosSession } from '../../stores/posSession';

// Sales this device rang up that the server REFUSED on sync (2026-09-29). They used to be dropped without a
// trace; now they wait here, on every POS screen's banner, until a staff member retries each one or marks it
// handled with a note. Nothing on this page deletes a sale.
const REASON_KEY: Partial<Record<string, TranslationKey>> = {
  CASH_SESSION_CLOSED: 'pos.refused.reason.CASH_SESSION_CLOSED',
  CASH_SESSION_NOT_FOUND: 'pos.refused.reason.CASH_SESSION_NOT_FOUND',
  VARIANT_NOT_FOUND: 'pos.refused.reason.VARIANT_NOT_FOUND',
  ORDER_TOO_LARGE: 'pos.refused.reason.ORDER_TOO_LARGE',
};
// What the refusal means for the money, by how it was paid.
const MONEY_KEY: Record<RefusedSale['sale']['paymentMethod'], TranslationKey> = {
  CASH: 'pos.refused.money.CASH',
  INSTAPAY: 'pos.refused.money.INSTAPAY',
};
// The till is the problem, not the sale: offering "record it in the open till" makes sense only for these.
const TILL_REASONS = ['CASH_SESSION_CLOSED', 'CASH_SESSION_NOT_FOUND'];

function saleTotal(entry: RefusedSale): number {
  return entry.sale.items.reduce((sum, item) => sum + item.unitPriceMinor * item.quantity, 0);
}

export default function PosRefusedSalesPage() {
  const { t, language } = useLanguage();
  const navigate = useNavigate();
  const { cashSession, refreshQueueCounts, triggerSync } = usePosSession();
  const [entries, setEntries] = useState<RefusedSale[]>(() => listRefusedSales());
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const [note, setNote] = useState('');

  function reload() {
    setEntries(listRefusedSales());
    refreshQueueCounts();
  }

  function retry(key: string, cashSessionId?: string) {
    retryRefusedSale(key, cashSessionId ? { cashSessionId } : undefined);
    reload();
    // Refused again → it comes straight back to this list, with the new reason.
    triggerSync().then(reload);
  }

  function saveHandled(key: string) {
    if (!note.trim()) return;
    markRefusedSaleHandled(key, note);
    setNoteFor(null);
    setNote('');
    reload();
  }

  const open = entries.filter((entry) => entry.handled === null);
  const handled = entries.filter((entry) => entry.handled !== null);
  const time = (iso: string) =>
    new Date(iso).toLocaleString(language === 'ar' ? 'ar-EG' : 'en-GB', {
      dateStyle: 'medium',
      timeStyle: 'short',
      numberingSystem: 'latn',
    });

  function renderSale(entry: RefusedSale) {
    const key = entry.sale.idempotencyKey;
    const labels = saleLineLabels(key);
    const reasonKey = entry.code ? REASON_KEY[entry.code] : undefined;
    const reason = reasonKey
      ? t(reasonKey)
      : t('pos.refused.reason.other').replace('{code}', entry.code ?? String(entry.status));
    const canMoveToOpenTill =
      entry.handled === null &&
      cashSession !== null &&
      cashSession.id !== entry.sale.cashSessionId &&
      entry.code !== null &&
      TILL_REASONS.includes(entry.code);
    return (
      <Card key={key} className="flex flex-col gap-3" data-refused-sale={key}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="font-semibold">
            {t('pos.refused.rungAt').replace('{time}', time(entry.sale.soldAt))}
            {entry.sale.localReceiptNumber && (
              <span className="ms-2 text-sm font-medium text-fokak-navy/60">
                {t('pos.refused.receipt').replace('{number}', entry.sale.localReceiptNumber)}
              </span>
            )}
          </p>
          <p className="font-display text-2xl font-extrabold">{formatMoney(saleTotal(entry), language)}</p>
        </div>
        <ul className="text-sm">
          {entry.sale.items.map((item) => {
            const label = labels[item.flavorVariantId];
            const name = label
              ? language === 'ar'
                ? label.nameAr
                : label.nameEn
              : t('pos.refused.unknownItem').replace('{id}', item.flavorVariantId.slice(0, 8));
            return (
              <li key={item.flavorVariantId}>
                {item.quantity} × {name} — {formatMoney(item.unitPriceMinor, language)}
              </li>
            );
          })}
        </ul>
        <p className="font-semibold">
          {entry.sale.paymentMethod === 'CASH' ? t('pos.payment.cash') : t('pos.payment.instapay')}
        </p>
        <p role="note" className="rounded-xl bg-red-100 px-3 py-2 text-sm font-semibold text-red-800">
          {reason} {t(MONEY_KEY[entry.sale.paymentMethod])}
        </p>
        {entry.handled ? (
          <p className="text-sm text-fokak-navy/70">
            {t('pos.refused.handledOn').replace('{note}', entry.handled.note)} · {time(entry.handled.at)}
          </p>
        ) : noteFor === key ? (
          <div className="flex flex-col gap-2">
            <TextField label={t('pos.refused.handledNoteLabel')} value={note} onChange={(event) => setNote(event.target.value)} />
            <div className="flex gap-2">
              <Button type="button" variant="ghost" onClick={() => setNoteFor(null)}>
                {t('pos.close.cancel')}
              </Button>
              <Button type="button" className="flex-1" disabled={!note.trim()} onClick={() => saveHandled(key)}>
                {t('pos.refused.handledSave')}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            {canMoveToOpenTill && (
              <div className="flex w-full flex-col gap-1">
                <Button type="button" onClick={() => retry(key, cashSession!.id)}>
                  {t('pos.refused.retryOpenTill')}
                </Button>
                <p className="text-xs text-fokak-navy/70">{t('pos.refused.retryOpenTillHint')}</p>
              </div>
            )}
            <Button type="button" variant="secondary" onClick={() => retry(key)}>
              {t('pos.refused.retry')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setNoteFor(key);
                setNote('');
              }}
            >
              {t('pos.refused.markHandled')}
            </Button>
          </div>
        )}
      </Card>
    );
  }

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4 px-4 py-8">
      <h1 className="font-display text-2xl font-extrabold">{t('pos.refused.title')}</h1>
      <p className="text-sm text-fokak-navy/70">{t('pos.refused.intro')}</p>
      {open.length === 0 && <p className="font-medium text-fokak-navy/70">{t('pos.refused.none')}</p>}
      {open.map(renderSale)}
      {handled.length > 0 && (
        <>
          <h2 className="mt-4 font-display text-lg font-extrabold">{t('pos.refused.handledTitle')}</h2>
          {handled.map(renderSale)}
        </>
      )}
      <Button type="button" variant="ghost" onClick={() => navigate('/pos/sale')}>
        {t('pos.refused.back')}
      </Button>
    </div>
  );
}
