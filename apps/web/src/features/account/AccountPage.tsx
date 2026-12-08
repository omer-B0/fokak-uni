import { useCallback, useEffect, useState } from 'react';
import { WINDOW_PRESETS } from '../../lib/patternWindows';
import { useFooterSeam } from '../../components/layout/footerSeam';
import { useNavigate } from 'react-router-dom';
import type { OrderSummary } from '@fokak/shared';
import Badge from '../../components/ui/Badge';
import Button, { ButtonLink } from '../../components/ui/Button';
import ErrorState from '../../components/ui/ErrorState';
import LoadingBlock from '../../components/ui/LoadingBlock';
import PageHero, { StickerPanel } from '../../components/ui/PageHero';
import Band from '../../components/ui/Band';
import TeamMascot from '../../components/mascots/TeamMascot';
import { useLanguage } from '../../i18n/provider';
import { accountApiGet } from '../../lib/accountApiClient';
import { formatMoney } from '../../lib/formatMoney';
import { ORDER_STATUS_I18N_KEY, ORDER_STATUS_TONE } from '../../lib/orderStatusLabels';
import { useTeam } from '../../stores/team';
import { useCustomerAuth } from '../../stores/customerAuth';
import { useAccountsAvailable } from '../../lib/useAccountsAvailable';
import NotFoundPage from '../misc/NotFoundPage';
import AccountAddresses from './AccountAddresses';

// The account area: past orders, saved delivery details, team.
//
// HONEST EMPTIES throughout. A new account genuinely has no orders and no saved address, and says
// so — the standard /my-team-score already set (it prints "no history yet" rather than drawing a
// fabricated bar). Nothing here invents a number, a date or a default.
type OrdersState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; orders: OrderSummary[] };

