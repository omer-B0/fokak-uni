import { useEffect, useState } from 'react';
import { adminApiDelete, adminApiGet, adminApiPatch, adminApiPost } from '../../lib/adminApiClient';
import { extractErrorMessage } from '../../lib/adminErrors';
import { formatMoney } from '../../lib/formatMoney';
import {
  Badge,
  Button,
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
  activeTone,
} from '../../components/admin/AdminUI';
import { useConfirm } from '../../components/admin/ConfirmDialog';
import { useAdminToast } from '../../components/admin/Toast';

type AdminBoxSize = {
  id: string;
  nameEn: string;
  nameAr: string;
  slug: string;
  capacity: number;
  basePriceMinor: number;
  minPerVariant: number;
  maxPerVariant: number | null;
  requireFull: boolean;
  isActive: boolean;
};

export default function BoxSizesPage() {
  const confirm = useConfirm();
  const toast = useAdminToast();
  const [boxSizes, setBoxSizes] = useState<AdminBoxSize[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nameEn, setNameEn] = useState('');
  const [nameAr, setNameAr] = useState('');
  const [slug, setSlug] = useState('');
  const [capacity, setCapacity] = useState('');
  const [price, setPrice] = useState('');
  // The one box size being edited in place, or null. Before 2026-09-28 an existing size could only be
  // created, (de)activated or deleted — so its PRICE could not be changed at all, and the seeded sizes sat at
  // EGP 0.00 with no way to fix them short of deleting them.
  const [editingId, setEditingId] = useState<string | null>(null);

  async function load() {
    try {
      const data = await adminApiGet<{ items: AdminBoxSize[] }>('/admin/box-sizes');
      setBoxSizes(data.items);
    } catch {
      setError("Couldn't load box sizes.");
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await adminApiPost('/admin/box-sizes', {
        nameEn,
        nameAr,
        slug,
        capacity: Number(capacity),
        basePriceMinor: Math.round(Number(price) * 100),
      });
      setNameEn('');
      setNameAr('');
      setSlug('');
      setCapacity('');
      setPrice('');
      await load();
      toast.success('Box size created.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to create box size — check the slug is unique.'));
    }
  }

  async function toggleActive(box: AdminBoxSize) {
    try {
      const updated = await adminApiPatch<AdminBoxSize>(`/admin/box-sizes/${box.id}`, {
        isActive: !box.isActive,
      });
      setBoxSizes((prev) => (prev ? prev.map((b) => (b.id === updated.id ? updated : b)) : prev));
      toast.success(updated.isActive ? 'Box size activated.' : 'Box size deactivated.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Update failed.'));
    }
  }

  // Sends only what changed, so an untouched field is never rewritten.
  async function handleEdit(event: React.FormEvent<HTMLFormElement>, box: AdminBoxSize) {
    event.preventDefault();
    setError(null);
    const data = new FormData(event.currentTarget);
    const next = {
      nameEn: String(data.get('nameEn') ?? '').trim(),
      nameAr: String(data.get('nameAr') ?? '').trim(),
      capacity: Math.round(Number(data.get('capacity'))),
      basePriceMinor: Math.round(Number(data.get('price')) * 100),
      minPerVariant: Math.round(Number(data.get('minPerVariant') || 0)),
      maxPerVariant: String(data.get('maxPerVariant') ?? '').trim() === '' ? null : Math.round(Number(data.get('maxPerVariant'))),
      requireFull: data.get('requireFull') === 'on',
    };
    const changes: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(next)) {
      if (value !== box[key as keyof AdminBoxSize]) changes[key] = value;
    }
    if (Object.keys(changes).length === 0) {
      setEditingId(null);
      return;
    }
    try {
      const updated = await adminApiPatch<AdminBoxSize>(`/admin/box-sizes/${box.id}`, changes);
      setBoxSizes((prev) => (prev ? prev.map((b) => (b.id === updated.id ? updated : b)) : prev));
      setEditingId(null);
      toast.success('Saved.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Update failed.'));
    }
  }

  async function handleDelete(box: AdminBoxSize) {
    const ok = await confirm({
      title: `Delete "${box.nameEn}"?`,
      description: 'This permanently removes the box size.',
      confirmLabel: 'Delete box size',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await adminApiDelete(`/admin/box-sizes/${box.id}`);
      await load();
      toast.success('Box size deleted.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to delete box size.'));
    }
  }

  return (
    <div>
      <PageHeader title="Box Sizes" />

      <Panel className="mb-6">
        <form onSubmit={handleCreate} className="flex flex-wrap items-end gap-2 text-sm">
          <label>
            <span className="mb-1 block font-medium">Name (EN)</span>
            <input required value={nameEn} onChange={(e) => setNameEn(e.target.value)} className="rounded border px-2 py-1" />
          </label>
          <label>
            <span className="mb-1 block font-medium">Name (AR)</span>
            <input required value={nameAr} onChange={(e) => setNameAr(e.target.value)} className="rounded border px-2 py-1" />
          </label>
          <label>
            <span className="mb-1 block font-medium">Slug</span>
            <input required value={slug} onChange={(e) => setSlug(e.target.value)} className="rounded border px-2 py-1" />
          </label>
          <label>
            <span className="mb-1 block font-medium">Capacity</span>
            <input required type="number" min="1" value={capacity} onChange={(e) => setCapacity(e.target.value)} className="w-20 rounded border px-2 py-1" />
          </label>
          <label>
            <span className="mb-1 block font-medium">Price (EGP)</span>
            <input required type="number" step="0.01" min="0" value={price} onChange={(e) => setPrice(e.target.value)} className="w-24 rounded border px-2 py-1" />
          </label>
          <FieldButton type="submit">Add box size</FieldButton>
        </form>
      </Panel>

      {error && <div className="mb-4"><ErrorMessage>{error}</ErrorMessage></div>}
      {boxSizes === null && !error && <LoadingState />}

      {boxSizes && (
        <Panel className="p-0">
          <Table>
            <Thead>
              <tr>
                <Th>Name</Th>
                <Th align="right">Capacity</Th>
                <Th align="right">Price</Th>
                <Th>Active</Th>
                <Th align="right"> </Th>
              </tr>
            </Thead>
            <tbody>
              {boxSizes.map((box) => [
                <Tr key={box.id}>
                  <Td className="font-medium">{box.nameEn}</Td>
                  <Td align="right">{box.capacity}</Td>
                  <Td align="right">{formatMoney(box.basePriceMinor, 'en')}</Td>
                  <Td>
                    <button type="button" onClick={() => toggleActive(box)} className="cursor-pointer">
                      <Badge tone={activeTone(box.isActive)}>{box.isActive ? 'Active' : 'Inactive'}</Badge>
                    </button>
                  </Td>
                  <Td align="right">
                    <div className="flex justify-end gap-2">
                      <Button
                        variant="secondary"
                        className="!px-2 !py-1 !text-xs"
                        aria-expanded={editingId === box.id}
                        onClick={() => setEditingId(editingId === box.id ? null : box.id)}
                      >
                        {editingId === box.id ? 'Close' : 'Edit'}
                      </Button>
                      <Button variant="danger" className="!px-2 !py-1 !text-xs" onClick={() => handleDelete(box)}>
                        Delete
                      </Button>
                    </div>
                  </Td>
                </Tr>,
                editingId === box.id && (
                  <tr key={`${box.id}-edit`}>
                    <td colSpan={5} className="border-t bg-gray-50 px-4 py-4">
                      <form
                        onSubmit={(event) => handleEdit(event, box)}
                        aria-label={`Edit ${box.nameEn}`}
                        className="flex flex-wrap items-end gap-3 text-sm"
                      >
                        <label>
                          <span className="mb-1 block font-medium">Name (EN)</span>
                          <input name="nameEn" required defaultValue={box.nameEn} className="rounded border px-2 py-1" />
                        </label>
                        <label>
                          <span className="mb-1 block font-medium">Name (AR)</span>
                          <input name="nameAr" dir="rtl" required defaultValue={box.nameAr} className="rounded border px-2 py-1" />
                        </label>
                        <label>
                          <span className="mb-1 block font-medium">Capacity</span>
                          <input name="capacity" type="number" min="1" required defaultValue={box.capacity} className="w-20 rounded border px-2 py-1" />
                        </label>
                        <label>
                          <span className="mb-1 block font-medium">Price (EGP)</span>
                          <input
                            name="price"
                            type="number"
                            step="0.01"
                            min="0.01"
                            required
                            defaultValue={(box.basePriceMinor / 100).toFixed(2)}
                            className="w-28 rounded border px-2 py-1"
                          />
                        </label>
                        <label>
                          <span className="mb-1 block font-medium">Min per flavour</span>
                          <input name="minPerVariant" type="number" min="0" defaultValue={box.minPerVariant} className="w-20 rounded border px-2 py-1" />
                        </label>
                        <label>
                          <span className="mb-1 block font-medium">Max per flavour</span>
                          <input
                            name="maxPerVariant"
                            type="number"
                            min="1"
                            placeholder="No limit"
                            defaultValue={box.maxPerVariant ?? ''}
                            className="w-24 rounded border px-2 py-1"
                          />
                        </label>
                        <label className="flex items-center gap-2 pb-1.5">
                          <input name="requireFull" type="checkbox" defaultChecked={box.requireFull} />
                          <span className="font-medium">Must be full</span>
                        </label>
                        <FieldButton type="submit">Save</FieldButton>
                        <p className="w-full text-xs text-gray-500">
                          The price is the whole box's price. Each product's "Box surcharge" (on its product page) is added
                          on top, per piece. A box priced 0 is never offered to customers.
                        </p>
                      </form>
                    </td>
                  </tr>
                ),
              ])}
              {boxSizes.length === 0 && <TableEmptyRow colSpan={5}>No box sizes yet.</TableEmptyRow>}
            </tbody>
          </Table>
        </Panel>
      )}
    </div>
  );
}
