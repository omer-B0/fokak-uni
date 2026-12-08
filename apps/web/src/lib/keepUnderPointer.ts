import { useLayoutEffect, useRef } from 'react';

// A BUTTON PRESSED AGAIN AND AGAIN STAYS UNDER THE POINTER (owner, 2026-12-02: "the card may move; the button may not").
// Build a Box's + reflows the page above it — a box fills, a status line changes, filling moves to the next box — and
// each reflow slid the button out from under the pointer, so the next press missed. Fixing every reflow one by one is
// whack-a-mole, so this is the guarantee: `mark()` records where the button is when it is pressed; after React commits
// the change and BEFORE the browser paints (a layout effect), the page is scrolled by however far the button moved. On
// screen the button never moves; whatever changed around it does. Window scrolling only (Build a Box scrolls the page).
export function useKeepUnderPointer<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const top = useRef<number | null>(null);
  useLayoutEffect(() => {
    const before = top.current;
    if (before === null || !ref.current) return;
    top.current = null;
    const moved = ref.current.getBoundingClientRect().top - before;
    if (Math.abs(moved) >= 1) window.scrollBy({ top: moved, behavior: 'instant' });
  });
  const mark = () => {
    if (ref.current) top.current = ref.current.getBoundingClientRect().top;
  };
  return { ref, mark };
}
