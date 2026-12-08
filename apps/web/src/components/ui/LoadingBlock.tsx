import type { ReactNode } from 'react';
import Smiley from './Smiley';

// aria-live="polite" + role="status" so screen readers announce the loading
// message once, rather than staying silent (visual-only cues are invisible
// to assistive tech). The bouncing smiley gives loading a bit of the
// brand's personality instead of a bare spinner — motion-reduce:animate-none
// swaps it for a still smiley under prefers-reduced-motion, never a blank
// gap (the project's design notes §1 UX principles).
export default function LoadingBlock({
  message,
  icon,
}: {
  message: ReactNode;
  // Optional override for the default bouncing Smiley — see EmptyState's
  // matching prop for why (a customer-facing page can pass a team
  // Mascot; admin/POS pages never do, so nothing changes for them).
  icon?: ReactNode;
}) {
  return (
    // `data-loading-state` for the same reason ErrorState carries
    // `data-error-state`: a page still waiting on its data has nothing for
    // the browser audit to measure, and a skeleton passes every check.
    <div
      data-loading-state="true"
      role="status"
      aria-live="polite"
      className="flex flex-col items-center gap-3 py-14 text-fokak-purple/70"
    >
      {icon ?? (
        <Smiley
          face="#471E87"
          features="#FDEBDB"
          className="h-12 w-12 animate-bounce motion-reduce:animate-none"
        />
      )}
      <p className="font-display text-base font-extrabold text-fokak-purple">{message}</p>
    </div>
  );
}
