import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { accountApiGet, accountApiPost, setAccountUnauthorizedHandler } from '../lib/accountApiClient';

export type SavedAddress = {
  id: string;
  label: string | null;
  addressLine: string;
  governorate: string;
  city: string | null;
  /** The map pin, when the customer dropped one (maps stage 1). */
  pin: { latitude: number; longitude: number } | null;
  isDefault: boolean;
};

export type AccountOverview = {
  accountId: string;
  phone: string;
  displayName: string | null;
  locale: 'en' | 'ar';
  defaultAddress: SavedAddress | null;
  addressCount: number;
};

type CustomerAuthState =
  | { status: 'loading' }
  | { status: 'signed-out' }
  | { status: 'signed-in'; account: AccountOverview };

type CustomerAuthContextValue = {
  state: CustomerAuthState;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
};

const CustomerAuthContext = createContext<CustomerAuthContextValue | null>(null);

// Holds in-memory React state only. The session is the HttpOnly cookie and nothing else, so
// "am I signed in" is re-asked on every load rather than cached client-side — the cookie is the
// only source of truth, and a cached "yes" would survive a revoked session.
//
// AN ACCOUNT IS OPTIONAL EVERYWHERE (decision #7, revised). This provider wraps the whole
// storefront, and `signed-out` is a completely ordinary state: no page redirects because of it, no
// route is gated on it, and checkout behaves identically either way. If you find yourself adding a
// redirect here, that is the account wall the decision forbids.
export function CustomerAuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<CustomerAuthState>({ status: 'loading' });

  const refresh = useCallback(async () => {
    try {
      const account = await accountApiGet<AccountOverview>('/account/me');
      setState({ status: 'signed-in', account });
    } catch {
      // Includes the ordinary "no cookie at all" case. A guest is not an error.
      setState({ status: 'signed-out' });
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // A 401 from ANY account call flips this shared state, so a session that expires while an account
  // page is open lands the customer back at sign-in instead of on a generic load failure.
  useEffect(() => {
    setAccountUnauthorizedHandler(() => setState({ status: 'signed-out' }));
    return () => setAccountUnauthorizedHandler(null);
  }, []);

  const signOut = useCallback(async () => {
    try {
      await accountApiPost('/account/signout');
    } catch {
      // The local state still goes to signed-out: if the call failed because the session was
      // already gone, insisting otherwise would be wrong, and leaving the UI "signed in" after
      // someone pressed sign out is worse than a stale cookie the server will reject anyway.
    }
    setState({ status: 'signed-out' });
  }, []);

  return (
    <CustomerAuthContext.Provider value={{ state, refresh, signOut }}>{children}</CustomerAuthContext.Provider>
  );
}

export function useCustomerAuth(): CustomerAuthContextValue {
  const context = useContext(CustomerAuthContext);
  if (!context) throw new Error('useCustomerAuth must be used within a CustomerAuthProvider');
  return context;
}

/** The signed-in account, or null. The shape every optional-account caller should use. */
export function useAccount(): AccountOverview | null {
  const { state } = useCustomerAuth();
  return state.status === 'signed-in' ? state.account : null;
}
