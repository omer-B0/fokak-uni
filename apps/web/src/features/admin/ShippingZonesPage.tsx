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
import type { PinAreas } from '@fokak/shared';
import PinAreasEditor from './PinAreasEditor';

type AdminShippingZone = {
  id: string;
  nameEn: string;
  nameAr: string;
  governorates: string[];
  pinAreas: PinAreas | null;
  feeMinor: number;
  freeShippingThresholdMinor: number | null;
  isActive: boolean;
};

export default function ShippingZonesPage() {
  const confirm = useConfirm();
  const toast = useAdminToast();
  const [zones, setZones] = useState<AdminShippingZone[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nameEn, setNameEn] = useState('');
  const [nameAr, setNameAr] = useState('');
  const [governorates, setGovernorates] = useState('');
  const [fee, setFee] = useState('');

  async function load() {
    try {
      const data = await adminApiGet<{ items: AdminShippingZone[] }>('/admin/shipping-zones');
      setZones(data.items);
    } catch {
      setError("Couldn't load shipping zones.");
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await adminApiPost('/admin/shipping-zones', {
        nameEn,
        nameAr,
        governorates: governorates.split(',').map((g) => g.trim()).filter(Boolean),
        feeMinor: Math.round(Number(fee) * 100),
      });
      setNameEn('');
      setNameAr('');
      setGovernorates('');
      setFee('');
      await load();
      toast.success('Shipping zone created.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to create shipping zone.'));
    }
  }

  async function toggleActive(zone: AdminShippingZone) {
    try {
      const updated = await adminApiPatch<AdminShippingZone>(`/admin/shipping-zones/${zone.id}`, {
        isActive: !zone.isActive,
      });
      setZones((prev) => (prev ? prev.map((z) => (z.id === updated.id ? updated : z)) : prev));
      toast.success(updated.isActive ? 'Zone activated.' : 'Zone deactivated.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Update failed.'));
    }
  }

  async function handleDelete(zone: AdminShippingZone) {
    const ok = await confirm({
      title: `Delete "${zone.nameEn}"?`,
      description: 'This permanently removes the shipping zone.',
      confirmLabel: 'Delete zone',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await adminApiDelete(`/admin/shipping-zones/${zone.id}`);
      await load();
      toast.success('Shipping zone deleted.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to delete shipping zone.'));
    }
  }

  return (
    <div>
      <PageHeader title="Shipping Zones" />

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
            <span className="mb-1 block font-medium">Governorates (comma-separated)</span>
            <input required value={governorates} onChange={(e) => setGovernorates(e.target.value)} className="w-56 rounded border px-2 py-1" />
          </label>
          <label>
            <span className="mb-1 block font-medium">Fee (EGP)</span>
            <input required type="number" step="0.01" min="0" value={fee} onChange={(e) => setFee(e.target.value)} className="w-24 rounded border px-2 py-1" />
          </label>
          <FieldButton type="submit">Add zone</FieldButton>
        </form>
      </Panel>

      {error && <div className="mb-4"><ErrorMessage>{error}</ErrorMessage></div>}
      {zones === null && !error && <LoadingState />}

      {zones && (
        <Panel className="p-0">
          <Table>
            <Thead>
              <tr>
                <Th>Name</Th>
                <Th>Governorates</Th>
                <Th align="right">Fee</Th>
                <Th align="right">Free above</Th>
                <Th>Active</Th>
                <Th align="right"> </Th>
              </tr>
            </Thead>
            <tbody>
              {zones.map((zone) => (
                <Tr key={zone.id}>
                  <Td className="font-medium">{zone.nameEn}</Td>
                  <Td className="text-gray-600">{zone.governorates.join(', ')}</Td>
                  <Td align="right">{formatMoney(zone.feeMinor, 'en')}</Td>
                  <Td align="right">
                    {zone.freeShippingThresholdMinor ? formatMoney(zone.freeShippingThresholdMinor, 'en') : '—'}
                  </Td>
                  <Td>
                    <button type="button" onClick={() => toggleActive(zone)} className="cursor-pointer">
                      <Badge tone={activeTone(zone.isActive)}>{zone.isActive ? 'Active' : 'Inactive'}</Badge>
                    </button>
                  </Td>
                  <Td align="right">
                    <Button variant="danger" className="!px-2 !py-1 !text-xs" onClick={() => handleDelete(zone)}>
                      Delete
                    </Button>
                  </Td>
                </Tr>
              ))}
              {zones.length === 0 && <TableEmptyRow colSpan={6}>No shipping zones yet.</TableEmptyRow>}
            </tbody>
          </Table>
        </Panel>
      )}
      {zones && zones.length > 0 && (
        <PinAreasEditor zones={zones} onSaved={(updated) => setZones((all) => all?.map((zone) => (zone.id === updated.id ? { ...zone, pinAreas: updated.pinAreas } : zone)) ?? null)} />
      )}
    </div>
  );
}
