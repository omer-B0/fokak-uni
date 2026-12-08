import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { useLanguage } from '../../i18n/provider';
import { useStaffAuth } from '../../stores/staffAuth';

// Mirrors RequireAdminAuth exactly, gated on the structurally separate
// staff session instead (see modules/staff/hooks.ts).
export default function PosGate({ children }: { children: ReactNode }) {
  const { state } = useStaffAuth();
  const { t } = useLanguage();

  if (state.status === 'loading') {
    return <p className="p-8 text-center font-medium text-fokak-navy/60">{t('pos.loading')}</p>;
  }
  if (state.status === 'unauthenticated') {
    return <Navigate to="/pos/login" replace />;
  }
  return <>{children}</>;
}
