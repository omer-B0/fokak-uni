// ONE OBJECT, MOVING (owner, 2026-11-29): the shared-element flight behind BOTH the category zoom (a ring tile's photo
// lifts out, flies to the centre, grows, and settles onto the product's card in the grid) and the quick view (a card
// grows and moves to the centre; on close it goes back into its place). Built once, used twice.
//
//   1. THE VIEW TRANSITIONS API where the browser has it: the source and the target share a `view-transition-name`, the
//      page changes underneath at once (the root does not crossfade), and the named object morphs between the two. For
//      `viaCentre`, the browser's own two-point path gets a MIDPOINT at the centre of the screen, at a bigger size.
//   2. FLIP, as the fallback: a copy of the source is pinned where it is, the page changes underneath it, and the copy
//      animates to the target (through the centre when asked), then hands over to the real target.
//   3. Neither, or REDUCED MOTION: the page simply changes (and lands where it should). Never a half-animation: if the
//      target never appears, the transition is skipped and the page is left in its new state.
//
// 400–500ms (DURATION): slow is worse than none.
import { prefersReducedMotion } from './reducedMotion';

export const DURATION = 460;
const EASE = 'cubic-bezier(0.22, 0.9, 0.24, 1)';

type ViewTransition = { ready: Promise<void>; finished: Promise<void>; skipTransition: () => void };
type DocumentWithVT = Document & { startViewTransition?: (update: () => Promise<void> | void) => ViewTransition };

export type FlightOptions = {
  /** The view-transition-name used for this flight (one per kind: they style differently). */
  name: 'fokak-photo' | 'fokak-card';
  /** What leaves. */
  from: HTMLElement;
  /** Change the page (navigate, scroll). May be async; the target is looked for after it. */
  update: () => void | Promise<void>;
  /** Where it lands, once the page has changed (null if it never appears: the flight is skipped). */
  findTarget: () => HTMLElement | null;
  /** Fly through the centre of the screen at a bigger size (the category zoom), not straight across. */
  viaCentre?: boolean;
  /** FLIP only: how the copy moves — 'box' animates its box (a photo, re-cropped as it goes), 'scale' scales it. */
  mode?: 'box' | 'scale';
};

/**
 * Resolves with the element once `find` returns one, or null after `timeout` ms. Polled on a TIMER, never
 * requestAnimationFrame: while a View Transition prepares, the browser pauses rendering — animation frames do not fire —
 * and a frame-driven wait would stall until the browser gave up on the transition (~4s, measured).
 */
export function waitFor<T>(find: () => T | null, timeout = 600): Promise<T | null> {
  return new Promise((resolve) => {
    const start = performance.now();
    const tick = () => {
      const found = find();
      if (found) return resolve(found);
      if (performance.now() - start > timeout) return resolve(null);
      window.setTimeout(tick, 16);
    };
    tick();
  });
}

/** The size and place, at the centre of the screen, the flying object grows to on the way (viaCentre). */
function centreBox(from: DOMRect, to: DOMRect) {
  const side = Math.min(window.innerWidth * 0.62, window.innerHeight * 0.62, 460, Math.max(from.width, to.width) * 2.4);
  const ratio = to.height / Math.max(1, to.width);
  const width = side;
  const height = side * ratio;
  return { left: (window.innerWidth - width) / 2, top: (window.innerHeight - height) / 2, width, height };
}

export function canFly(): boolean {
  return typeof window !== 'undefined' && !prefersReducedMotion() && typeof Element !== 'undefined' && typeof Element.prototype.animate === 'function';
}

export async function fly(options: FlightOptions): Promise<void> {
  if (!canFly()) {
    await options.update();
    return;
  }
  const doc = document as DocumentWithVT;
  if (typeof doc.startViewTransition === 'function') return viaViewTransition(doc, options);
  return viaFlip(options);
}

async function viaViewTransition(doc: DocumentWithVT, { name, from, update, findTarget, viaCentre }: FlightOptions) {
  const root = document.documentElement;
  const fromBox = from.getBoundingClientRect();
  from.style.setProperty('view-transition-name', name);
  root.classList.add('fokak-vt', `fokak-vt-${name}`);
  let target: HTMLElement | null = null;
  const transition = doc.startViewTransition!(async () => {
    from.style.removeProperty('view-transition-name');
    await update();
    target = await waitFor(findTarget);
    if (target) target.style.setProperty('view-transition-name', name);
  });
  const cleanUp = () => {
    target?.style.removeProperty('view-transition-name');
    from.style.removeProperty('view-transition-name');
    root.classList.remove('fokak-vt', `fokak-vt-${name}`);
  };
  try {
    await transition.ready;
    if (!target) {
      transition.skipTransition(); // nothing to land on: never a half-animation
    } else if (viaCentre) {
      // Give the browser's two-point path a midpoint: the centre of the screen, bigger.
      const pseudo = `::view-transition-group(${name})`;
      const original = root.getAnimations({ subtree: true }).find((a) => (a.effect as KeyframeEffect | null)?.pseudoElement === pseudo);
      const frames = (original?.effect as KeyframeEffect | undefined)?.getKeyframes();
      if (original && frames && frames.length >= 2) {
        const first = frames[0]!;
        const last = frames[frames.length - 1]!;
        const mid = centreBox(fromBox, (target as HTMLElement).getBoundingClientRect());
        root.animate(
          [
            { transform: first.transform, width: first.width, height: first.height },
            { transform: `matrix(1, 0, 0, 1, ${mid.left}, ${mid.top})`, width: `${mid.width}px`, height: `${mid.height}px`, offset: 0.45 },
            { transform: last.transform, width: last.width, height: last.height },
          ],
          { duration: DURATION, easing: EASE, pseudoElement: pseudo, fill: 'both' },
        );
        original.cancel();
      }
    }
    await transition.finished;
  } catch {
    // The transition was skipped or failed: the page is already in its new state.
  } finally {
    cleanUp();
  }
}

async function viaFlip({ from, update, findTarget, viaCentre, mode = 'box' }: FlightOptions) {
  const start = from.getBoundingClientRect();
  // The copy, pinned exactly where the source is, above everything.
  const copy = from.cloneNode(true) as HTMLElement;
  copy.removeAttribute('id');
  copy.setAttribute('aria-hidden', 'true');
  copy.setAttribute('data-flight-copy', '');
  Object.assign(copy.style, {
    position: 'fixed',
    left: `${start.left}px`,
    top: `${start.top}px`,
    width: `${start.width}px`,
    height: `${start.height}px`,
    margin: '0',
    zIndex: '80',
    pointerEvents: 'none',
    transformOrigin: '0 0',
  } satisfies Partial<CSSStyleDeclaration>);
  document.body.appendChild(copy);
  try {
    await update();
    const target = await waitFor(findTarget);
    if (!target) return; // nothing to land on: the page has changed, the copy goes
    const end = target.getBoundingClientRect();
    target.style.visibility = 'hidden';
    const boxFrame = (r: { left: number; top: number; width: number; height: number }) =>
      mode === 'box'
        ? { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` }
        : { transform: `translate(${r.left - start.left}px, ${r.top - start.top}px) scale(${r.width / start.width}, ${r.height / start.height})` };
    const frames = [boxFrame(start), ...(viaCentre ? [{ ...boxFrame(centreBox(start, end)), offset: 0.45 }] : []), boxFrame(end)];
    await copy.animate(frames, { duration: 460, easing: EASE, fill: 'forwards' }).finished.catch(() => undefined);
    target.style.visibility = '';
  } finally {
    copy.remove();
  }
}
