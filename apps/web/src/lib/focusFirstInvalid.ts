// Moves the user to the first thing wrong with a form after a failed submit.
//
// The bug this exists for: pressing "proceed to checkout" with an invalid
// name rendered a correct, translated error next to the name field — and
// then did nothing visible, because the field was above the fold and the
// page never moved. From the customer's side the button simply stopped
// working, so they pressed it again, and again. Showing an error the user
// can't see is the same as showing no error at all.
//
// It finds the target by ROLE rather than by a list of field ids, so it
// keeps working when a form gains, loses or reorders fields, and so one
// helper covers every form in the app: components/ui/Field.tsx already sets
// `aria-invalid` on the input/select whenever it renders an error, and
// form-level failures already render a `role="alert"` banner.
export function focusFirstInvalid(container: HTMLElement | null): boolean {
  if (!container) return false;

  // An invalid FIELD wins over a form-level banner: it's the specific,
  // actionable thing, and focusing it also lets the customer start typing
  // the fix immediately. querySelector returns the first match in document
  // order, which is the first error on the page reading top to bottom.
  const target =
    container.querySelector<HTMLElement>('[aria-invalid="true"]') ??
    container.querySelector<HTMLElement>('[role="alert"]');
  if (!target) return false;

  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  target.scrollIntoView({
    block: 'center',
    behavior: prefersReducedMotion ? 'auto' : 'smooth',
  });

  // A `role="alert"` banner is usually a <p> or <div> and can't take focus
  // on its own; tabindex="-1" makes it programmatically focusable without
  // adding it to the tab order. Focusing rather than only scrolling is what
  // makes this work for screen-reader and keyboard users, who get no
  // benefit from a scroll they can't see.
  if (!target.hasAttribute('tabindex') && !isNativelyFocusable(target)) {
    target.setAttribute('tabindex', '-1');
  }
  // preventScroll because scrollIntoView above already positioned it, and
  // letting focus() scroll again lands it at the very top of the viewport
  // instead of centred.
  target.focus({ preventScroll: true });
  return true;
}

function isNativelyFocusable(element: HTMLElement): boolean {
  return ['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON', 'A'].includes(element.tagName);
}
