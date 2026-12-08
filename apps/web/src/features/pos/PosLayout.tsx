import { Link, Outlet, useNavigate } from 'react-router-dom';
import { useLanguage } from '../../i18n/provider';
import { useStaffAuth } from '../../stores/staffAuth';
import { usePosSession } from '../../stores/posSession';

// The booth device's own chrome — deliberately separate from both the
// customer-facing Layout (different audience, no cart/nav) and AdminLayout
// (English-only by design; a booth device is bilingual per the explicit
// instruction, so this DOES use useLanguage()/t()).
export default function PosLayout() {
  const { t, language, setLanguage } = useLanguage();
  const { state, logout } = useStaffAuth();
  const { pendingSyncCount, refusedCount } = usePosSession();
  const navigate = useNavigate();
  const staff = state.status === 'authenticated' ? state.staff : null;

  async function handleLogout() {
    await logout();
    navigate('/pos/login');
  }

  return (
    <div className="flex min-h-screen flex-col bg-fokak-cream text-fokak-navy" dir={language === 'ar' ? 'rtl' : 'ltr'}>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-fokak-navy/10 bg-white px-6 py-3">
        <span className="font-display text-lg font-extrabold">{t('pos.appName')}</span>
        <div className="flex items-center gap-4 text-sm">
          {pendingSyncCount > 0 && (
            <span
              role="status"
              className="rounded-full bg-fokak-yellow px-3 py-1 font-bold text-fokak-navy"
            >
              {t('pos.pendingSync').replace('{count}', String(pendingSyncCount))}
            </span>
          )}
          <button
            type="button"
            onClick={() => setLanguage(language === 'ar' ? 'en' : 'ar')}
              // The label is the OTHER language's own name, so it is marked as that language (a screen reader says it
              // properly) and never machine-translated: a browser translating the page must not turn العربية into
              // "Arbia" (owner, 2026-11-28).
              lang={language === 'ar' ? 'en' : 'ar'}
              translate="no"
            className="font-semibold underline-offset-2 hover:underline"
          >
            {t('language.toggle')}
          </button>
          {staff && <span className="font-semibold">{staff.name}</span>}
          {staff && (
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-full border-2 border-fokak-navy/15 px-3 py-1.5 font-semibold hover:bg-fokak-navy/5"
            >
              {t('pos.logout')}
            </button>
          )}
        </div>
      </header>
      {/* A sale the server refused is NOT recorded anywhere but this device (lib/posQueue.ts). This stays on
          every POS screen until each one is retried or marked handled — the opposite of the silent drop it replaces. */}
      {refusedCount > 0 && (
        <Link
          to="/pos/refused"
          role="alert"
          data-refused-banner
          className="block bg-red-700 px-6 py-3 text-center font-bold text-white underline-offset-2 hover:underline"
        >
          {t('pos.refused.banner').replace('{count}', String(refusedCount))}
        </Link>
      )}
      <main className="flex-1">
        <Outlet />
      </main>
    </div>
  );
}
