import { ORDER_NUMBER_PREFIX } from '@fokak/shared';

// See the project's design notes decision #6: the sequence value comes from
// order_number_seq (nextval, collision-free, no retry loop) — this only
// formats it. Values beyond 999999 simply grow past 6 digits instead of
// truncating or colliding.
export function formatOrderNumber(sequenceValue: number): string {
  return `${ORDER_NUMBER_PREFIX}${String(sequenceValue).padStart(6, '0')}`;
}
