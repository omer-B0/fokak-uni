import { useEffect, useState } from 'react';
import { adminApiGet, adminApiPatch, adminApiPost } from '../../lib/adminApiClient';
import { extractErrorMessage } from '../../lib/adminErrors';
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

type StaffUser = { id: string; name: string; phone: string | null; role: 'BOOTH_STAFF'; isActive: boolean };

// Staff auth is fully functional (PIN login, sessions — see modules/staff)
// but has no POS UI yet (FOKAK OS Phase E) — this page is where a founder
// creates/manages the accounts that login will use once that exists.
export default function StaffPage() {
  const confirm = useConfirm();
  const toast = useAdminToast();
  const [staff, setStaff] = useState<StaffUser[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [pinResets, setPinResets] = useState<Record<string, string>>({});

  async function load() {
    try {
      const data = await adminApiGet<{ items: StaffUser[] }>('/admin/staff');
      setStaff(data.items);
    } catch {
      setError("Couldn't load staff accounts.");
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await adminApiPost('/admin/staff', { name, phone: phone || undefined, pin });
      setName('');
      setPhone('');
      setPin('');
      await load();
      toast.success('Staff account created.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to add staff account — PIN must be 4-6 digits.'));
    }
  }

  async function toggleActive(member: StaffUser) {
    const goingInactive = member.isActive;
    if (goingInactive) {
      const ok = await confirm({
        title: `Deactivate ${member.name}?`,
        description: 'They will no longer be able to log in at a booth until reactivated.',
        confirmLabel: 'Deactivate',
        tone: 'danger',
      });
      if (!ok) return;
    }
    try {
      await adminApiPatch(`/admin/staff/${member.id}`, { isActive: !member.isActive });
      await load();
      toast.success(goingInactive ? 'Account deactivated.' : 'Account activated.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to update this account.'));
    }
  }

  async function handleResetPin(id: string) {
    const newPin = pinResets[id];
    if (!newPin) return;
    setError(null);
    try {
      await adminApiPatch(`/admin/staff/${id}`, { pin: newPin });
      setPinResets((prev) => ({ ...prev, [id]: '' }));
      toast.success('PIN reset.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to reset PIN — must be 4-6 digits.'));
    }
  }

  return (
    <div>
      <PageHeader
        title="Staff"
        description="Booth staff accounts — PIN login is fully working via the API. Accounts are created here ahead of a staff member's first shift."
      />

      <Panel className="mb-6">
        <form onSubmit={handleCreate} className="flex flex-wrap items-end gap-2 text-sm">
          <label>
            <span className="mb-1 block font-medium">Name</span>
            <input required value={name} onChange={(e) => setName(e.target.value)} className="rounded border px-2 py-1" />
          </label>
          <label>
            <span className="mb-1 block font-medium">Phone (optional)</span>
            <input value={phone} onChange={(e) => setPhone(e.target.value)} className="rounded border px-2 py-1" />
          </label>
          <label>
            <span className="mb-1 block font-medium">PIN (4-6 digits)</span>
            <input
              required
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              pattern="[0-9]{4,6}"
              className="w-24 rounded border px-2 py-1"
            />
          </label>
          <FieldButton type="submit">Add staff</FieldButton>
        </form>
      </Panel>

      {error && <div className="mb-4"><ErrorMessage>{error}</ErrorMessage></div>}
      {staff === null && !error && <LoadingState />}

      {staff && (
        <Panel className="p-0">
          <Table>
            <Thead>
              <tr>
                <Th>Name</Th>
                <Th>Phone</Th>
                <Th>Status</Th>
                <Th>Reset PIN</Th>
              </tr>
            </Thead>
            <tbody>
              {staff.map((member) => (
                <Tr key={member.id}>
                  <Td className="font-medium">{member.name}</Td>
                  <Td className="text-gray-500">{member.phone ?? '—'}</Td>
                  <Td>
                    <button type="button" onClick={() => toggleActive(member)} className="cursor-pointer">
                      <Badge tone={activeTone(member.isActive)}>{member.isActive ? 'Active' : 'Inactive'}</Badge>
                    </button>
                  </Td>
                  <Td>
                    <span className="flex items-center gap-1">
                      <input
                        placeholder="New PIN"
                        value={pinResets[member.id] ?? ''}
                        onChange={(e) => setPinResets((prev) => ({ ...prev, [member.id]: e.target.value }))}
                        className="w-20 rounded border px-1 py-0.5 text-xs"
                      />
                      <Button
                        variant="ghost"
                        className="!text-xs"
                        disabled={!pinResets[member.id]}
                        onClick={() => handleResetPin(member.id)}
                      >
                        Reset
                      </Button>
                    </span>
                  </Td>
                </Tr>
              ))}
              {staff.length === 0 && <TableEmptyRow colSpan={4}>No staff accounts yet.</TableEmptyRow>}
            </tbody>
          </Table>
        </Panel>
      )}
    </div>
  );
}