export default function AccountPage() {
  const { t, language } = useLanguage();
  // The page ends on this band, so the footer's drip is drawn in its colour (no cream strip between).
  useFooterSeam('teal');
  const navigate = useNavigate();
  const { state, signOut } = useCustomerAuth();
  const accountsAvailable = useAccountsAvailable();
  const { team } = useTeam();
  const [orders, setOrders] = useState<OrdersState>({ status: 'loading' });

  const loadOrders = useCallback(async () => {
    setOrders({ status: 'loading' });
    try {
      const response = await accountApiGet<{ items: OrderSummary[] }>('/account/orders');
      setOrders({ status: 'ready', orders: response.items });
    } catch {
      setOrders({ status: 'error' });
    }
  }, []);

  useEffect(() => {
    if (state.status === 'signed-in') loadOrders();
  }, [state.status, loadOrders]);

  // Not a route guard — there is no account wall on this site. This page simply has nothing to show
  // a signed-out visitor, so it offers the way in rather than redirecting them somewhere.
  if (state.status === 'loading') {
    return (
      <>
        <PageHero tone="purple" next="teal" title={t('account.title')} />
        <Band tone="teal" pattern={WINDOW_PRESETS.cut[0]} inner="max-w-3xl">
          <StickerPanel>
            <LoadingBlock message={t("common.loading")} />
          </StickerPanel>
        </Band>
      </>
    );
  }

  if (state.status === 'signed-out') {
    // Nothing to offer: while the API cannot deliver a one-time code there is no way in, so this
    // page would be a button to a page that is itself hidden (lib/useAccountsAvailable.ts). A 404,
    // the same answer /account/sign-in gives, rather than new copy the owner has not written.
    // A SIGNED-IN customer never reaches this branch — hiding the way in never signs anyone out.
    if (accountsAvailable === 'unavailable') return <NotFoundPage />;
    if (accountsAvailable === 'loading') {
      return (
        <>
          <PageHero tone="purple" next="teal" title={t('account.title')} />
          <Band tone="teal" pattern={WINDOW_PRESETS.cut[0]} inner="max-w-3xl">
            <StickerPanel>
              <LoadingBlock message={t('common.loading')} />
            </StickerPanel>
          </Band>
        </>
      );
    }
    return (
      <>
        <PageHero tone="purple" next="teal" title={t('account.title')} />
        <Band tone="teal" pattern={WINDOW_PRESETS.cut[0]} inner="max-w-3xl">
          <StickerPanel className="text-center">
            <p className="mx-auto max-w-md text-base font-semibold latin:font-medium text-fokak-purple/80">{t('account.signedOutBody')}</p>
            <div className="mt-6">
              <ButtonLink to="/account/sign-in" sharp>
                {t('account.signIn.title')}
              </ButtonLink>
            </div>
          </StickerPanel>
        </Band>
      </>
    );
  }

  const { account } = state;

  return (
    <>
      <PageHero tone="purple" next="teal" title={t('account.title')} />
      <Band tone="teal" pattern={WINDOW_PRESETS.cut[0]} inner="max-w-3xl">
      <StickerPanel className="space-y-10">
        <section className="flex flex-wrap items-center justify-between gap-4">
          <div>
            {account.displayName && (
              <p className="font-display text-2xl font-extrabold text-fokak-purple">{account.displayName}</p>
            )}
            <p className="text-sm font-semibold latin:font-medium text-fokak-purple/70">
              {t('account.signedInAs')} <bdi dir="ltr">{account.phone}</bdi>
            </p>
          </div>
          <Button
            variant="ghost"
            sharp
            onClick={async () => {
              await signOut();
              navigate('/', { replace: true });
            }}
          >
            {t('account.signOut')}
          </Button>
        </section>

        {/* ── Past orders ─────────────────────────────────────────────────────────────────── */}
        <section>
          <h2 className="mb-3 font-display text-xl font-extrabold text-fokak-purple">{t('account.orders.title')}</h2>
          {orders.status === 'loading' && <LoadingBlock message={t("common.loading")} />}
          {orders.status === 'error' && (
            <ErrorState message={t('account.orders.error')} onRetry={loadOrders} retryLabel={t('common.retry')} />
          )}
          {orders.status === 'ready' && orders.orders.length === 0 && (
            <p className="rounded-xl border-2 border-dashed border-fokak-purple/15 px-4 py-6 text-center text-sm font-semibold latin:font-medium text-fokak-purple/70">
              {t('account.orders.empty')}
            </p>
          )}
          {orders.status === 'ready' && orders.orders.length > 0 && (
            <ul className="space-y-3">
              {orders.orders.map((order) => (
                <li key={order.id} className="rounded-xl border-2 border-fokak-purple bg-fokak-cream shadow-[4px_4px_0_#241F3A] rtl:shadow-[-4px_4px_0_#241F3A] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {/* No link (2026-10-25): an order opens by its lookup token now, not its number. Sign-in is off;
                        when it launches, the signed-in customer's own orders get a view of their own here. */}
                    <span className="font-display text-base font-extrabold text-fokak-purple">
                      <bdi dir="ltr">{order.orderNumber}</bdi>
                    </span>
                    <Badge tone={ORDER_STATUS_TONE[order.status]}>{t(ORDER_STATUS_I18N_KEY[order.status])}</Badge>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm font-semibold latin:font-medium text-fokak-purple/70">
                    <span>{new Date(order.createdAt).toLocaleDateString(language === 'ar' ? 'ar-EG' : 'en-GB')}</span>
                    <span className="tabular-nums">{formatMoney(order.totalMinor, language)}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* ── Saved delivery details ──────────────────────────────────────────────────────── */}
        <AccountAddresses />

        {/* ── Team ────────────────────────────────────────────────────────────────────────── */}
        <section>
          <h2 className="mb-3 font-display text-xl font-extrabold text-fokak-purple">{t('account.team.title')}</h2>
          <div className="flex items-center gap-4 rounded-xl border-2 border-fokak-purple bg-fokak-cream shadow-[4px_4px_0_#241F3A] rtl:shadow-[-4px_4px_0_#241F3A] p-4">
            {team ? (
              <>
                <TeamMascot team={team} pose="celebrating" title={t(`team.${team}`)} className="h-14 w-14" />
                <div>
                  <p className="font-display text-lg font-extrabold text-fokak-purple">{t(`team.${team}`)}</p>
                  {/* (The link to the phone-number score page went with it, 2026-10-25; the signed-in tally replaces it
                      when accounts launch.) */}
                </div>
              </>
            ) : (
              // The team pick is cosmetic and lives in localStorage — there is nothing on the
              // account to show until someone has chosen one, and pretending otherwise would be
              // inventing a side for them.
              <p className="text-sm font-semibold latin:font-medium text-fokak-purple/70">{t('account.team.none')}</p>
            )}
          </div>
        </section>
      </StickerPanel>
      </Band>
    </>
  );
}
