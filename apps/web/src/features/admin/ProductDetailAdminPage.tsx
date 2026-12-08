import { useEffect, useState } from 'react';
import { SAUCE_ART_VALUES, type SauceArt } from '@fokak/shared';
import { Link, useParams } from 'react-router-dom';
import { adminApiDelete, adminApiGet, adminApiPatch, adminApiPost } from '../../lib/adminApiClient';
import { extractErrorMessage } from '../../lib/adminErrors';
import { formatMoney } from '../../lib/formatMoney';
import { Badge, Button, ErrorMessage, FieldButton, LoadingState, PageHeader, Panel } from '../../components/admin/AdminUI';
import { useConfirm } from '../../components/admin/ConfirmDialog';
import { useAdminToast } from '../../components/admin/Toast';

type AdminProduct = {
  id: string;
  nameEn: string;
  nameAr: string;
  slug: string;
  subtitleEn: string | null;
  subtitleAr: string | null;
  // The marketing TAGLINE, despite the column name (see apps/api/src/db/schema/catalog.ts).
  descriptionEn: string | null;
  descriptionAr: string | null;
  // The fuller "what is it" text. Ships empty; verified information only.
  detailsEn: string | null;
  imageUrl: string | null;
  labelEn: string | null;
  labelAr: string | null;
  imageIsCutout: boolean;
  detailsAr: string | null;
  status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
  isBoxEligible: boolean;
  // Build a Box: what one piece of this product adds to a box's price, in piastres (0 = nothing).
  boxSurchargeMinor: number;
  categoryId: string | null;
  // Sauces: which pot drawing the menu shows (an explicit field; it used to be keyed on the slug).
  sauceArt: SauceArt | null;
  // The explicit rule fields (apps/api/src/db/schema/catalog.ts). Rules used to key on slugs; slugs are now
  // web addresses only, so editing one can no longer switch a rule off.
  team: 'COOKIE' | 'BROWNIE' | 'BOTH' | null;
  defaultSauceRank: number | null;
};

type AdminCategory = { id: string; nameEn: string; nameAr: string; slug: string };

const SAUCE_ART_LABEL: Record<SauceArt, string> = {
  DARK_CHOCOLATE: 'Dark chocolate',
  MILK_CHOCOLATE: 'Milk chocolate',
  HAZELNUT: 'Hazelnut / Nutella',
  WHITE_CHOCOLATE: 'White chocolate',
  KINDER: 'Kinder (milk chocolate with a milky swirl)',
  SALTED_CARAMEL: 'Salted caramel (golden, with salt flakes)',
};

type AdminVariant = {
  id: string;
  nameEn: string;
  nameAr: string;
  slug: string;
  priceMinor: number;
  status: 'AVAILABLE' | 'SOLD_OUT';
  includedSauceCups: number;
  sortOrder: number;
};

type DeleteImpact = {
  orderLines: number;
  recipes: number;
  priceHistory: number;
  packagingItems: number;
  stockMovements: number;
  removesProductFromMenu: boolean;
};

// The confirmation text for deleting a variant, from what the delete would actually affect (GET delete-impact).
export function describeDeleteImpact(impact: DeleteImpact): string {
  const lines = ['This permanently removes this variant (size) from the product.'];
  if (impact.removesProductFromMenu) {
    lines.push('• It is the only priced variant, so the WHOLE PRODUCT will disappear from the menu until another variant has a price.');
  }
  lines.push('• Customers who already have it in their cart will see it as no longer available.');
  lines.push(
    impact.orderLines > 0
      ? `• ${impact.orderLines} past order line(s) name it. They keep their own copy of the name and price; nothing about those orders changes.`
      : '• No past orders name it.',
  );
  if (impact.priceHistory > 0) lines.push(`• Its price history (${impact.priceHistory} record(s)) is deleted with it.`);
  if (impact.packagingItems > 0) lines.push(`• ${impact.packagingItems} packaging line(s) in its costing are deleted with it.`);
  if (impact.recipes > 0) lines.push(`• ${impact.recipes} recipe(s) are kept but no longer linked to anything sold.`);
  if (impact.stockMovements > 0) lines.push(`• ${impact.stockMovements} stock record(s) stay in the stock ledger, pointing at an item that no longer exists.`);
  lines.push('This cannot be undone. To stop selling it for now, use "Mark sold out" instead. To change its name or price, use "Edit".');
  return lines.join('\n');
}

