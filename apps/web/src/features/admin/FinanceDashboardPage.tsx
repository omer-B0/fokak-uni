import { useEffect, useState } from 'react';
import { adminApiGet } from '../../lib/adminApiClient';
import { formatMoney } from '../../lib/formatMoney';
import { ErrorMessage, LoadingState, PageHeader, StatCard } from '../../components/admin/AdminUI';

type FinanceDashboard = {
  totalFundingMinor: number;
  totalExpensesMinor: number;
  expensesPaidFromPotMinor: number;
  reimbursedMinor: number;
  bookCashMinor: number;
  collectedMinor: number;
  toCollectMinor: number;
  bookedMinor: number;
  awaitingPaymentCount: number;
  heldOnCancelledMinor: number;
  heldOnCancelledCount: number;
  latestPhysicalCashMinor: number | null;
  latestReconciliationDifferenceMinor: number | null;
};

export default function FinanceDashboardPage() {
  const [stats, setStats] = useState<FinanceDashboard | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    adminApiGet<FinanceDashboard>('/admin/finance/dashboard')
      .then((data) => {
        if (!cancelled) setStats(data);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div>
      <PageHeader title="Finance" />

      {error && <ErrorMessage>Couldn't load finance stats.</ErrorMessage>}
      {!stats && !error && <LoadingState />}

      {stats && (
        <>
          <h2 className="mb-2 mt-2 text-sm font-semibold text-gray-600">Cash & funding</h2>
          <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Total founder funding" value={formatMoney(stats.totalFundingMinor, 'en')} />
            <StatCard label="Total expenses" value={formatMoney(stats.totalExpensesMinor, 'en')} />
            <StatCard
              label="Book cash"
              value={formatMoney(stats.bookCashMinor, 'en')}
              hint={`Funding + money received − expenses paid from the pot (${formatMoney(stats.expensesPaidFromPotMinor, 'en')}) − reimbursed to partners (${formatMoney(stats.reimbursedMinor, 'en')}). An expense a partner paid personally is not counted. Net of refunds.`}
            />
            <StatCard
              label="Last reconciliation"
              value={stats.latestPhysicalCashMinor === null ? '—' : formatMoney(stats.latestPhysicalCashMinor, 'en')}
              hint={
                stats.latestReconciliationDifferenceMinor === null
                  ? 'No count recorded yet'
                  : `Difference: ${formatMoney(stats.latestReconciliationDifferenceMinor, 'en')}`
              }
            />
          </div>

          <h2 className="mb-2 mt-2 text-sm font-semibold text-gray-600">Sales</h2>
          {/* Three figures, side by side, at equal size and weight, each saying what it is. Smallest and most
              real first: a cash-on-delivery business books far more than it has collected, and the biggest
              number nearest the top gets trusted. Collected + To collect = Booked, apart from over-payments. */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard
              label="Collected"
              value={formatMoney(stats.collectedMinor, 'en')}
              hint={
                stats.heldOnCancelledMinor > 0
                  ? `Money received, after refunds. Excludes ${formatMoney(stats.heldOnCancelledMinor, 'en')} held on ${stats.heldOnCancelledCount} cancelled ${stats.heldOnCancelledCount === 1 ? 'order' : 'orders'} awaiting a refund decision.`
                  : 'Money received, after refunds.'
              }
            />
            <StatCard label="To collect" value={formatMoney(stats.toCollectMinor, 'en')} hint="Booked but not yet paid." />
            <StatCard label="Booked" value={formatMoney(stats.bookedMinor, 'en')} hint="Orders placed and still live, paid or not." />
          </div>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard label="Orders awaiting payment" value={String(stats.awaitingPaymentCount)} hint="Live orders not yet paid." />
          </div>
        </>
      )}
    </div>
  );
}
