import { describe, expect, it } from 'vitest';
import { blockedMessage, deleteLossMessage } from '../productDelete';

// A product that cannot be deleted says WHY — naming what holds it — in both languages; one that can says what goes.
const none = { orderLines: 0, stockMovements: 0, recipes: 0, variants: 2, priceHistory: 3, packagingItems: 1, deletable: true };

describe('the product delete messages', () => {
  it('name every kind of history that holds a product, and only those', () => {
    const m = blockedMessage({ ...none, orderLines: 7, recipes: 1, deletable: false });
    expect(m.en).toContain('7 lines in past orders');
    expect(m.en).toContain('1 costing recipe');
    expect(m.en).not.toContain('stock');
    expect(m.en).toContain('ARCHIVED');
    expect(m.ar).toContain('7 سطر في طلبات قديمة');
    expect(m.ar).toContain('1 وصفة تكاليف');
    expect(m.ar).not.toContain('مخزون،');
  });

  it('say what a permitted delete removes, in both languages', () => {
    const m = deleteLossMessage(none);
    expect(m.en).toContain('2 variants, 3 price-history rows and 1 packaging line');
    expect(m.en).toContain('cannot be undone');
    expect(m.ar).toContain('نهائيًا');
  });
});
