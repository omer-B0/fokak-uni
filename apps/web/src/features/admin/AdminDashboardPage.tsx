import { useEffect, useState } from 'react';
import { adminApiGet } from '../../lib/adminApiClient';
import { formatMoney } from '../../lib/formatMoney';
import { ErrorMessage, LoadingState, PageHeader, StatCard } from '../../components/admin/AdminUI';

type DashboardStats = {
  todayOrderCount: number;
  awaitingVerificationCount: number;
  needingActionCount: number;
  bookedThisWeekMinor: number;
};

export default function AdminDashboardPage() {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    adminApiGet<DashboardStats>('/admin/dashboard')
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
      <PageHeader title="Dashboard" />

      {error && <ErrorMessage>Couldn't load dashboard stats.</ErrorMessage>}
      {!stats && !error && <LoadingState />}

      {stats && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label="Today's orders" value={String(stats.todayOrderCount)} hint="Placed today (Cairo time)" />
          <StatCard
            label="Awaiting payment verification"
            value={String(stats.awaitingVerificationCount)}
            hint="InstaPay proof submitted, needs review"
          />
          <StatCard
            label="Orders needing action"
            value={String(stats.needingActionCount)}
            hint="Confirmed, preparing, or out for delivery"
          />
          <StatCard
            label="Booked this week"
            value={formatMoney(stats.bookedThisWeekMinor, 'en')}
            hint="Last 7 days, orders still live, paid or not"
          />
        </div>
      )}
    </div>
  );
}
