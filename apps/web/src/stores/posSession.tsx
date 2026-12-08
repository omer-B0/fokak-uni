import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { CashSession } from '@fokak/shared';
import { staffApiGet, staffApiPost } from '../lib/staffApiClient';
import { queueLength as readQueueLength, syncQueuedSales, unhandledRefusedCount } from '../lib/posQueue';

const LOCATION_STORAGE_KEY = 'fokak_pos_location_id';
// Fallback poll — `online`/`offline` browser events cover most reconnects,
// but aren't fully reliable on every network stack, so this catches the
// rest without spamming the server.
const SYNC_POLL_MS = 30_000;

type PosSessionContextValue = {
  locationId: string | null;
  setLocationId: (id: string) => void;
  cashSession: CashSession | null;
  cashSessionLoading: boolean;
  // true when the last refreshCashSession() attempt failed (network error,
  // an unexpected 5xx, etc.) — distinct from cashSession being null, which
  // legitimately means "no till is open right now". Without this, every
  // consumer (PosSessionPage/PosSalePage/PosCloseSessionPage) could only
  // read "no session", indistinguishable from "couldn't check".
  cashSessionError: boolean;
  refreshCashSession: () => Promise<void>;
  openSession: (openingFloatMinor: number) => Promise<CashSession>;
  closeSession: (closingCountedMinor: number, note?: string) => Promise<CashSession>;
  pendingSyncCount: number;
  // Sales the server REFUSED on sync and nobody has dealt with yet (lib/posQueue.ts). Never silently zero:
  // PosLayout shows it on every POS screen until each one is retried or marked handled.
  refusedCount: number;
  // Re-reads both counts from this device's storage (after a retry or a "mark handled").
  refreshQueueCounts: () => void;
  triggerSync: () => Promise<void>;
};

const PosSessionContext = createContext<PosSessionContextValue | null>(null);

export function PosSessionProvider({ children }: { children: ReactNode }) {
  const [locationId, setLocationIdState] = useState<string | null>(() => {
    try {
      return localStorage.getItem(LOCATION_STORAGE_KEY);
    } catch {
      return null;
    }
  });
  const [cashSession, setCashSession] = useState<CashSession | null>(null);
  const [cashSessionLoading, setCashSessionLoading] = useState(false);
  const [cashSessionError, setCashSessionError] = useState(false);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [refusedCount, setRefusedCount] = useState(0);
  const syncing = useRef(false);

  const setLocationId = useCallback((id: string) => {
    setLocationIdState(id);
    try {
      localStorage.setItem(LOCATION_STORAGE_KEY, id);
    } catch {
      // Non-fatal — the picker just re-asks next load.
    }
  }, []);

  const refreshCashSession = useCallback(async () => {
    if (!locationId) {
      setCashSession(null);
      setCashSessionError(false);
      return;
    }
    setCashSessionLoading(true);
    try {
      const { session } = await staffApiGet<{ session: CashSession | null }>(
        `/pos/cash-sessions/current?locationId=${locationId}`,
      );
      setCashSession(session);
      setCashSessionError(false);
    } catch {
      // Deliberately leave `cashSession` untouched here — a failed check
      // must never be reported as "confirmed no till is open" (that would
      // invite opening a duplicate session while one may still be open).
      setCashSessionError(true);
    } finally {
      setCashSessionLoading(false);
    }
  }, [locationId]);

  useEffect(() => {
    refreshCashSession();
  }, [refreshCashSession]);

  const openSession = useCallback(
    async (openingFloatMinor: number) => {
      if (!locationId) throw new Error('No location selected');
      const session = await staffApiPost<CashSession>('/pos/cash-sessions', { locationId, openingFloatMinor });
      setCashSession(session);
      return session;
    },
    [locationId],
  );

  const closeSession = useCallback(
    async (closingCountedMinor: number, note?: string) => {
      if (!cashSession) throw new Error('No open cash session');
      const closed = await staffApiPost<CashSession>(`/pos/cash-sessions/${cashSession.id}/close`, {
        closingCountedMinor,
        note,
      });
      setCashSession(null);
      return closed;
    },
    [cashSession],
  );

  const refreshQueueCounts = useCallback(() => {
    setPendingSyncCount(readQueueLength());
    setRefusedCount(unhandledRefusedCount());
  }, []);

  const triggerSync = useCallback(async () => {
    if (syncing.current) return;
    syncing.current = true;
    try {
      await syncQueuedSales();
    } finally {
      syncing.current = false;
      refreshQueueCounts();
    }
  }, [refreshQueueCounts]);

  useEffect(() => {
    refreshQueueCounts();
    triggerSync();
    const onOnline = () => triggerSync();
    window.addEventListener('online', onOnline);
    const interval = window.setInterval(() => triggerSync(), SYNC_POLL_MS);
    return () => {
      window.removeEventListener('online', onOnline);
      window.clearInterval(interval);
    };
  }, [triggerSync, refreshQueueCounts]);

  return (
    <PosSessionContext.Provider
      value={{
        locationId,
        setLocationId,
        cashSession,
        cashSessionLoading,
        cashSessionError,
        refreshCashSession,
        openSession,
        closeSession,
        pendingSyncCount,
        refusedCount,
        refreshQueueCounts,
        triggerSync,
      }}
    >
      {children}
    </PosSessionContext.Provider>
  );
}

export function usePosSession(): PosSessionContextValue {
  const context = useContext(PosSessionContext);
  if (!context) {
    throw new Error('usePosSession must be used within a PosSessionProvider');
  }
  return context;
}
