import { useEffect, useState } from 'react';
import type { PublicSettings } from '@fokak/shared';
import { apiGet } from './apiClient';

export type PublicSettingsState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; settings: PublicSettings };

// Shared by the footer (WhatsApp link), checkout (store-open gate + hours),
// and order-status pages (WhatsApp contact) — fetched once per mount rather
// than duplicating the /settings/public call in each.
export function usePublicSettings(): PublicSettingsState {
  const [state, setState] = useState<PublicSettingsState>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    apiGet<PublicSettings>('/settings/public')
      .then((settings) => {
        if (!cancelled) setState({ status: 'ready', settings });
      })
      .catch(() => {
        if (!cancelled) setState({ status: 'error' });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return state;
}
