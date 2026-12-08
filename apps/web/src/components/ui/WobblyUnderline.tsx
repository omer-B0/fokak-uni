import type { ReactNode } from 'react';
import Squiggle from './Squiggle';

// The "wobbly hand-drawn underline beneath type that is otherwise set with
// tight, disciplined spacing" from the project's design notes §1 — the one soft element
// against a rigid structure, not everything being soft at once. Wraps a
// heading; the squiggle sits directly under the text, sized to its width
// via a relative/absolute pair rather than a fixed pixel width so it works
// for headings of any length in either language direction.
export default function WobblyUnderline({
  children,
  color = 'text-fokak-yellow',
  className = '',
}: {
  children: ReactNode;
  color?: string;
  className?: string;
}) {
  return (
    <span className={`relative inline-block ${className}`}>
      {children}
      <Squiggle
        className={`absolute inset-x-0 top-full mt-0.5 h-2 w-full ${color}`}
      />
    </span>
  );
}
