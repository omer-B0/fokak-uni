import { useEffect, useState } from 'react';
import { adminApiGet, adminApiPost } from '../../lib/adminApiClient';
import { extractErrorMessage } from '../../lib/adminErrors';
import {
  Badge,
  FieldButton,
  ErrorMessage,
  LoadingState,
  PageHeader,
  Panel,
  Table,
  TableEmptyRow,
  Td,
  Th,
  Thead,
  Tr,
} from '../../components/admin/AdminUI';
import { useAdminToast } from '../../components/admin/Toast';
import { formatDateTime } from '../../lib/formatDate';

type Location = { id: string; name: string; type: 'KITCHEN' | 'BOOTH' | 'WAREHOUSE' };
type SupplyItem = { id: string; name: string };
type AdminProduct = { id: string; nameEn: string };
type AdminVariant = { id: string; nameEn: string };
type StockableType = 'SUPPLY_ITEM' | 'FLAVOR_VARIANT';
type StockLevel = { stockableType: StockableType; stockableId: string; name: string; quantityOnHand: number };
type Movement = {
  id: string;
  stockableType: StockableType;
  stockableId: string;
  quantityDelta: number;
  movementType: string;
  occurredAt: string;
  notes: string | null;
};

// A stockable picker shared by the adjustment/transfer/waste forms — pick a
// type, then either a supply item or a product -> variant.
function StockablePicker({
  supplyItems,
  products,
  stockableType,
  onStockableTypeChange,
  stockableId,
  onStockableIdChange,
}: {
  supplyItems: SupplyItem[];
  products: AdminProduct[];
  stockableType: StockableType;
  onStockableTypeChange: (t: StockableType) => void;
  stockableId: string;
  onStockableIdChange: (id: string) => void;
}) {
  const [productId, setProductId] = useState('');
  const [variants, setVariants] = useState<AdminVariant[]>([]);

  useEffect(() => {
    if (stockableType !== 'FLAVOR_VARIANT' || !productId) return;
    adminApiGet<{ variants: AdminVariant[] }>(`/admin/products/${productId}`).then((data) => {
      setVariants(data.variants);
      if (data.variants[0]) onStockableIdChange(data.variants[0].id);
    });
  }, [stockableType, productId]);

  return (
    <>
      <label>
        <span className="mb-1 block text-xs font-medium">Type</span>
        <select
          value={stockableType}
          onChange={(e) => onStockableTypeChange(e.target.value as StockableType)}
          className="rounded border px-2 py-1"
        >
          <option value="SUPPLY_ITEM">Ingredient / supply</option>
          <option value="FLAVOR_VARIANT">Finished product</option>
        </select>
      </label>
      {stockableType === 'SUPPLY_ITEM' ? (
        <label>
          <span className="mb-1 block text-xs font-medium">Item</span>
          <select value={stockableId} onChange={(e) => onStockableIdChange(e.target.value)} className="w-48 rounded border px-2 py-1">
            <option value="">Select…</option>
            {supplyItems.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <>
          <label>
            <span className="mb-1 block text-xs font-medium">Product</span>
            <select value={productId} onChange={(e) => setProductId(e.target.value)} className="w-40 rounded border px-2 py-1">
              <option value="">Select…</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nameEn}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="mb-1 block text-xs font-medium">Variant</span>
            <select value={stockableId} onChange={(e) => onStockableIdChange(e.target.value)} className="w-40 rounded border px-2 py-1">
              <option value="">Select…</option>
              {variants.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.nameEn}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
    </>
  );
}

export default function InventoryPage() {
  const toast = useAdminToast();
  const [locations, setLocations] = useState<Location[]>([]);
  const [supplyItems, setSupplyItems] = useState<SupplyItem[]>([]);
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [locationId, setLocationId] = useState('');
  const [stockLevels, setStockLevels] = useState<StockLevel[] | null>(null);
  const [movements, setMovements] = useState<Movement[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [adjustmentType, setAdjustmentType] = useState<StockableType>('SUPPLY_ITEM');
  const [adjustmentId, setAdjustmentId] = useState('');
  const [adjustmentQty, setAdjustmentQty] = useState('');

  const [transferType, setTransferType] = useState<StockableType>('SUPPLY_ITEM');
  const [transferId, setTransferId] = useState('');
  const [transferQty, setTransferQty] = useState('');
  const [transferToLocationId, setTransferToLocationId] = useState('');

  const [wasteType, setWasteType] = useState<StockableType>('SUPPLY_ITEM');
  const [wasteId, setWasteId] = useState('');
  const [wasteQty, setWasteQty] = useState('');
  const [wasteReason, setWasteReason] = useState('');

  useEffect(() => {
    Promise.all([
      adminApiGet<{ items: Location[] }>('/admin/locations'),
      adminApiGet<{ items: SupplyItem[] }>('/admin/supply-items'),
      adminApiGet<{ items: AdminProduct[] }>('/admin/products'),
    ])
      .then(([locationsData, supplyItemsData, productsData]) => {
        setLocations(locationsData.items);
        setSupplyItems(supplyItemsData.items);
        setProducts(productsData.items);
        if (locationsData.items[0]) setLocationId(locationsData.items[0].id);
      })
      .catch(() => setError("Couldn't load locations/items."));
  }, []);

  async function loadLocationData(id: string) {
    if (!id) return;
    try {
      const [stockData, movementsData] = await Promise.all([
        adminApiGet<{ items: StockLevel[] }>(`/admin/locations/${id}/stock`),
        adminApiGet<{ items: Movement[] }>(`/admin/locations/${id}/movements`),
      ]);
      setStockLevels(stockData.items);
      setMovements(movementsData.items);
    } catch {
      setError("Couldn't load stock for this location.");
    }
  }

  useEffect(() => {
    loadLocationData(locationId);
  }, [locationId]);

  async function handleAdjustment(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await adminApiPost('/admin/inventory-movements/adjustment', {
        locationId,
        stockableType: adjustmentType,
        stockableId: adjustmentId,
        quantityDelta: Number(adjustmentQty),
      });
      setAdjustmentQty('');
      toast.success('Adjustment recorded.');
      await loadLocationData(locationId);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to record adjustment.'));
    }
  }

  async function handleTransfer(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await adminApiPost('/admin/stock-transfers', {
        fromLocationId: locationId,
        toLocationId: transferToLocationId,
        stockableType: transferType,
        stockableId: transferId,
        quantity: Number(transferQty),
      });
      setTransferQty('');
      toast.success('Transfer recorded.');
      await loadLocationData(locationId);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to record transfer — check there is enough on hand.'));
    }
  }

  async function handleWaste(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await adminApiPost('/admin/waste-records', {
        locationId,
        stockableType: wasteType,
        stockableId: wasteId,
        quantity: Number(wasteQty),
        reason: wasteReason,
      });
      setWasteQty('');
      setWasteReason('');
      toast.success('Waste recorded.');
      await loadLocationData(locationId);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to record waste — check there is enough on hand.'));
    }
  }

  return (
    <div className="max-w-3xl">
      <PageHeader title="Inventory" />

      <label className="mb-4 inline-block text-sm">
        <span className="mr-2 font-medium text-gray-700">Location</span>
        <select value={locationId} onChange={(e) => setLocationId(e.target.value)} className="rounded border px-2 py-1">
          {locations.map((loc) => (
            <option key={loc.id} value={loc.id}>
              {loc.name} ({loc.type})
            </option>
          ))}
        </select>
      </label>

      {error && <div className="mb-4"><ErrorMessage>{error}</ErrorMessage></div>}

      <Panel className="mb-6">
        <h2 className="mb-2 text-sm font-semibold text-gray-500">Current on-hand quantities</h2>
        {stockLevels === null ? (
          <LoadingState />
        ) : (
          <Table>
            <Thead>
              <tr>
                <Th>Item</Th>
                <Th align="right">On hand</Th>
              </tr>
            </Thead>
            <tbody>
              {stockLevels.map((row) => (
                <Tr key={`${row.stockableType}-${row.stockableId}`}>
                  <Td>{row.name}</Td>
                  <Td align="right">
                    {row.quantityOnHand}
                    {row.quantityOnHand < 0 && (
                      <span className="ml-2">
                        <Badge tone="danger">negative</Badge>
                      </span>
                    )}
                  </Td>
                </Tr>
              ))}
              {stockLevels.length === 0 && <TableEmptyRow colSpan={2}>Nothing recorded at this location yet.</TableEmptyRow>}
            </tbody>
          </Table>
        )}
      </Panel>

      <Panel className="mb-6">
        <h2 className="mb-2 text-sm font-semibold text-gray-500">Record an adjustment (e.g. initial stock)</h2>
        <form onSubmit={handleAdjustment} className="flex flex-wrap items-end gap-2 text-sm">
          <StockablePicker
            supplyItems={supplyItems}
            products={products}
            stockableType={adjustmentType}
            onStockableTypeChange={setAdjustmentType}
            stockableId={adjustmentId}
            onStockableIdChange={setAdjustmentId}
          />
          <label>
            <span className="mb-1 block text-xs font-medium">Quantity (+/-)</span>
            <input
              required
              type="number"
              step="0.0001"
              value={adjustmentQty}
              onChange={(e) => setAdjustmentQty(e.target.value)}
              className="w-28 rounded border px-2 py-1"
            />
          </label>
          <FieldButton type="submit" disabled={!adjustmentId} spacerClassName="mb-1 block text-xs font-medium">
            Record
          </FieldButton>
        </form>
      </Panel>

      <Panel className="mb-6">
        <h2 className="mb-2 text-sm font-semibold text-gray-500">Record a transfer to another location</h2>
        <form onSubmit={handleTransfer} className="flex flex-wrap items-end gap-2 text-sm">
          <StockablePicker
            supplyItems={supplyItems}
            products={products}
            stockableType={transferType}
            onStockableTypeChange={setTransferType}
            stockableId={transferId}
            onStockableIdChange={setTransferId}
          />
          <label>
            <span className="mb-1 block text-xs font-medium">To location</span>
            <select
              value={transferToLocationId}
              onChange={(e) => setTransferToLocationId(e.target.value)}
              className="rounded border px-2 py-1"
            >
              <option value="">Select…</option>
              {locations
                .filter((loc) => loc.id !== locationId)
                .map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            <span className="mb-1 block text-xs font-medium">Quantity</span>
            <input
              required
              type="number"
              step="0.0001"
              min="0.0001"
              value={transferQty}
              onChange={(e) => setTransferQty(e.target.value)}
              className="w-28 rounded border px-2 py-1"
            />
          </label>
          <FieldButton type="submit" disabled={!transferId || !transferToLocationId} spacerClassName="mb-1 block text-xs font-medium">
            Transfer
          </FieldButton>
        </form>
      </Panel>

      <Panel className="mb-6">
        <h2 className="mb-2 text-sm font-semibold text-gray-500">Record waste</h2>
        <form onSubmit={handleWaste} className="flex flex-wrap items-end gap-2 text-sm">
          <StockablePicker
            supplyItems={supplyItems}
            products={products}
            stockableType={wasteType}
            onStockableTypeChange={setWasteType}
            stockableId={wasteId}
            onStockableIdChange={setWasteId}
          />
          <label>
            <span className="mb-1 block text-xs font-medium">Quantity</span>
            <input
              required
              type="number"
              step="0.0001"
              min="0.0001"
              value={wasteQty}
              onChange={(e) => setWasteQty(e.target.value)}
              className="w-28 rounded border px-2 py-1"
            />
          </label>
          <label>
            <span className="mb-1 block text-xs font-medium">Reason</span>
            <input required value={wasteReason} onChange={(e) => setWasteReason(e.target.value)} className="w-40 rounded border px-2 py-1" />
          </label>
          <FieldButton type="submit" disabled={!wasteId} spacerClassName="mb-1 block text-xs font-medium">
            Record waste
          </FieldButton>
        </form>
      </Panel>

      <Panel>
        <h2 className="mb-2 text-sm font-semibold text-gray-500">Recent movements at this location</h2>
        <ul className="space-y-1 text-xs text-gray-600">
          {movements?.slice(0, 20).map((m) => (
            <li key={m.id}>
              {formatDateTime(m.occurredAt)} — {m.movementType} — {m.quantityDelta > 0 ? '+' : ''}
              {m.quantityDelta}
              {m.notes ? ` — ${m.notes}` : ''}
            </li>
          ))}
          {movements && movements.length === 0 && <li>No movements yet.</li>}
        </ul>
      </Panel>
    </div>
  );
}
