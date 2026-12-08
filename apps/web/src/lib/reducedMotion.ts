/** Does the visitor ask for reduced motion? A scroll then JUMPS rather than glides. (Moved out of lib/categoryNav.ts
 *  when the category row was replaced by the selector, 2026-11-27.) */
export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
