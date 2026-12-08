import type { ReactNode } from 'react';

export type BadgeTone = 'neutral' | 'success' | 'warning' | 'error' | 'info';

// Status text/backgrounds use standard semantic shades (not the raw brand
// coral/yellow) — coral-on-cream and white-on-yellow both fail WCAG AA
// contrast (see the Phase 8 contrast audit in the project's design notes §8), so semantic
// state colour stays separate from brand chrome colour.
const TONES: Record<BadgeTone, string> = {
  neutral: 'bg-fokak-purple/10 text-fokak-purple',
  success: 'bg-green-100 text-green-800',
  warning: 'bg-amber-100 text-amber-900',
  error: 'bg-red-100 text-red-700',
  info: 'bg-fokak-purple/10 text-fokak-purple',
};

export default function Badge({ tone = 'neutral', children }: { tone?: BadgeTone; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold latin:font-bold ${TONES[tone]}`}>
      {children}
    </span>
  );
}
