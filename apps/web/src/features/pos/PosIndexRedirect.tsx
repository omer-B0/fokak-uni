import { Navigate } from 'react-router-dom';
import { useLanguage } from '../../i18n/provider';
import { useStaffAuth } from '../../stores/staffAuth';

// Bare /pos has no content of its own — it exists only to route staff to
// the right next screen depending on whether they're logged in. Without
// this route, /pos matched the parent layout route (StaffAuthProvider +
// PosSessionProvider) but no child route, so <Outlet/> rendered nothing at
// all: a blank page in production, even though GET /staff/me had already
// (correctly) come back 401 — the redirect to /pos/login never had a
// chance to run because nothing here was watching the auth state.
export default function PosIndexRedirect() {
  const { state } = useStaffAuth();
  const { t } = useLanguage();

  if (state.status === 'loading') {
    return <p className="p-8 text-center font-medium text-fokak-navy/60">{t('pos.loading')}</p>;
  }
  if (state.status === 'unauthenticated') {
    return <Navigate to="/pos/login" replace />;
  }
  // Authenticated — PosSessionPage itself checks for an already-open cash
  // session and forwards straight to /pos/sale when one exists, so landing
  // here first is never an extra step for staff mid-shift.
  return <Navigate to="/pos/session" replace />;
}
