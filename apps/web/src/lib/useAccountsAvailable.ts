import { useEffect, useState } from 'react';
import type { PublicSettings } from '@fokak/shared';
import { apiGet } from './apiClient';

// WHETHER SIGN-IN MAY BE OFFERED AT ALL.
//
// Customer accounts sign in with a phone number and a one-time code. If the API has no delivery
// channel configured, that code is written to a server log and nowhere else — so a customer types
// their number, is told a code is on its way, and waits for a message nobody sent. There is no
// error for them to act on. Hiding the way in is the only honest state while that is true.
//
// THE ANSWER COMES FROM THE SERVER, at runtime: GET /settings/public's `accountsAvailable`, which the
// API derives from the delivery adapter it actually registered at startup. So configuring a provider
// brings sign-in back BY ITSELF — no deploy of this app, no flag to flip here, nothing to remember.
// The same predicate refuses POST /account/otp/request, so the two can never disagree.
//
// GUEST CHECKOUT IS UNTOUCHED BY ANY OF THIS. Nothing here is on the path to buying something: no
// route is gated, no field is added, and a guest's checkout is the same page either way.
//
// Supplementary, and deliberately in this direction: while the request is in flight, and if it
// fails, the answer is `loading`/`unavailable` and nothing is offered. A link that appears and then
// vanishes has already sent someone to a dead end; one that arrives a beat late has not.
const FRESH_MS = 60_000;
let cached: { at: number; promise: Promise<boolean> } | null = null;

export function fetchAccountsAvailable(): Promise<boolean> {
  if (!cached || Date.now() - cached.at > FRESH_MS) {
    cached = {
      at: Date.now(),
      promise: apiGet<PublicSettings>('/settings/public')
        .then((settings) => settings.accountsAvailable)
        .catch(() => false),
    };
  }
  return cached.promise;
}

/** For tests: forget the shared answer. */
export function resetAccountsAvailableCache() {
  cached = null;
}

export type AccountsState = 'loading' | 'available' | 'unavailable';

export function useAccountsAvailable(): AccountsState {
  const [state, setState] = useState<AccountsState>('loading');
  useEffect(() => {
    let cancelled = false;
    void fetchAccountsAvailable().then((available) => {
      if (!cancelled) setState(available ? 'available' : 'unavailable');
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return state;
}
