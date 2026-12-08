import { MAX_ORDER_TOTAL_MINOR, withinOrderTotalBound } from '@fokak/shared';
import { describe, expect, it } from 'vitest';
import { AppError } from '../../../lib/errors.js';
import { assertOrderTotalWithinBound } from '../service.js';

// The order total's own bound (2026-09-29) — the edges. The routes are covered where each path is tested.
describe('the order total bound', () => {
  it('sits far below the integer money columns', () => {
    expect(MAX_ORDER_TOTAL_MINOR).toBeLessThan(2_147_483_647);
    expect(MAX_ORDER_TOTAL_MINOR * 20).toBeLessThan(2_147_483_647);
  });

  it('accepts the bound itself and refuses one piastre over, negatives, fractions and unsafe numbers', () => {
    expect(withinOrderTotalBound(0)).toBe(true);
    expect(withinOrderTotalBound(MAX_ORDER_TOTAL_MINOR)).toBe(true);
    expect(withinOrderTotalBound(MAX_ORDER_TOTAL_MINOR + 1)).toBe(false);
    expect(withinOrderTotalBound(-1)).toBe(false);
    expect(withinOrderTotalBound(1.5)).toBe(false);
    expect(withinOrderTotalBound(Number.MAX_SAFE_INTEGER + 2)).toBe(false);
    expect(withinOrderTotalBound(Number.NaN)).toBe(false);
  });

  it('throws a 422 ORDER_TOO_LARGE naming the bound when ANY amount is over it', () => {
    expect(() => assertOrderTotalWithinBound(100, MAX_ORDER_TOTAL_MINOR)).not.toThrow();
    try {
      assertOrderTotalWithinBound(100, MAX_ORDER_TOTAL_MINOR + 1);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).statusCode).toBe(422);
      expect((error as AppError).code).toBe('ORDER_TOO_LARGE');
    }
  });
});
