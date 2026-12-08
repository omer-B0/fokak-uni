import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { adminApiGet, adminApiPost } from '../../lib/adminApiClient';
import { extractErrorMessage } from '../../lib/adminErrors';
import { formatMoney } from '../../lib/formatMoney';
import {
  Badge,
  Button,
  ErrorMessage,
  LoadingState,
  PageHeader,
  Panel,
  Table,
  Td,
  Th,
  Thead,
  Tr,
} from '../../components/admin/AdminUI';
import { useAdminToast } from '../../components/admin/Toast';

const UNITS = ['G', 'ML', 'PCS'] as const;
type Unit = (typeof UNITS)[number];

type Recipe = { id: string; productId: string; flavorVariantId: string | null; name: string };
type RecipeVersion = {
  id: string;
  versionNumber: number;
  batchName: string | null;
  batchYield: number;
  yieldUnit: Unit;
  isCurrent: boolean;
};
type RecipeIngredient = { id: string; supplyItemId: string; supplyItemName: string; quantity: number; unit: Unit };
type RecipeDetail = {
  recipe: Recipe;
  versions: RecipeVersion[];
  currentVersion: RecipeVersion | null;
  currentIngredients: RecipeIngredient[];
};
type CostLine = { supplyItemId: string; supplyItemName: string; quantity: number; unit: Unit; lineCostMinor: number };
type RecipeCost = { lines: CostLine[]; batchCostMinor: number; unitCostMinor: number };
type SupplyItem = { id: string; name: string; itemType: string };

type IngredientDraft = { supplyItemId: string; quantity: string; unit: Unit };

