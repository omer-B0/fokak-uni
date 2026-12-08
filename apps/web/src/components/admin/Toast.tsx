import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { setWriteFailureHandler } from '../../lib/adminApiClient';

// "Visible success feedback after every save" — before this, only two pages
// in the whole admin panel (BreakEvenCalculatorPage, InventoryPage) showed
// any confirmation at all that a save/mutation actually worked; every other
// create/update/delete/void silently succeeded with no feedback beyond the
// list happening to refresh. This is the one shared toast stack every
// mutation now reports through via useAdminToast().

type ToastTone = 'success' | 'error';
type ToastEntry = { id: number; tone: ToastTone; message: string };
type ToastApi = { success: (message: string) => void; error: (message: string) => void };

const ToastContext = createContext<ToastApi | null>(null);

let nextToastId = 1;
const TOAST_TTL_MS = 3500;

export function AdminToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastEntry[]>([]);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // A SUCCESS toast disappears on its own; an ERROR toast does not.
  //
  // An error that vanishes after three and a half seconds is an error nobody read, and "it looked
  // like it saved" is exactly the failure this whole mechanism exists to stop. The admin dismisses
  // it, or it stays.
  const push = useCallback(
    (tone: ToastTone, message: string) => {
      const id = nextToastId++;
      setToasts((prev) => [...prev, { id, tone, message }]);
      if (tone === 'success') window.setTimeout(() => dismiss(id), TOAST_TTL_MS);
    },
    [dismiss],
  );

  const api = useRef<ToastApi>({
    success: (message) => push('success', message),
    error: (message) => push('error', message),
  }).current;

  // THE FLOOR UNDER EVERY ADMIN WRITE. Registered here rather than per page, so a failed save
  // cannot be silent because one of ~45 call sites forgot to handle it — including the case where
  // `fetch` itself rejects (a refused CORS preflight) and there is no response for a page to read.
  // Pages keep their own error banners; this is what guarantees something is always said.
  useEffect(() => {
    setWriteFailureHandler((message) => push('error', message));
    return () => setWriteFailureHandler(null);
  }, [push]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex flex-col items-center gap-2 px-4">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role={toast.tone === 'error' ? 'alert' : 'status'}
            aria-live={toast.tone === 'error' ? 'assertive' : 'polite'}
            className={`pointer-events-auto flex items-center gap-3 rounded-md border px-4 py-2.5 text-sm shadow-md ${
              toast.tone === 'success'
                ? 'border-green-200 bg-green-50 text-green-800'
                : 'border-red-200 bg-red-50 text-red-800'
            }`}
          >
            <span>{toast.message}</span>
            <button
              type="button"
              onClick={() => dismiss(toast.id)}
              aria-label="Dismiss"
              className="text-xs font-medium opacity-60 hover:opacity-100"
            >
              ✕
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useAdminToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useAdminToast must be used within AdminToastProvider');
  return ctx;
}
