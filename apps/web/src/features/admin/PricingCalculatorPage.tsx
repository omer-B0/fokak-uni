import { useEffect, useState } from 'react';
import { adminApiGet } from '../../lib/adminApiClient';
import { formatMoney } from '../../lib/formatMoney';
import { Badge, ErrorMessage, PageHeader, Panel } from '../../components/admin/AdminUI';

type AdminProduct = { id: string; nameEn: string };
type AdminVariant = { id: string; nameEn: string; priceMinor: number };
type ProductMargin = {
  hasRecipe: boolean;
  sellingPriceMinor: number;
  ingredientCostMinor: number | null;
  packagingCostMinor: number;
};

// Spec §14's Pricing Calculator. Ingredient/packaging cost come from the
// real recipe data (Phase B's margin endpoint) — sauce cost, payment fee,
// and delivery cost have no schema slot of their own (they're ad-hoc
// planning inputs, not stored data), so this calculator is deliberately
// stateless/client-side: nothing here is persisted.
export default function PricingCalculatorPage() {
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [productId, setProductId] = useState('');
  const [variants, setVariants] = useState<AdminVariant[]>([]);
  const [variantId, setVariantId] = useState('');
  const [margin, setMargin] = useState<ProductMargin | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [sauceCost, setSauceCost] = useState('0');
  const [paymentFeePercent, setPaymentFeePercent] = useState('0');
  const [deliveryCost, setDeliveryCost] = useState('0');
  const [targetMarginPercent, setTargetMarginPercent] = useState('70');
  const [markupMultiplier, setMarkupMultiplier] = useState('');

  useEffect(() => {
    adminApiGet<{ items: AdminProduct[] }>('/admin/products')
      .then((data) => {
        setProducts(data.items);
        if (data.items.length > 0) setProductId(data.items[0]!.id);
      })
      .catch(() => setError("Couldn't load products."));
  }, []);

  useEffect(() => {
    if (!productId) return;
    adminApiGet<{ variants: AdminVariant[] }>(`/admin/products/${productId}`)
      .then((data) => {
        setVariants(data.variants);
        setVariantId(data.variants[0]?.id ?? '');
      })
      .catch(() => setError("Couldn't load this product's variants."));
  }, [productId]);

  useEffect(() => {
    if (!variantId) {
      setMargin(null);
      return;
    }
    adminApiGet<ProductMargin>(`/admin/products/variants/${variantId}/margin`)
      .then(setMargin)
      .catch(() => setError("Couldn't load cost data for this variant — is it fully priced?"));
  }, [variantId]);

  const ingredientCostMinor = margin?.ingredientCostMinor ?? 0;
  const packagingCostMinor = margin?.packagingCostMinor ?? 0;
  const sauceCostMinor = Math.round(Number(sauceCost || 0) * 100);
  const deliveryCostMinor = Math.round(Number(deliveryCost || 0) * 100);
  const sellingPriceMinor = margin?.sellingPriceMinor ?? 0;
  const paymentFeeMinor = Math.round((sellingPriceMinor * Number(paymentFeePercent || 0)) / 100);
  const totalVariableCostMinor = ingredientCostMinor + packagingCostMinor + sauceCostMinor + paymentFeeMinor + deliveryCostMinor;
  const grossContributionMinor = sellingPriceMinor - totalVariableCostMinor;
  const grossMarginPercent = sellingPriceMinor > 0 ? (grossContributionMinor / sellingPriceMinor) * 100 : null;

  const targetMargin = Number(targetMarginPercent || 0) / 100;
  const recommendedPriceFromMarginMinor = targetMargin < 1 ? totalVariableCostMinor / (1 - targetMargin) : null;
  const recommendedPriceFromMarkupMinor = markupMultiplier
    ? totalVariableCostMinor * Number(markupMultiplier)
    : null;

  return (
    <div className="max-w-2xl">
      <PageHeader title="Pricing Calculator" />
      {error && <div className="mb-4"><ErrorMessage>{error}</ErrorMessage></div>}

      <Panel className="mb-6">
      <div className="flex flex-wrap gap-2 text-sm">
        <label>
          <span className="mb-1 block font-medium">Product</span>
          <select value={productId} onChange={(e) => setProductId(e.target.value)} className="rounded border px-2 py-1">
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nameEn}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="mb-1 block font-medium">Variant</span>
          <select value={variantId} onChange={(e) => setVariantId(e.target.value)} className="rounded border px-2 py-1">
            {variants.map((v) => (
              <option key={v.id} value={v.id}>
                {v.nameEn}
              </option>
            ))}
          </select>
        </label>
      </div>

      {margin && !margin.hasRecipe && (
        <p className="mt-3">
          <Badge tone="warning">This variant has no recipe yet — ingredient cost shows as EGP 0.00.</Badge>
        </p>
      )}
      </Panel>

      <Panel className="mb-6">
      <div className="grid grid-cols-2 gap-3 text-sm">
        <label>
          <span className="mb-1 block font-medium">Sauce cost (EGP)</span>
          <input type="number" step="0.01" min="0" value={sauceCost} onChange={(e) => setSauceCost(e.target.value)} className="w-full rounded border px-2 py-1" />
        </label>
        <label>
          <span className="mb-1 block font-medium">Payment fee (% of selling price)</span>
          <input
            type="number"
            step="0.01"
            min="0"
            value={paymentFeePercent}
            onChange={(e) => setPaymentFeePercent(e.target.value)}
            className="w-full rounded border px-2 py-1"
          />
        </label>
        <label>
          <span className="mb-1 block font-medium">Variable delivery cost (EGP)</span>
          <input
            type="number"
            step="0.01"
            min="0"
            value={deliveryCost}
            onChange={(e) => setDeliveryCost(e.target.value)}
            className="w-full rounded border px-2 py-1"
          />
        </label>
      </div>
      </Panel>

      <Panel className="mb-6">
      <div className="space-y-1 text-sm">
        <div className="flex justify-between">
          <span>Ingredient cost</span>
          <span className="tabular-nums">{formatMoney(ingredientCostMinor, 'en')}</span>
        </div>
        <div className="flex justify-between">
          <span>Packaging cost</span>
          <span className="tabular-nums">{formatMoney(packagingCostMinor, 'en')}</span>
        </div>
        <div className="flex justify-between">
          <span>Sauce cost</span>
          <span className="tabular-nums">{formatMoney(sauceCostMinor, 'en')}</span>
        </div>
        <div className="flex justify-between">
          <span>Payment fee</span>
          <span className="tabular-nums">{formatMoney(paymentFeeMinor, 'en')}</span>
        </div>
        <div className="flex justify-between">
          <span>Variable delivery cost</span>
          <span className="tabular-nums">{formatMoney(deliveryCostMinor, 'en')}</span>
        </div>
        <div className="flex justify-between border-t border-gray-100 pt-1 font-semibold">
          <span>Total variable cost</span>
          <span className="tabular-nums">{formatMoney(totalVariableCostMinor, 'en')}</span>
        </div>
        <div className="flex justify-between">
          <span>Selling price</span>
          <span className="tabular-nums">{formatMoney(sellingPriceMinor, 'en')}</span>
        </div>
        <div className="flex justify-between border-t border-gray-100 pt-1 font-semibold">
          <span>Gross contribution</span>
          <span className="tabular-nums">{formatMoney(grossContributionMinor, 'en')}</span>
        </div>
        <div className="flex justify-between">
          <span>Gross margin</span>
          <span className="tabular-nums">{grossMarginPercent !== null ? `${grossMarginPercent.toFixed(1)}%` : '—'}</span>
        </div>
      </div>
      </Panel>

      <Panel>
      <h2 className="mb-2 text-sm font-semibold text-gray-500">Recommended selling price</h2>
      <div className="grid grid-cols-2 gap-3 text-sm">
        <label>
          <span className="mb-1 block font-medium">Target margin (%)</span>
          <input
            type="number"
            step="0.1"
            min="0"
            max="99.9"
            value={targetMarginPercent}
            onChange={(e) => setTargetMarginPercent(e.target.value)}
            className="w-full rounded border px-2 py-1"
          />
          <p className="mt-1 text-xs text-gray-600">
            Price = cost ÷ (1 − margin) ={' '}
            {recommendedPriceFromMarginMinor !== null ? formatMoney(Math.round(recommendedPriceFromMarginMinor), 'en') : '—'}
          </p>
        </label>
        <label>
          <span className="mb-1 block font-medium">Markup multiplier (optional)</span>
          <input
            type="number"
            step="0.01"
            min="0"
            value={markupMultiplier}
            onChange={(e) => setMarkupMultiplier(e.target.value)}
            className="w-full rounded border px-2 py-1"
          />
          <p className="mt-1 text-xs text-gray-600">
            Price = cost × multiplier ={' '}
            {recommendedPriceFromMarkupMinor !== null ? formatMoney(Math.round(recommendedPriceFromMarkupMinor), 'en') : '—'}
          </p>
        </label>
      </div>
      </Panel>
    </div>
  );
}