export default function RecipeDetailPage() {
  const { id } = useParams<{ id: string }>();
  const toast = useAdminToast();
  const [detail, setDetail] = useState<RecipeDetail | null>(null);
  const [cost, setCost] = useState<RecipeCost | null>(null);
  const [supplyItems, setSupplyItems] = useState<SupplyItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [batchName, setBatchName] = useState('');
  const [batchYield, setBatchYield] = useState('');
  const [yieldUnit, setYieldUnit] = useState<Unit>('PCS');
  const [ingredientDrafts, setIngredientDrafts] = useState<IngredientDraft[]>([
    { supplyItemId: '', quantity: '', unit: 'G' },
  ]);

  async function load() {
    if (!id) return;
    try {
      const [detailData, supplyItemsData] = await Promise.all([
        adminApiGet<RecipeDetail>(`/admin/recipes/${id}`),
        adminApiGet<{ items: SupplyItem[] }>('/admin/supply-items'),
      ]);
      setDetail(detailData);
      setSupplyItems(supplyItemsData.items);
      if (detailData.currentVersion) {
        const costData = await adminApiGet<RecipeCost>(
          `/admin/recipes/${id}/versions/${detailData.currentVersion.id}/cost`,
        );
        setCost(costData);
      } else {
        setCost(null);
      }
    } catch (err) {
      setError(extractErrorMessage(err, "Couldn't load this recipe."));
    }
  }

  useEffect(() => {
    load();
  }, [id]);

  function updateDraft(index: number, patch: Partial<IngredientDraft>) {
    setIngredientDrafts((prev) => prev.map((d, i) => (i === index ? { ...d, ...patch } : d)));
  }

  function addDraftRow() {
    setIngredientDrafts((prev) => [...prev, { supplyItemId: '', quantity: '', unit: 'G' }]);
  }

  function removeDraftRow(index: number) {
    setIngredientDrafts((prev) => prev.filter((_, i) => i !== index));
  }

  async function handleCreateVersion(event: React.FormEvent) {
    event.preventDefault();
    if (!id) return;
    setError(null);
    try {
      await adminApiPost(`/admin/recipes/${id}/versions`, {
        batchName: batchName || undefined,
        batchYield: Number(batchYield),
        yieldUnit,
        ingredients: ingredientDrafts
          .filter((d) => d.supplyItemId && d.quantity)
          .map((d) => ({ supplyItemId: d.supplyItemId, quantity: Number(d.quantity), unit: d.unit })),
      });
      setBatchName('');
      setBatchYield('');
      setIngredientDrafts([{ supplyItemId: '', quantity: '', unit: 'G' }]);
      await load();
      toast.success('New recipe version saved.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to create a new recipe version.'));
    }
  }

  if (error && !detail) {
    return <ErrorMessage>{error}</ErrorMessage>;
  }
  if (!detail) {
    return <LoadingState />;
  }

  return (
    <div className="max-w-3xl">
      <Link to="/admin/recipes" className="text-sm text-blue-600 hover:underline">
        ← Back to recipes
      </Link>
      <div className="mt-2">
        <PageHeader title={detail.recipe.name} />
      </div>

      {error && <div className="mb-4"><ErrorMessage>{error}</ErrorMessage></div>}

      <Panel className="mb-6">
        {detail.currentVersion ? (
          <>
            <h2 className="mb-2 text-sm font-semibold text-gray-500">
              Current version (v{detail.currentVersion.versionNumber}) — yields {detail.currentVersion.batchYield}{' '}
              {detail.currentVersion.yieldUnit}
            </h2>
            <Table>
              <Thead>
                <tr>
                  <Th>Ingredient</Th>
                  <Th align="right">Quantity</Th>
                  <Th align="right">Line cost</Th>
                </tr>
              </Thead>
              <tbody>
                {(cost?.lines ?? detail.currentIngredients.map((i) => ({ ...i, lineCostMinor: null }))).map((line, index) => (
                  <Tr key={index}>
                    <Td>{line.supplyItemName}</Td>
                    <Td align="right">
                      {line.quantity} {line.unit}
                    </Td>
                    <Td align="right">
                      {'lineCostMinor' in line && line.lineCostMinor !== null
                        ? formatMoney(Math.round(line.lineCostMinor), 'en')
                        : '—'}
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>

            {cost ? (
              <div className="mt-3 space-y-1 border-t border-gray-100 pt-3 text-sm">
                <div className="flex justify-between font-semibold">
                  <span>Batch cost</span>
                  <span className="tabular-nums">{formatMoney(cost.batchCostMinor, 'en')}</span>
                </div>
                <div className="flex justify-between">
                  <span>Unit cost (per {detail.currentVersion.yieldUnit === 'PCS' ? 'piece' : detail.currentVersion.yieldUnit})</span>
                  <span className="tabular-nums">{formatMoney(cost.unitCostMinor, 'en')}</span>
                </div>
              </div>
            ) : (
              <p className="mt-3 text-sm">
                <Badge tone="warning">Cost can't be computed yet — at least one ingredient has no price recorded.</Badge>
              </p>
            )}
          </>
        ) : (
          <p className="text-sm text-gray-500">No current version yet — add one below.</p>
        )}
      </Panel>

      <Panel className="mb-6">
        <h2 className="mb-2 text-sm font-semibold text-gray-500">
          All versions ({detail.versions.length}) — never overwritten, only superseded
        </h2>
        <ul className="space-y-1 text-sm text-gray-600">
          {detail.versions.map((v) => (
            <li key={v.id}>
              v{v.versionNumber} {v.batchName && `— ${v.batchName}`}{' '}
              {v.isCurrent && <Badge tone="info">current</Badge>}
            </li>
          ))}
        </ul>
      </Panel>

      <Panel>
        <h2 className="mb-2 text-sm font-semibold text-gray-500">Add a new version</h2>
        <form onSubmit={handleCreateVersion} className="space-y-3 text-sm">
          <div className="flex flex-wrap items-end gap-2">
            <label>
              <span className="mb-1 block font-medium">Batch name</span>
              <input value={batchName} onChange={(e) => setBatchName(e.target.value)} className="rounded border px-2 py-1" />
            </label>
            <label>
              <span className="mb-1 block font-medium">Batch yield</span>
              <input
                required
                type="number"
                min="0.01"
                step="0.01"
                value={batchYield}
                onChange={(e) => setBatchYield(e.target.value)}
                className="w-24 rounded border px-2 py-1"
              />
            </label>
            <label>
              <span className="mb-1 block font-medium">Yield unit</span>
              <select value={yieldUnit} onChange={(e) => setYieldUnit(e.target.value as Unit)} className="rounded border px-2 py-1">
                {UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="space-y-2">
            {ingredientDrafts.map((draft, index) => (
              <div key={index} className="flex flex-wrap items-end gap-2">
                <label>
                  <span className="mb-1 block text-xs font-medium">Ingredient</span>
                  <select
                    value={draft.supplyItemId}
                    onChange={(e) => updateDraft(index, { supplyItemId: e.target.value })}
                    className="w-56 rounded border px-2 py-1"
                  >
                    <option value="">Select…</option>
                    {supplyItems.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span className="mb-1 block text-xs font-medium">Quantity</span>
                  <input
                    type="number"
                    min="0.0001"
                    step="0.0001"
                    value={draft.quantity}
                    onChange={(e) => updateDraft(index, { quantity: e.target.value })}
                    className="w-24 rounded border px-2 py-1"
                  />
                </label>
                <label>
                  <span className="mb-1 block text-xs font-medium">Unit</span>
                  <select value={draft.unit} onChange={(e) => updateDraft(index, { unit: e.target.value as Unit })} className="rounded border px-2 py-1">
                    {UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </label>
                {ingredientDrafts.length > 1 && (
                  <Button variant="ghost" className="!text-xs" onClick={() => removeDraftRow(index)}>
                    Remove
                  </Button>
                )}
              </div>
            ))}
          </div>
          <Button type="button" variant="ghost" onClick={addDraftRow}>
            + Add ingredient
          </Button>

          <div>
            <Button type="submit">Save as new current version</Button>
          </div>
        </form>
      </Panel>
    </div>
  );
}
