import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { CashSession } from '@fokak/shared';
import Button from '../../components/ui/Button';
import Card from '../../components/ui/Card';
import ErrorState from '../../components/ui/ErrorState';
import { TextField } from '../../components/ui/Field';
import { useLanguage } from '../../i18n/provider';
import { formatMoney } from '../../lib/formatMoney';
import { listRefusedSales, queuedSalesForSession } from '../../lib/posQueue';
import { usePosSession } from '../../stores/posSession';

export default function PosCloseSessionPage() {
  const { t, language } = useLanguage();
  const navigate = useNavigate();
  // pendingSyncCount/refusedCount are read so this re-renders when a sync moves a sale; the per-till figures
  // below come from the device's queue itself.
  const { cashSession, cashSessionError, refreshCashSession, closeSession, pendingSyncCount, refusedCount, triggerSync } =
    usePosSession();

  const [countedInput, setCountedInput] = useState('');
  const [note, setNote] = useState('');
  const [closing, setClosing] = useState(false);
  const [closedSession, setClosedSession] = useState<CashSession | null>(null);
  // A till close is a money-reconciliation action — a failure here must
  // never be silent. Previously this component had no catch and no error
  // state at all: on any failure the button re-enabled (not stuck) but
  // nothing told the staff member the close hadn't actually saved.
  const [closeError, setCloseError] = useState<string | null>(null);

  async function handleClose() {
    const closingCountedMinor = Math.round(Number(countedInput) * 100);
    if (!Number.isFinite(closingCountedMinor) || closingCountedMinor < 0) return;
    setClosing(true);
    setCloseError(null);
    try {
      const result = await closeSession(closingCountedMinor, note.trim() || undefined);
      setClosedSession(result);
    } catch {
      setCloseError(t('pos.close.error'));
    } finally {
      setClosing(false);
    }
  }

  // Checked FIRST, before the cashSession-from-context guards below — a
  // real, pre-existing bug this surfaced: closeSession() (posSession.tsx)
  // sets the shared `cashSession` to null the moment a close SUCCEEDS, so
  // if the `!cashSession` guard ran first, a successful close would
  // immediately fall through to "No open till" instead of ever showing
  // this confirmation/variance screen. `closedSession` is this
  // component's own local record of what just happened and must win.
  if (closedSession) {
    const variance = closedSession.varianceMinor ?? 0;
    const varianceLabel =
      variance === 0 ? t('pos.close.exact') : variance > 0 ? t('pos.close.over') : t('pos.close.short');
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-4 px-4 py-10 text-center">
        <h1 className="font-display text-2xl font-extrabold">{t('pos.close.doneTitle')}</h1>
        <div className="w-full space-y-2 rounded-2xl border-2 border-fokak-navy/10 bg-white p-4 text-start">
          <p className="flex justify-between text-sm">
            <span>{t('pos.close.expected')}</span>
            <span className="font-semibold">{formatMoney(closedSession.expectedCashMinor ?? 0, language)}</span>
          </p>
          <p className="flex justify-between text-sm">
            <span>{t('pos.close.counted')}</span>
            <span className="font-semibold">{formatMoney(closedSession.closingCountedMinor ?? 0, language)}</span>
          </p>
          <p className="flex justify-between border-t-2 border-fokak-navy/10 pt-2 text-base font-extrabold">
            <span>{varianceLabel}</span>
            <span className={variance === 0 ? '' : variance > 0 ? 'text-green-700' : 'text-red-700'}>
              {formatMoney(Math.abs(variance), language)}
            </span>
          </p>
        </div>
        <Button type="button" className="w-full" onClick={() => navigate('/pos/session')}>
          {t('pos.close.doneButton')}
        </Button>
      </div>
    );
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
    return <p className="p-8 text-center font-medium text-fokak-navy/60">{t('pos.sale.noSession')}</p>;
  }

  // A till closed while its own sales are still queued on this device would REFUSE them when they sync
  // (CASH_SESSION_CLOSED) and its expected cash would miss them. So it can't be closed until they are through.
  const pendingHere = pendingSyncCount > 0 ? queuedSalesForSession(cashSession.id) : 0;
  const refusedHere =
    refusedCount > 0
      ? listRefusedSales().filter((entry) => entry.handled === null && entry.sale.cashSessionId === cashSession.id).length
      : 0;

  return (
    <div className="mx-auto max-w-md px-4 py-10">
      <h1 className="mb-6 text-center font-display text-2xl font-extrabold">{t('pos.close.title')}</h1>
      {pendingHere > 0 && (
        <div role="alert" data-close-blocked className="mb-4 rounded-xl bg-fokak-yellow px-4 py-3 text-sm font-semibold text-fokak-navy">
          <p>{t('pos.close.pendingBlock').replace('{count}', String(pendingHere))}</p>
          <Button type="button" size="sm" className="mt-2" onClick={() => triggerSync()}>
            {t('pos.close.syncNow')}
          </Button>
        </div>
      )}
      {refusedHere > 0 && (
        <p role="note" className="mb-4 rounded-xl bg-red-100 px-4 py-3 text-sm font-semibold text-red-800">
          {t('pos.close.refusedWarning').replace('{count}', String(refusedHere))}{' '}
          <Link to="/pos/refused" className="underline">
            {t('pos.close.refusedReview')}
          </Link>
        </p>
      )}
      <Card>
        <p className="mb-4 text-sm text-fokak-navy/60">{t('pos.close.instructions')}</p>
        <TextField
          label={t('pos.close.countedLabel')}
          type="number"
          inputMode="decimal"
          min="0"
          step="0.01"
          value={countedInput}
          onChange={(event) => setCountedInput(event.target.value)}
        />
        <div className="mt-3">
          <TextField
            label={t('pos.close.noteLabel')}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </div>
        {closeError && (
          <p role="alert" className="mt-3 rounded-xl bg-red-100 px-4 py-2 text-sm font-semibold text-red-800">
            {closeError}
          </p>
        )}
        <div className="mt-4 flex gap-3">
          <Button type="button" variant="ghost" onClick={() => navigate('/pos/sale')}>
            {t('pos.close.cancel')}
          </Button>
          <Button type="button" className="flex-1" disabled={closing || countedInput === '' || pendingHere > 0} onClick={handleClose}>
            {closing ? t('pos.close.closing') : t('pos.close.submit')}
          </Button>
        </div>
      </Card>
    </div>
  );
}
