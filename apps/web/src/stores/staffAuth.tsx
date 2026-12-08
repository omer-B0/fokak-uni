import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { setUnauthorizedHandler, staffApiGet, staffApiPost } from '../lib/staffApiClient';

export type StaffInfo = {
  id: string;
  name: string;
  role: 'BOOTH_STAFF';
};

type StaffAuthState =
  | { status: 'loading' }
  | { status: 'unauthenticated' }
  | { status: 'authenticated'; staff: StaffInfo };

type StaffAuthContextValue = {
  state: StaffAuthState;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
};

const StaffAuthContext = createContext<StaffAuthContextValue | null>(null);

// Mirrors AdminAuthProvider exactly — in-memory only, the real session
// lives in the httpOnly fokak_staff_session cookie.
export function StaffAuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<StaffAuthState>({ status: 'loading' });

  const refresh = useCallback(async () => {
    try {
      const staff = await staffApiGet<StaffInfo>('/staff/me');
      setState({ status: 'authenticated', staff });
    } catch {
      setState({ status: 'unauthenticated' });
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // A 401 from ANY staff API call (ringing a sale, opening/closing a
  // session, checking stock — not just the initial GET /staff/me above)
  // flips this shared state to unauthenticated right away — see
  // staffApiClient.ts's comment for why this matters for a session that
  // expires mid-shift. PosGate then redirects to /pos/login reactively,
  // no per-page error handling required.
  useEffect(() => {
    setUnauthorizedHandler(() => setState({ status: 'unauthenticated' }));
    return () => setUnauthorizedHandler(null);
  }, []);

  const logout = useCallback(async () => {
    await staffApiPost('/staff/logout');
    setState({ status: 'unauthenticated' });
  }, []);

  return (
    <StaffAuthContext.Provider value={{ state, refresh, logout }}>{children}</StaffAuthContext.Provider>
  );
}

export function useStaffAuth(): StaffAuthContextValue {
  const context = useContext(StaffAuthContext);
  if (!context) {
    throw new Error('useStaffAuth must be used within a StaffAuthProvider');
  }
  return context;
}
