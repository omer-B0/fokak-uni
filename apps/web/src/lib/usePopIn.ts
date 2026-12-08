import { useCallback, useRef } from 'react';
import { prefersReducedMotion } from './reducedMotion';

// THE POP, FOR HEADINGS (owner, 2026-11-30): the speech bubble's entrance — it scales up with a small overshoot — given
// to the section headings, ONCE, as each scrolls into view (styles/index.css "THE POP-IN"). Only what earns it: the hero
// headline and brand line (on load) and the section headings (here); body text and buttons just appear.
//
// Safe by construction: a heading is hidden only once this hook has marked it `.pop-ready` AND an observer is watching
// it — no observer, no JavaScript, or reduced motion, and it is simply there.
export function usePopIn<T extends HTMLElement>() {
  const observer = useRef<IntersectionObserver | null>(null);
  return useCallback((node: T | null) => {
    observer.current?.disconnect();
    observer.current = null;
    if (!node || typeof IntersectionObserver === 'undefined' || prefersReducedMotion()) return;
    node.classList.add('pop-ready');
    const watch = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        node.setAttribute('data-popped', '');
        watch.disconnect();
      },
      { threshold: 0.6 },
    );
    watch.observe(node);
    observer.current = watch;
  }, []);
}
