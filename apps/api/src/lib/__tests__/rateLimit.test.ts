import { afterEach, describe, expect, it } from 'vitest';
import { checkRateLimit, resetRateLimits } from '../rateLimit.js';

describe('checkRateLimit', () => {
  afterEach(() => {
    resetRateLimits();
  });

  it('allows attempts under the max', () => {
    const key = 'test-under-max';
    for (let i = 0; i < 3; i += 1) {
      expect(checkRateLimit(key, 5, 60_000)).toBe(true);
    }
  });

  it('blocks attempts once the max is reached', () => {
    const key = 'test-at-max';
    for (let i = 0; i < 5; i += 1) {
      expect(checkRateLimit(key, 5, 60_000)).toBe(true);
    }
    expect(checkRateLimit(key, 5, 60_000)).toBe(false);
  });

  it('tracks independent keys independently', () => {
    for (let i = 0; i < 5; i += 1) {
      checkRateLimit('key-a', 5, 60_000);
    }
    expect(checkRateLimit('key-a', 5, 60_000)).toBe(false);
    expect(checkRateLimit('key-b', 5, 60_000)).toBe(true);
  });

  it('resets after the window elapses', () => {
    const key = 'test-window';
    expect(checkRateLimit(key, 1, 10)).toBe(true);
    expect(checkRateLimit(key, 1, 10)).toBe(false);
    return new Promise<void>((resolve) => {
      setTimeout(() => {
        expect(checkRateLimit(key, 1, 10)).toBe(true);
        resolve();
      }, 20);
    });
  });
});
