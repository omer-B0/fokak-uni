import { useEffect, useState } from 'react';
import { adminApiGet, adminApiPost } from '../../lib/adminApiClient';
import { extractErrorMessage } from '../../lib/adminErrors';
import { formatMoney } from '../../lib/formatMoney';
import { Button, ErrorMessage, FieldButton, LoadingState, PageHeader, Panel } from '../../components/admin/AdminUI';
import { useAdminToast } from '../../components/admin/Toast';
import { formatDate } from '../../lib/formatDate';

const ITEM_TYPES = ['INGREDIENT', 'PACKAGING', 'CONSUMABLE'] as const;
type ItemType = (typeof ITEM_TYPES)[number];
const UNITS = ['G', 'ML', 'PCS'] as const;
type Unit = (typeof UNITS)[number];

type SupplyItem = {
  id: string;
  itemCode: string | null;
  name: string;
  brand: string | null;
  itemType: ItemType;
  baseUnit: Unit;
  isActive: boolean;
};

type PriceEntry = {
  id: string;
  packQuantity: number;
  packUnit: Unit;
  packPriceMinor: number;
  effectiveFrom: string;
};

export default function IngredientsPage() {
  const toast = useAdminToast();
  const [items, setItems] = useState<SupplyItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState<ItemType | ''>('');

  const [name, setName] = useState('');
  const [itemCode, setItemCode] = useState('');
  const [itemType, setItemType] = useState<ItemType>('INGREDIENT');
  const [baseUnit, setBaseUnit] = useState<Unit>('G');

  const [priceHistoryByItem, setPriceHistoryByItem] = useState<Record<string, PriceEntry[]>>({});
  const [priceDrafts, setPriceDrafts] = useState<Record<string, { packQuantity: string; packUnit: Unit; packPrice: string }>>({});

  async function load() {
    try {
      const params = new URLSearchParams();
      if (typeFilter) params.set('itemType', typeFilter);
      const query = params.toString();
      const data = await adminApiGet<{ items: SupplyItem[] }>(`/admin/supply-items${query ? `?${query}` : ''}`);
      setItems(data.items);
    } catch {
      setError("Couldn't load ingredients.");
    }
  }

  useEffect(() => {
    load();
  }, [typeFilter]);

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await adminApiPost('/admin/supply-items', {
        name,
        itemCode: itemCode || undefined,
        itemType,
        baseUnit,
      });
      setName('');
      setItemCode('');
      await load();
      toast.success('Ingredient added.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to add ingredient — item code must be unique if given.'));
    }
  }

  async function loadPriceHistory(itemId: string) {
    try {
      const data = await adminApiGet<{ items: PriceEntry[] }>(`/admin/supply-items/${itemId}/price-history`);
      setPriceHistoryByItem((prev) => ({ ...prev, [itemId]: data.items }));
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load price history.'));
    }
  }

  function draftFor(itemId: string, baseUnitForItem: Unit) {
    return priceDrafts[itemId] ?? { packQuantity: '', packUnit: baseUnitForItem, packPrice: '' };
  }

  async function handleRecordPrice(itemId: string) {
    const draft = draftFor(itemId, 'G');
    setError(null);
    try {
      await adminApiPost(`/admin/supply-items/${itemId}/price-history`, {
        packQuantity: Number(draft.packQuantity),
        packUnit: draft.packUnit,
        packPriceMinor: Math.round(Number(draft.packPrice) * 100),
      });
      setPriceDrafts((prev) => ({ ...prev, [itemId]: { packQuantity: '', packUnit: draft.packUnit, packPrice: '' } }));
      await loadPriceHistory(itemId);
      toast.success('New price recorded.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to record a new price.'));
    }
  }

  return (
    <div>
      <PageHeader title="Ingredients & Supplies" />

      <Panel className="mb-6">
        <form onSubmit={handleCreate} className="flex flex-wrap items-end gap-2 text-sm">
          <label>
            <span className="mb-1 block font-medium">Name</span>
            <input required value={name} onChange={(e) => setName(e.target.value)} className="rounded border px-2 py-1" />
          </label>
          <label>
            <span className="mb-1 block font-medium">Item code (optional)</span>
            <input value={itemCode} onChange={(e) => setItemCode(e.target.value)} className="rounded border px-2 py-1" />
          </label>
          <label>
            <span className="mb-1 block font-medium">Type</span>
            <select value={itemType} onChange={(e) => setItemType(e.target.value as ItemType)} className="rounded border px-2 py-1">
              {ITEM_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="mb-1 block font-medium">Base unit</span>
            <select value={baseUnit} onChange={(e) => setBaseUnit(e.target.value as Unit)} className="rounded border px-2 py-1">
              {UNITS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </label>
          <FieldButton type="submit">Add item</FieldButton>
        </form>
      </Panel>

      <label className="mb-4 inline-block text-sm">
        <span className="mr-2 font-medium text-gray-700">Filter by type</span>
        <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as ItemType | '')} className="rounded border px-2 py-1">
          <option value="">All</option>
          {ITEM_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </label>

      {error && <div className="mb-4"><ErrorMessage>{error}</ErrorMessage></div>}
      {items === null && !error && <LoadingState />}

      {items && (
        <div className="space-y-3">
          {items.map((item) => {
            const history = priceHistoryByItem[item.id];
            const draft = draftFor(item.id, item.baseUnit);
            return (
              <Panel key={item.id}>
                <div className="flex items-center justify-between">
                  <span className="font-medium">
                    {item.name} <span className="text-xs text-gray-500">({item.itemType} · {item.baseUnit})</span>
                  </span>
                  <Button variant="secondary" className="!px-2 !py-1 !text-xs" onClick={() => loadPriceHistory(item.id)}>
                    {history ? 'Refresh price history' : 'Show price history'}
                  </Button>
                </div>

                {history && (
                  <ul className="mt-2 space-y-1 text-xs text-gray-600">
                    {history.map((entry) => (
                      <li key={entry.id}>
                        {formatMoney(entry.packPriceMinor, 'en')} / {entry.packQuantity} {entry.packUnit} — effective{' '}
                        {formatDate(entry.effectiveFrom)}
                      </li>
                    ))}
                    {history.length === 0 && <li>No price recorded yet.</li>}
                  </ul>
                )}

                <div className="mt-3 flex flex-wrap items-end gap-2">
                  <label>
                    <span className="mb-1 block text-xs font-medium">Pack qty</span>
                    <input
                      type="number"
                      step="0.0001"
                      min="0"
                      value={draft.packQuantity}
                      onChange={(e) =>
                        setPriceDrafts((prev) => ({ ...prev, [item.id]: { ...draft, packQuantity: e.target.value } }))
                      }
                      className="w-24 rounded border px-2 py-1 text-xs"
                    />
                  </label>
                  <label>
                    <span className="mb-1 block text-xs font-medium">Pack unit</span>
                    <select
                      value={draft.packUnit}
                      onChange={(e) =>
                        setPriceDrafts((prev) => ({ ...prev, [item.id]: { ...draft, packUnit: e.target.value as Unit } }))
                      }
                      className="rounded border px-2 py-1 text-xs"
                    >
                      {UNITS.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span className="mb-1 block text-xs font-medium">Pack price (EGP)</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={draft.packPrice}
                      onChange={(e) => setPriceDrafts((prev) => ({ ...prev, [item.id]: { ...draft, packPrice: e.target.value } }))}
                      className="w-24 rounded border px-2 py-1 text-xs"
                    />
                  </label>
                  <Button
                    variant="secondary"
                    className="!px-2 !py-1 !text-xs"
                    disabled={!draft.packQuantity || !draft.packPrice}
                    onClick={() => handleRecordPrice(item.id)}
                  >
                    Record new price
                  </Button>
                </div>
              </Panel>
            );
          })}
          {items.length === 0 && (
            <Panel>
              <p className="text-center text-sm text-gray-400">No ingredients yet.</p>
            </Panel>
          )}
        </div>
      )}
    </div>
  );
}
