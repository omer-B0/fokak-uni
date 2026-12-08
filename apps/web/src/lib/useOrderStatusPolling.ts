import { useEffect, useRef, useState } from 'react';
import type { OrderSummary } from '@fokak/shared';
import { apiPost } from './apiClient';

const POLL_INTERVAL_MS = 30_000;
const TERMINAL_STATUSES: ReadonlyArray<OrderSummary['status']> = ['DELIVERED', 'CANCELLED', 'REFUNDED'];

// By the order's lookup token, in the body (2026-10-25) — the guest's only key to their order.
async function fetchOrderStatus(token: string): Promise<OrderSummary> {
  return apiPost<OrderSummary>('/orders/track', { token });
}

// Keeps a customer-facing order display current without the customer
// needing to guess or reload: refetches the order (POST /orders/track, by its lookup token) once
// immediately (this is also what fixes a status frozen at whatever it was
// when the page first loaded — see OrderConfirmationPage, which previously
// only ever read the order from router navigation state and never
// refetched it at all, so an admin's later status change never reached an
// already-open tab even after a hard refresh) and then every 30s while the
// order is in a non-terminal status. Stops polling once DELIVERED,
// CANCELLED, or REFUNDED — nothing left to change. A background refresh
// failing is swallowed silently (retried on the next tick) rather than
// disrupting the page; `refreshNow` is for an explicit "Refresh status"
// button and reports its own in-flight state and failure instead, so a
// tap that fails doesn't just silently do nothing.
export function useOrderStatusPolling(
  order: OrderSummary | null,
  token: string | null,
  onUpdate: (order: OrderSummary) => void,
): { refreshing: boolean; refreshNow: () => void; refreshError: boolean } {
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState(false);
  const onUpdateRef = useRef(onUpdate);
  onUpdateRef.current = onUpdate;

  // The order's id, not the order: the effect must not restart on every refreshed copy of the same order.
  const orderId = order?.id ?? null;
  const isTerminal = order ? TERMINAL_STATUSES.includes(order.status) : true;

  useEffect(() => {
    if (!orderId || !token || isTerminal) return;
    // Rebound so TypeScript narrows it to `string` inside the closure below — narrowing a captured outer `const`
    // isn't preserved across a nested function boundary.
    const knownToken = token;
    let cancelled = false;

    async function tick() {
      try {
        const latest = await fetchOrderStatus(knownToken);
        if (!cancelled) onUpdateRef.current(latest);
      } catch {
        // Silently retried on the next tick.
      }
    }

    tick();
    const interval = window.setInterval(tick, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [orderId, token, isTerminal]);

  async function refreshNow() {
    if (!orderId || !token) return;
    setRefreshing(true);
    setRefreshError(false);
    try {
      const latest = await fetchOrderStatus(token);
      onUpdateRef.current(latest);
    } catch {
      setRefreshError(true);
    } finally {
      setRefreshing(false);
    }
  }

  return { refreshing, refreshNow, refreshError };
}
