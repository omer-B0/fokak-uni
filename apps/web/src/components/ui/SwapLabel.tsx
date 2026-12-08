import type { ReactNode } from 'react';

// A LABEL THAT CHANGES WITHOUT CHANGING THE BUTTON'S SIZE (owner, 2026-12-02: a button pressed again and again must not
// move). "Add to cart" ↔ "✓ Added!" were different widths, and a button at the end of a row grew and shrank under the
// pointer. Every label sits in the SAME grid cell; only the shown one is visible, so the box is always the widest.
export default function SwapLabel({ shown, labels }: { shown: number; labels: readonly ReactNode[] }) {
  return (
    <span className="inline-grid">
      {labels.map((label, index) => (
        <span
          key={index}
          aria-hidden={index === shown ? undefined : true}
          className={`col-start-1 row-start-1 inline-flex items-center justify-center gap-2 ${index === shown ? '' : 'invisible'}`}
        >
          {label}
        </span>
      ))}
    </span>
  );
}
