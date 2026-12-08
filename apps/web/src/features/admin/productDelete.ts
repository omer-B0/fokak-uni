// WHAT THE ADMIN SAYS WHEN A PRODUCT IS DELETED — OR CANNOT BE (2026-09-29).
//
// Before: every product delete failed with "The request could not be understood" (a client header bug), and past
// that a product with costing came back as "The server failed to save that … try again", which no retry could fix.
// Now the page asks the API first (GET /admin/products/:id/delete-impact) and says, in English and Arabic:
//   · with history — orders, stock or costing — that it cannot be deleted, WHAT is holding it, and that archiving
//     takes it off the menu;
//   · with none — exactly what the delete removes with it.
// The admin is English-only by design (the project's design notes §8, Phase 4b); these messages carry both languages because the
// owner asked for this one in both.

export type ProductDeleteImpact = {
  orderLines: number;
  stockMovements: number;
  recipes: number;
  variants: number;
  priceHistory: number;
  packagingItems: number;
  deletable: boolean;
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Why it cannot be deleted, naming what holds it. Only meaningful when `deletable` is false. */
export function blockedMessage(impact: ProductDeleteImpact): { en: string; ar: string } {
  const en: string[] = [];
  const ar: string[] = [];
  if (impact.orderLines > 0) {
    en.push(`${plural(impact.orderLines, 'line', 'lines')} in past orders`);
    ar.push(`${impact.orderLines} سطر في طلبات قديمة`);
  }
  if (impact.stockMovements > 0) {
    en.push(`${plural(impact.stockMovements, 'stock movement', 'stock movements')}`);
    ar.push(`${impact.stockMovements} حركة مخزون`);
  }
  if (impact.recipes > 0) {
    en.push(`${plural(impact.recipes, 'costing recipe', 'costing recipes')}`);
    ar.push(`${impact.recipes} وصفة تكاليف`);
  }
  return {
    en: `It can't be deleted because it has history: ${en.join(', ')}. Deleting it would break that record. Set its Status to ARCHIVED instead — that takes it off the menu and keeps its history. Nothing was deleted.`,
    ar: `المنتج ده مينفعش يتمسح لأن عليه تاريخ: ${ar.join('، ')}. مسحه هيبوّظ السجل ده. خلّي حالته ARCHIVED بدل كده — كده يختفي من المنيو ويفضل تاريخه محفوظ. متمسحش أي حاجة.`,
  };
}

/** What a delete removes, for the confirmation. Only meaningful when `deletable` is true. */
export function deleteLossMessage(impact: ProductDeleteImpact): { en: string; ar: string } {
  return {
    en: `This permanently deletes the product, ${plural(impact.variants, 'variant', 'variants')}, ${plural(impact.priceHistory, 'price-history row', 'price-history rows')} and ${plural(impact.packagingItems, 'packaging line', 'packaging lines')}. It has no orders, no stock and no costing, so nothing else is affected. This cannot be undone.`,
    ar: `ده هيمسح المنتج نهائيًا، ومعاه ${impact.variants} نوع/مقاس، و${impact.priceHistory} سجل أسعار، و${impact.packagingItems} سطر تغليف. مالوش طلبات ولا مخزون ولا تكاليف، فمفيش حاجة تانية هتتأثر. مينفعش ترجع فيه.`,
  };
}
