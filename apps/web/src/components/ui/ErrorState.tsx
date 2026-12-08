import type { ReactNode } from 'react';
import Button from './Button';
import { IconAlert } from './icons';

export default function ErrorState({
  message,
  onRetry,
  retryLabel,
}: {
  message: ReactNode;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  return (
    // `data-error-state`, in the same family as data-decor / data-sticker /
    // data-pattern-windows: a stable hook the browser audit can see. A page
    // whose data failed to load still renders all its chrome, so every
    // contrast/overflow/band check passes trivially on it — the audit
    // reported CLEAN against a catalog-less page exactly once (2026-09-22)
    // and that must never be possible again. `role="alert"` is not usable
    // for this: form validation banners carry it too.
    <div
      data-error-state="true"
      role="alert"
      className="flex flex-col items-center gap-3 rounded-2xl bg-red-50 px-6 py-10 text-center"
    >
      <IconAlert className="h-9 w-9 text-red-600" />
      <p className="max-w-sm font-medium text-red-800">{message}</p>
      {onRetry && (
        <Button type="button" variant="secondary" size="sm" onClick={onRetry}>
          {retryLabel}
        </Button>
      )}
    </div>
  );
}
