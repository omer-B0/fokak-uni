import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

// "Confirmation dialogs on every destructive action" — before this, every
// Delete/Void/Deactivate button in the admin panel fired its API call the
// instant it was clicked, with no "are you sure?" step at all (a couple of
// Void actions required typing a reason first, which is a soft speed bump
// but not a confirmation). This is the one shared dialog every such action
// now routes through via useConfirm().

type ConfirmTone = 'danger' | 'neutral';

type ConfirmOptions = {
  title: string;
  description?: string;
  /** The same message in Arabic, set right-to-left in its own paragraph (the admin is English-only otherwise). */
  descriptionAr?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: ConfirmTone;
};

type ConfirmState = ConfirmOptions & { resolve: (value: boolean) => void };

type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<ConfirmFn | null>(null);

export function AdminConfirmProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ConfirmState | null>(null);

  const confirm = useCallback<ConfirmFn>((options) => {
    return new Promise<boolean>((resolve) => {
      setState({ ...options, resolve });
    });
  }, []);

  const settle = useCallback(
    (result: boolean) => {
      state?.resolve(result);
      setState(null);
    },
    [state],
  );

  useEffect(() => {
    if (!state) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') settle(false);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [state, settle]);

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {state && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-fokak-navy/40 p-4"
          onClick={() => settle(false)}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="admin-confirm-title"
            className="w-full max-w-sm rounded-lg border border-gray-200 bg-white p-5 shadow-lg"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="admin-confirm-title" className="text-base font-semibold text-fokak-navy">
              {state.title}
            </h2>
            {state.description && <p className="mt-2 whitespace-pre-line text-sm text-gray-600">{state.description}</p>}
            {state.descriptionAr && (
              <p dir="rtl" lang="ar" className="mt-3 whitespace-pre-line text-sm text-gray-600">
                {state.descriptionAr}
              </p>
            )}
            <div className="mt-5 flex justify-end gap-2">
              {/* Focus starts on Cancel for a dangerous action, so Enter can never confirm a delete by accident. */}
              <button
                type="button"
                autoFocus={state.tone === 'danger'}
                onClick={() => settle(false)}
                className="rounded-md border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
              >
                {state.cancelLabel ?? 'Cancel'}
              </button>
              <button
                type="button"
                autoFocus={state.tone !== 'danger'}
                onClick={() => settle(true)}
                className={
                  state.tone === 'danger'
                    ? 'rounded-md bg-red-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-700'
                    : 'rounded-md bg-fokak-navy px-3 py-1.5 text-sm font-medium text-white hover:bg-fokak-navy'
                }
              >
                {state.confirmLabel ?? 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </ConfirmContext.Provider>
  );
}

export function useConfirm(): ConfirmFn {
  const ctx = useContext(ConfirmContext);
  if (!ctx) throw new Error('useConfirm must be used within AdminConfirmProvider');
  return ctx;
}
