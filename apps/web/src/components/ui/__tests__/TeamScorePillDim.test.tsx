import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDimWhileScrollingDown } from '../../../lib/useDimWhileScrollingDown';

// The phone score pill is `fixed`, so it sits over whatever is behind it — a product's price, often
// enough. It fades while the reader scrolls DOWN and comes back the moment they stop or turn back.
//
// Two things must stay true: it never disappears (a control that vanishes is one people stop
// believing is there), and it never dims for someone who asked for reduced motion.

function scrollTo(y: number) {
  act(() => {
    Object.defineProperty(window, 'scrollY', { value: y, writable: true, configurable: true });
    window.dispatchEvent(new Event('scroll'));
  });
}

let reduceMotion = false;

beforeEach(() => {
  reduceMotion = false;
  vi.useFakeTimers();
  Object.defineProperty(window, 'scrollY', { value: 0, writable: true, configurable: true });
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('reduce') ? reduceMotion : false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  }));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the pill dims while scrolling down', () => {
  it('dims on the way down and comes back when scrolling stops', () => {
    const { result } = renderHook(() => useDimWhileScrollingDown());
    expect(result.current).toBe(false);

    scrollTo(400);
    expect(result.current, 'scrolling down should dim it').toBe(true);

    act(() => void vi.advanceTimersByTime(400));
    expect(result.current, 'it should come back once scrolling stops').toBe(false);
  });

  it('comes back IMMEDIATELY when the reader turns back — that is when they are looking for it', () => {
    const { result } = renderHook(() => useDimWhileScrollingDown());
    scrollTo(400);
    expect(result.current).toBe(true);

    scrollTo(300);
    expect(result.current, 'scrolling up must restore it at once, not after a delay').toBe(false);

    // And the pending settle must not re-dim it a moment later.
    act(() => void vi.advanceTimersByTime(400));
    expect(result.current).toBe(false);
  });

  it('ignores the jitter a thumb or trackpad makes at rest', () => {
    const { result } = renderHook(() => useDimWhileScrollingDown());
    scrollTo(4);
    expect(result.current, 'a 4px twitch is not a scroll').toBe(false);
  });

  it('does not throw where matchMedia does not exist — jsdom, some webviews', () => {
    // It must never take the component down over a progressive enhancement. An absent matchMedia
    // means "no preference expressed", and the fade simply stays off. This is not a test-only
    // concern: the real score-display tests started failing on exactly this.
    vi.stubGlobal('matchMedia', undefined);
    const { result } = renderHook(() => useDimWhileScrollingDown());
    scrollTo(600);
    expect(result.current).toBe(false);
  });

  it('NEVER dims under reduced motion', () => {
    reduceMotion = true;
    const { result } = renderHook(() => useDimWhileScrollingDown());
    scrollTo(800);
    expect(result.current).toBe(false);
  });
});
