import type { ReactNode } from 'react';
import Sparkle from './Sparkle';

// Neither admin nor POS uses EmptyState (confirmed by grep before this
// change), so its default icon was safe to move off Smiley entirely —
// unlike LoadingBlock, which POS depends on unstyled.
export default function EmptyState({
  message,
  action,
  icon,
}: {
  message: ReactNode;
  action?: ReactNode;
  // Optional override for the default Sparkle — customer-facing pages can
  // pass a team Mascot here once one is picked (see TeamPicker.tsx), since
  // an empty state is one of the three contexts the project's design notes §1 allows a
  // mascot to appear in.
  icon?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-md border-2 border-dashed border-fokak-purple/15 px-6 py-12 text-center">
      {icon ?? <Sparkle className="h-12 w-12 text-fokak-purple/20" />}
      <p className="max-w-sm font-bold text-fokak-purple/70">{message}</p>
      {action}
    </div>
  );
}
