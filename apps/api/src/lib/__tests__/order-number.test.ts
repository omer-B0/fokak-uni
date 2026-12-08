import { describe, expect, it } from 'vitest';
import { formatOrderNumber } from '../order-number.js';

describe('formatOrderNumber', () => {
  it('zero-pads to 6 digits', () => {
    expect(formatOrderNumber(1)).toBe('FOKAK-000001');
    expect(formatOrderNumber(42)).toBe('FOKAK-000042');
    expect(formatOrderNumber(999999)).toBe('FOKAK-999999');
  });

  it('grows past 6 digits instead of truncating or colliding', () => {
    expect(formatOrderNumber(1000000)).toBe('FOKAK-1000000');
  });
});
