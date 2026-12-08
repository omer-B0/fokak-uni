import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { adminApiGet, adminApiPost, setUnauthorizedHandler } from '../lib/adminApiClient';

export type AdminInfo = {
  id: string;
  name: string;
  email: string;
  role: 'OWNER' | 'STAFF';
};

type AdminAuthState =
  | { status: 'loading' }
  | { status: 'unauthenticated' }
  | { status: 'authenticated'; admin: AdminInfo };

type AdminAuthContextValue = {
  state: AdminAuthState;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
};

const AdminAuthContext = createContext<AdminAuthContextValue | null>(null);

// Deliberately holds only in-memory React state — the actual session lives
// in the httpOnly cookie, never in localStorage/sessionStorage. Refetching
// GET /admin/me on every load (rather than persisting "am I logged in"
// client-side) is the correct behavior for a cookie-based session: the
// cookie is the only source of truth.
export function AdminAuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AdminAuthState>({ status: 'loading' });

  const refresh = useCallback(async () => {
    try {
      const admin = await adminApiGet<AdminInfo>('/admin/me');
      setState({ status: 'authenticated', admin });
    } catch {
      setState({ status: 'unauthenticated' });
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // A 401 from ANY admin API call — not just the initial GET /admin/me
  // above — flips this shared state to unauthenticated right away, so
  // RequireAdminAuth redirects to /admin/login reactively wherever the
  // admin happens to be, instead of every page independently showing its
  // own generic load-failure message. Mirrors staffAuth.tsx's identical
  // registration for the POS.
  useEffect(() => {
    setUnauthorizedHandler(() => setState({ status: 'unauthenticated' }));
    return () => setUnauthorizedHandler(null);
  }, []);

  const logout = useCallback(async () => {
    await adminApiPost('/admin/logout');
    setState({ status: 'unauthenticated' });
  }, []);

  return (
    <AdminAuthContext.Provider value={{ state, refresh, logout }}>{children}</AdminAuthContext.Provider>
  );
}

export function useAdminAuth(): AdminAuthContextValue {
  const context = useContext(AdminAuthContext);
  if (!context) {
    throw new Error('useAdminAuth must be used within an AdminAuthProvider');
  }
  return context;
}