type ProductMargin = {
  hasRecipe: boolean;
  sellingPriceMinor: number;
  ingredientCostMinor: number | null;
  packagingCostMinor: number;
  totalCostMinor: number | null;
  grossProfitMinor: number | null;
  grossMarginBps: number | null;
};

export default function ProductDetailAdminPage() {
  const { id } = useParams<{ id: string }>();
  const confirm = useConfirm();
  const toast = useAdminToast();
  const [product, setProduct] = useState<AdminProduct | null>(null);
  const [variants, setVariants] = useState<AdminVariant[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [categories, setCategories] = useState<AdminCategory[]>([]);

  const [variantNameEn, setVariantNameEn] = useState('');
  const [variantNameAr, setVariantNameAr] = useState('');
  const [variantSlug, setVariantSlug] = useState('');
  const [variantPrice, setVariantPrice] = useState('');
  const [variantSauceCups, setVariantSauceCups] = useState('0');
  const [marginByVariant, setMarginByVariant] = useState<Record<string, ProductMargin>>({});
  const [editingVariantId, setEditingVariantId] = useState<string | null>(null);

  async function load() {
    if (!id) return;
    try {
      const data = await adminApiGet<{ product: AdminProduct; variants: AdminVariant[] }>(
        `/admin/products/${id}`,
      );
      setProduct(data.product);
      setVariants(data.variants);
    } catch {
      setError("Couldn't load this product.");
    }
    // For the Category control. Supplementary: if it fails, the control shows only the current value.
    adminApiGet<{ items: AdminCategory[] }>('/admin/categories')
      .then((data) => setCategories(Array.isArray(data?.items) ? data.items : []))
      .catch(() => {});
  }

  useEffect(() => {
    load();
  }, [id]);

  async function updateField(field: keyof AdminProduct, value: unknown) {
    if (!id) return;
    try {
      const updated = await adminApiPatch<AdminProduct>(`/admin/products/${id}`, { [field]: value });
      setProduct(updated);
      toast.success('Saved.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Update failed.'));
    }
  }

  // Tagline and details: blank means "nothing" (saved as null, which the storefront hides), and an unchanged
  // value sends no request and shows no "Saved." toast.
  function saveText(
    field: 'descriptionEn' | 'descriptionAr' | 'detailsEn' | 'detailsAr' | 'labelEn' | 'labelAr' | 'imageUrl',
    raw: string,
  ) {
    const next = raw.trim() === '' ? null : raw.trim();
    if (next === (product?.[field] ?? null)) return;
    return updateField(field, next);
  }

  async function toggleSoldOut(variant: AdminVariant) {
    try {
      const nextStatus = variant.status === 'AVAILABLE' ? 'SOLD_OUT' : 'AVAILABLE';
      const updated = await adminApiPatch<AdminVariant>(`/admin/variants/${variant.id}/status`, {
        status: nextStatus,
      });
      setVariants((prev) => prev.map((v) => (v.id === updated.id ? updated : v)));
      toast.success(nextStatus === 'SOLD_OUT' ? 'Marked sold out.' : 'Marked available.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Sold-out toggle failed.'));
    }
  }

  async function handleAddVariant(event: React.FormEvent) {
    event.preventDefault();
    if (!id) return;
    setError(null);
    try {
      await adminApiPost(`/admin/products/${id}/variants`, {
        nameEn: variantNameEn,
        nameAr: variantNameAr,
        slug: variantSlug,
        priceMinor: Math.round(Number(variantPrice) * 100),
        includedSauceCups: Number(variantSauceCups) || 0,
      });
      setVariantNameEn('');
      setVariantNameAr('');
      setVariantSlug('');
      setVariantPrice('');
      setVariantSauceCups('0');
      await load();
      toast.success('Variant added.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to add variant — check the slug is unique for this product.'));
    }
  }

  async function saveSauceCups(variant: AdminVariant, raw: string) {
    const cups = Math.max(0, Math.min(6, Math.round(Number(raw) || 0)));
    if (cups === variant.includedSauceCups) return;
    try {
      const updated = await adminApiPatch<AdminVariant>(`/admin/variants/${variant.id}`, { includedSauceCups: cups });
      setVariants((prev) => prev.map((v) => (v.id === updated.id ? updated : v)));
      toast.success('Saved.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Update failed.'));
    }
  }

  async function loadMargin(variantId: string) {
    try {
      const margin = await adminApiGet<ProductMargin>(`/admin/products/variants/${variantId}/margin`);
      setMarginByVariant((prev) => ({ ...prev, [variantId]: margin }));
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load margin — is the recipe fully priced?'));
    }
  }

  async function handleSaveVariant(variant: AdminVariant, form: HTMLFormElement) {
    const data = new FormData(form);
    const nameEn = String(data.get('nameEn') ?? '').trim();
    const nameAr = String(data.get('nameAr') ?? '').trim();
    const priceMinor = Math.round(Number(data.get('price')) * 100);
    const sortOrder = Math.round(Number(data.get('sortOrder')) || 0);
    if (!nameEn || !nameAr) return setError('Both names are required.');
    if (!Number.isFinite(priceMinor) || priceMinor <= 0) return setError('Price must be more than 0.');
    // Only what changed is sent, so an unchanged price does not add a price-history record.
    const changes: Partial<AdminVariant> = {};
    if (nameEn !== variant.nameEn) changes.nameEn = nameEn;
    if (nameAr !== variant.nameAr) changes.nameAr = nameAr;
    if (priceMinor !== variant.priceMinor) changes.priceMinor = priceMinor;
    if (sortOrder !== variant.sortOrder) changes.sortOrder = sortOrder;
    if (Object.keys(changes).length === 0) return setEditingVariantId(null);
    try {
      const updated = await adminApiPatch<AdminVariant>(`/admin/variants/${variant.id}`, changes);
      setVariants((prev) => prev.map((v) => (v.id === updated.id ? updated : v)).sort((a, b) => a.sortOrder - b.sortOrder));
      setEditingVariantId(null);
      setError(null);
      toast.success('Variant saved.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Saving the variant failed.'));
    }
  }

  async function handleDeleteVariant(variant: AdminVariant) {
    let impact: DeleteImpact;
    try {
      impact = await adminApiGet<DeleteImpact>(`/admin/variants/${variant.id}/delete-impact`);
    } catch (err) {
      // Without the impact the confirmation could not say what the delete affects, so do not offer it.
      return setError(extractErrorMessage(err, "Couldn't check what deleting this variant would affect, so it was not deleted."));
    }
    const ok = await confirm({
      title: `Delete the variant "${variant.nameEn}"?`,
      description: describeDeleteImpact(impact),
      confirmLabel: 'Delete variant permanently',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await adminApiDelete(`/admin/variants/${variant.id}`);
      await load();
      toast.success('Variant deleted.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to delete variant.'));
    }
  }

  if (error && !product) {
    return <ErrorMessage>{error}</ErrorMessage>;
  }
  if (!product) {
    return <LoadingState />;
  }

  return (
    <div className="max-w-2xl">
      <Link to="/admin/products" className="text-sm text-blue-600 hover:underline">
        ← Back to products
      </Link>
      <div className="mt-2">
        <PageHeader title={product.nameEn} actions={<Badge tone={product.status === 'ACTIVE' ? 'success' : product.status === 'ARCHIVED' ? 'danger' : 'neutral'}>{product.status}</Badge>} />
      </div>

      <Panel className="mb-6">
        <div className="space-y-3 text-sm">
          <label className="block">
            <span className="mb-1 block font-medium">Name (EN)</span>
            <input
              defaultValue={product.nameEn}
              onBlur={(event) => updateField('nameEn', event.target.value)}
              className="w-full rounded border px-2 py-1"
            />
          </label>
          <label className="block">
            <span className="mb-1 block font-medium">Name (AR)</span>
            <input
              defaultValue={product.nameAr}
              onBlur={(event) => updateField('nameAr', event.target.value)}
              className="w-full rounded border px-2 py-1"
            />
          </label>
          <label className="block">
            <span className="mb-1 block font-medium">Subtitle (EN)</span>
            <input
              defaultValue={product.subtitleEn ?? ''}
              onBlur={(event) => updateField('subtitleEn', event.target.value || null)}
              placeholder="e.g. Classic Chocolate Chip"
              className="w-full rounded border px-2 py-1"
            />
          </label>
          <label className="block">
            <span className="mb-1 block font-medium">Subtitle (AR)</span>
            <input
              defaultValue={product.subtitleAr ?? ''}
              onBlur={(event) => updateField('subtitleAr', event.target.value || null)}
              className="w-full rounded border px-2 py-1"
            />
          </label>
          <label className="block">
            <span className="mb-1 block font-medium">Tagline (EN)</span>
            <input
              defaultValue={product.descriptionEn ?? ''}
              onBlur={(event) => saveText('descriptionEn', event.target.value)}
              className="w-full rounded border px-2 py-1"
            />
          </label>
          <label className="block">
            <span className="mb-1 block font-medium">Tagline (AR)</span>
            <input
              dir="rtl"
              defaultValue={product.descriptionAr ?? ''}
              onBlur={(event) => saveText('descriptionAr', event.target.value)}
              className="w-full rounded border px-2 py-1"
            />
          </label>
          {/* THE PHOTO. This page had no field for it at all until 2026-09-27, while the API had
              stored the column since Phase 1 — so the owner was told three times to "set the image
              URL in the admin" against a form that could not do it, and the failed saves were read
              as the API refusing writes. Two bugs, not one: the API's own validator also required
              an ABSOLUTE url and would have rejected every relative path the site actually uses. */}
          <label className="block">
            <span className="mb-1 block font-medium">Image URL</span>
            <input
              defaultValue={product.imageUrl ?? ''}
              onBlur={(event) => saveText('imageUrl', event.target.value)}
              placeholder="/products/cookie.webp"
              className="w-full rounded border px-2 py-1"
            />
            <span className="mt-1 block text-xs text-gray-500">
              The product&rsquo;s photo on the menu. Either a path to a file the site already has —
              <code> /products/cookie.webp</code> — or a full <code>https://</code> address for a
              photo hosted elsewhere. Leave it empty and the tile shows the branded placeholder.
              There is no upload: the file has to exist first.
            </span>
          </label>
          {product.imageUrl && (
            <div className="rounded border border-gray-200 bg-gray-50 p-2">
              <span className="mb-1 block text-xs font-medium text-gray-600">What is saved now</span>
              {/* Shows what the storefront will show. A broken path is visible here rather than
                  discovered on the live menu. */}
              <img
                src={product.imageUrl}
                alt=""
                className="h-28 w-28 object-contain"
                onError={(event) => {
                  event.currentTarget.style.display = 'none';
                  event.currentTarget.insertAdjacentHTML(
                    'afterend',
                    '<p class="text-xs font-medium text-red-700">This address did not load. Check the path.</p>',
                  );
                }}
              />
            </div>
          )}
          <label className="block">
            <span className="mb-1 block font-medium">Corner label (EN)</span>
            <input
              maxLength={40}
              defaultValue={product.labelEn ?? ''}
              onBlur={(event) => saveText('labelEn', event.target.value)}
              className="w-full rounded border px-2 py-1"
            />
            <span className="mt-1 block text-xs text-gray-500">
              A short tag in the corner of this product&rsquo;s card on the menu, like THE CLASSIC. Two or three
              words. It is a personality tag, not the flavour — the flavour is the Subtitle. Leave it empty and
              no corner is drawn.
            </span>
          </label>
          <label className="block">
            <span className="mb-1 block font-medium">Corner label (AR)</span>
            <input
              dir="rtl"
              maxLength={40}
              defaultValue={product.labelAr ?? ''}
              onBlur={(event) => saveText('labelAr', event.target.value)}
              className="w-full rounded border px-2 py-1"
            />
          </label>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              checked={product.imageIsCutout}
              onChange={(event) => updateField('imageIsCutout', event.target.checked)}
              className="mt-1"
            />
            <span>
              <span className="block font-medium">The image is a cut-out</span>
              <span className="mt-1 block text-xs text-gray-500">
                Tick this only if the photo has a fully transparent background — the product on its own, with no
                white or coloured rectangle behind it. When ticked, the product on its own rises out of its card when
                someone points at it on the menu. When not, the whole photo lifts out of its frame instead, backdrop
                and all. Tick it for a photo that is not a cut-out and its background will hang outside the card.
              </span>
            </span>
          </label>
          <p
            role="note"
            className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900"
          >
            Only verified information: no ingredients, allergens or chef specs until verified.
          </p>
          <label className="block">
            <span className="mb-1 block font-medium">Details (EN)</span>
            <textarea
              rows={5}
              maxLength={2000}
              defaultValue={product.detailsEn ?? ''}
              onBlur={(event) => saveText('detailsEn', event.target.value)}
              className="w-full rounded border px-2 py-1"
            />
          </label>
          <label className="block">
            <span className="mb-1 block font-medium">Details (AR)</span>
            <textarea
              dir="rtl"
              rows={5}
              maxLength={2000}
              defaultValue={product.detailsAr ?? ''}
              onBlur={(event) => saveText('detailsAr', event.target.value)}
              className="w-full rounded border px-2 py-1"
            />
          </label>
          <label className="block">
            <span className="mb-1 block font-medium">Category</span>
            <select
              value={product.categoryId ?? ''}
              onChange={(event) => updateField('categoryId', event.target.value || null)}
              className="rounded border px-2 py-1"
            >
              <option value="">No category (not shown in any menu section)</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.nameEn}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-xs text-gray-500">
              Which menu section this product is in. It also decides its colour, its team (unless set below), and — for
              Sauces — that it can be chosen as a free sauce. A product with no category shows in no section.
            </span>
          </label>
          <label className="block">
            <span className="mb-1 block font-medium">Status</span>
            <select
              value={product.status}
              onChange={(event) => updateField('status', event.target.value)}
              className="rounded border px-2 py-1"
            >
              <option value="DRAFT">DRAFT</option>
              <option value="ACTIVE">ACTIVE</option>
              <option value="ARCHIVED">ARCHIVED</option>
            </select>
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={product.isBoxEligible}
              onChange={(event) => updateField('isBoxEligible', event.target.checked)}
            />
            <span className="font-medium">Box eligible</span>
          </label>
          <label className="block">
            <span className="mb-1 block font-medium">Box surcharge (EGP)</span>
            <input
              type="number"
              min={0}
              step="0.01"
              // Keyed on the saved value so a successful save re-seeds the field with what the server stored.
              key={product.boxSurchargeMinor}
              defaultValue={(product.boxSurchargeMinor / 100).toFixed(2)}
              onBlur={(event) => {
                const minor = Math.max(0, Math.round(Number(event.target.value || 0) * 100));
                if (Number.isFinite(minor) && minor !== product.boxSurchargeMinor) updateField('boxSurchargeMinor', minor);
              }}
              className="w-28 rounded border px-2 py-1"
            />
            <span className="mt-1 block text-xs text-gray-500">
              Build a Box only. What ONE piece of this product adds to a box's price, on top of the box size's own price. 0
              means it costs nothing extra. It does not change the price of this product bought on its own. The builder
              shows it on the choice (e.g. "+10 EGP").
            </span>
          </label>
          <p className="text-xs text-gray-500">
            Web address (slug): <code>/products/{product.slug}</code>. Only the page's address; no rule depends on it.
          </p>
          <label className="block">
            <span className="mb-1 block font-medium">Team</span>
            <select
              value={product.team ?? ''}
              onChange={(event) => updateField('team', event.target.value || null)}
              className="rounded border px-2 py-1"
            >
              <option value="">Same as its category</option>
              <option value="COOKIE">Team Cookie</option>
              <option value="BROWNIE">Team Brownie</option>
              <option value="BOTH">Both teams</option>
            </select>
            <span className="mt-1 block text-xs text-gray-500">
              Which side of the Team Cookie vs Team Brownie score this product counts for. Leave it on "Same as its
              category" unless this product is an exception (Zay Ma Teegy counts for both).
            </span>
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={product.defaultSauceRank !== null}
                onChange={(event) => updateField('defaultSauceRank', event.target.checked ? 1 : null)}
              />
              <span className="font-medium">Default sauce</span>
            </label>
            {product.defaultSauceRank !== null && (
              <label className="flex items-center gap-2">
                <span>Order</span>
                <input
                  type="number"
                  min={1}
                  max={99}
                  defaultValue={product.defaultSauceRank}
                  key={product.defaultSauceRank}
                  onBlur={(event) => {
                    const rank = Math.max(1, Math.round(Number(event.target.value) || 1));
                    if (rank !== product.defaultSauceRank) updateField('defaultSauceRank', rank);
                  }}
                  className="w-16 rounded border px-2 py-1"
                />
              </label>
            )}
            <label className="flex w-full items-center gap-2">
              <span className="font-medium">Pot drawing</span>
              <select
                value={product.sauceArt ?? ''}
                onChange={(event) => updateField('sauceArt', event.target.value || null)}
                className="rounded border px-2 py-1"
              >
                <option value="">Not set</option>
                {SAUCE_ART_VALUES.map((art) => (
                  <option key={art} value={art}>
                    {SAUCE_ART_LABEL[art]}
                  </option>
                ))}
              </select>
            </label>
            <span className="block w-full text-xs text-gray-500">
              Sauces only. <strong>Pot drawing</strong> is the sauce drawn on the menu; set it on every sauce, so the
              drawing never depends on the product's name or web address. A default sauce is pre-selected in the free-sauce picker: order 1 fills the first cup, 2 the
              second, and so on.
            </span>
          </div>
        </div>
      </Panel>

      {error && <div className="mb-4"><ErrorMessage>{error}</ErrorMessage></div>}

      <Panel className="mb-6">
        <h2 className="mb-2 text-sm font-semibold text-gray-500">Flavor variants</h2>
        <ul className="space-y-2 text-sm">
          {variants.map((variant) => {
            const margin = marginByVariant[variant.id];
            return (
              <li key={variant.id} className="rounded-md border border-gray-100 p-2">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2">
                    {variant.nameEn} / <span dir="rtl">{variant.nameAr}</span> — {formatMoney(variant.priceMinor, 'en')}
                    {variant.priceMinor === 0 && <Badge tone="warning">No price: hidden</Badge>}
                    {variant.status === 'SOLD_OUT' && <Badge tone="warning">Sold out</Badge>}
                  </span>
                  <span className="flex gap-2">
                    <Button
                      variant="secondary"
                      className="!px-2 !py-1 !text-xs"
                      onClick={() => setEditingVariantId(editingVariantId === variant.id ? null : variant.id)}
                    >
                      {editingVariantId === variant.id ? 'Cancel' : 'Edit'}
                    </Button>
                    <Button variant="secondary" className="!px-2 !py-1 !text-xs" onClick={() => loadMargin(variant.id)}>
                      {margin ? 'Refresh margin' : 'Show cost/margin'}
                    </Button>
                    <Button variant="secondary" className="!px-2 !py-1 !text-xs" onClick={() => toggleSoldOut(variant)}>
                      {variant.status === 'AVAILABLE' ? 'Mark sold out' : 'Mark available'}
                    </Button>
                    <Button variant="danger" className="!px-2 !py-1 !text-xs" onClick={() => handleDeleteVariant(variant)}>
                      Delete
                    </Button>
                  </span>
                </div>
                {editingVariantId === variant.id && (
                  <form
                    aria-label={`Edit ${variant.nameEn}`}
                    className="mt-2 flex flex-wrap items-end gap-2 rounded bg-gray-50 p-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void handleSaveVariant(variant, event.currentTarget);
                    }}
                  >
                    <label>
                      <span className="mb-1 block text-xs font-medium">Variant name (EN)</span>
                      <input name="nameEn" required defaultValue={variant.nameEn} className="w-28 rounded border px-2 py-1" />
                    </label>
                    <label>
                      <span className="mb-1 block text-xs font-medium">Variant name (AR)</span>
                      <input name="nameAr" required dir="rtl" defaultValue={variant.nameAr} className="w-28 rounded border px-2 py-1" />
                    </label>
                    <label>
                      <span className="mb-1 block text-xs font-medium">Price (EGP)</span>
                      <input
                        name="price"
                        required
                        type="number"
                        step="0.01"
                        min="0.01"
                        defaultValue={variant.priceMinor > 0 ? (variant.priceMinor / 100).toFixed(2) : ''}
                        className="w-24 rounded border px-2 py-1"
                      />
                    </label>
                    <label>
                      <span className="mb-1 block text-xs font-medium">Display order</span>
                      <input name="sortOrder" type="number" defaultValue={variant.sortOrder} className="w-16 rounded border px-2 py-1" />
                    </label>
                    <FieldButton type="submit">Save variant</FieldButton>
                    <span className="w-full text-xs text-gray-500">
                      The variant name is the SIZE or option shown under the product (e.g. "250g"), not the product's name.
                      Lower display order shows first.
                    </span>
                  </form>
                )}
                <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-gray-600">
                  <span>
                    Slug: <code>{variant.slug}</code>
                  </span>
                  <label className="flex items-center gap-1">
                    Free sauce cups
                    <input
                      type="number"
                      min={0}
                      max={6}
                      defaultValue={variant.includedSauceCups}
                      key={`${variant.id}-${variant.includedSauceCups}`}
                      onBlur={(event) => saveSauceCups(variant, event.target.value)}
                      className="w-14 rounded border px-1 py-0.5"
                    />
                  </label>
                </div>
                {margin && (
                  <div className="mt-2 rounded bg-gray-50 p-2 text-xs">
                    {margin.hasRecipe ? (
                      <>
                        <div>Ingredient cost: {formatMoney(margin.ingredientCostMinor ?? 0, 'en')}</div>
                        <div>Packaging cost: {formatMoney(margin.packagingCostMinor, 'en')}</div>
                        <div>Total cost: {formatMoney(margin.totalCostMinor ?? 0, 'en')}</div>
                        <div>Gross profit: {formatMoney(margin.grossProfitMinor ?? 0, 'en')}</div>
                        <div>
                          Gross margin:{' '}
                          {margin.grossMarginBps !== null ? `${(margin.grossMarginBps / 100).toFixed(1)}%` : '—'}
                        </div>
                      </>
                    ) : (
                      <span className="text-gray-500">No recipe attached to this variant yet.</span>
                    )}
                  </div>
                )}
              </li>
            );
          })}
          {variants.length === 0 && <li className="text-gray-500">No variants yet.</li>}
        </ul>
      </Panel>

      <Panel>
        <h3 className="mb-2 text-sm font-semibold text-gray-500">Add a variant</h3>
        <form onSubmit={handleAddVariant} className="flex flex-wrap items-end gap-2 text-sm">
          <label>
            <span className="mb-1 block font-medium">Name (EN)</span>
            <input
              required
              value={variantNameEn}
              onChange={(event) => setVariantNameEn(event.target.value)}
              className="rounded border px-2 py-1"
            />
          </label>
          <label>
            <span className="mb-1 block font-medium">Name (AR)</span>
            <input
              required
              value={variantNameAr}
              onChange={(event) => setVariantNameAr(event.target.value)}
              className="rounded border px-2 py-1"
            />
          </label>
          <label>
            <span className="mb-1 block font-medium">Slug</span>
            <input
              required
              value={variantSlug}
              onChange={(event) => setVariantSlug(event.target.value)}
              className="rounded border px-2 py-1"
            />
          </label>
          <label>
            <span className="mb-1 block font-medium">Price (EGP)</span>
            <input
              required
              type="number"
              step="0.01"
              min="0"
              value={variantPrice}
              onChange={(event) => setVariantPrice(event.target.value)}
              className="w-24 rounded border px-2 py-1"
            />
          </label>
          <label>
            <span className="mb-1 block font-medium">Free sauce cups</span>
            <input
              type="number"
              min="0"
              max="6"
              value={variantSauceCups}
              onChange={(event) => setVariantSauceCups(event.target.value)}
              className="w-20 rounded border px-2 py-1"
            />
          </label>
          <FieldButton type="submit">Add variant</FieldButton>
        </form>
      </Panel>
    </div>
  );
}
