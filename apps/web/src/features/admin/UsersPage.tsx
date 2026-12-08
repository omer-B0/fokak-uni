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
import { formatDate } from '../../lib/formatDate';
import { useAdminAuth } from '../../stores/adminAuth';

// ADMIN → USERS (owner, 2026-11-06): who can sign in to this admin. OWNER only — the API refuses a STAFF session on
// every route, and this page does not even ask for the list without an owner signed in. Not the Staff page: that one
// is booth staff with PINs (a separate identity, staff_users).

type AdminRole = 'OWNER' | 'STAFF';
type AdminUser = { id: string; name: string; email: string; role: AdminRole; isActive: boolean; createdAt: string };

// Same as the API's rule (apps/api/src/modules/admin/lib/password.ts); the API is the judge.
const PASSWORD_MIN_LENGTH = 12;

export default function UsersPage() {
  const { state } = useAdminAuth();
  const me = state.status === 'authenticated' ? state.admin : null;
  const isOwner = me?.role === 'OWNER';

  const confirm = useConfirm();
  const toast = useAdminToast();
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<AdminRole>('STAFF');

  async function load() {
    try {
      const data = await adminApiGet<{ items: AdminUser[] }>('/admin/users');
      setUsers(data.items);
    } catch (err) {
      setError(extractErrorMessage(err, "Couldn't load admin users."));
    }
  }

  useEffect(() => {
    if (isOwner) load();
  }, [isOwner]);

  if (!isOwner) {
    return (
      <div>
        <PageHeader title="Users" />
        <ErrorMessage>Only an owner can manage admin users.</ErrorMessage>
      </div>
    );
  }

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await adminApiPost('/admin/users', { name, email, password, role });
      setName('');
      setEmail('');
      setPassword('');
      setRole('STAFF');
      await load();
      toast.success('Admin user created. Give them their email and password; they sign in at /admin/login.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to create this admin user.'));
    }
  }

  async function toggleActive(user: AdminUser) {
    const goingInactive = user.isActive;
    const ok = await confirm(
      goingInactive
        ? {
            title: `Deactivate ${user.name}?`,
            description: 'They are signed out everywhere at once and can no longer sign in to the admin until reactivated.',
            confirmLabel: 'Deactivate',
            tone: 'danger',
          }
        : {
            title: `Activate ${user.name}?`,
            description: `They will be able to sign in to the admin again as ${user.role}.`,
            confirmLabel: 'Activate',
          },
    );
    if (!ok) return;
    setError(null);
    try {
      await adminApiPatch(`/admin/users/${user.id}`, { isActive: !user.isActive });
      await load();
      toast.success(goingInactive ? 'Admin deactivated and signed out.' : 'Admin activated.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to update this admin user.'));
    }
  }

  return (
    <div>
      <PageHeader
        title="Users"
        description="Who can sign in to this admin. Owners can do everything, including this page and Settings; staff can use the rest of the admin."
      />

      <Panel className="mb-6">
        <form onSubmit={handleCreate} className="flex flex-wrap items-end gap-2 text-sm">
          <label>
            <span className="mb-1 block font-medium">Name</span>
            <input required maxLength={200} value={name} onChange={(e) => setName(e.target.value)} className="rounded border px-2 py-1" />
          </label>
          <label>
            <span className="mb-1 block font-medium">Email</span>
            <input
              required
              type="email"
              autoComplete="off"
              maxLength={254}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-56 rounded border px-2 py-1"
            />
          </label>
          <label>
            <span className="mb-1 block font-medium">Password (at least {PASSWORD_MIN_LENGTH} characters)</span>
            <input
              required
              type="password"
              autoComplete="new-password"
              minLength={PASSWORD_MIN_LENGTH}
              maxLength={200}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-56 rounded border px-2 py-1"
            />
          </label>
          <label>
            <span className="mb-1 block font-medium">Role</span>
            <select value={role} onChange={(e) => setRole(e.target.value as AdminRole)} className="rounded border px-2 py-1">
              <option value="STAFF">STAFF</option>
              <option value="OWNER">OWNER</option>
            </select>
          </label>
          <FieldButton type="submit">Add admin</FieldButton>
        </form>
      </Panel>

      {error && <div className="mb-4"><ErrorMessage>{error}</ErrorMessage></div>}
      {users === null && !error && <LoadingState />}

      {users && (
        <Panel className="p-0">
          <Table>
            <Thead>
              <tr>
                <Th>Name</Th>
                <Th>Email</Th>
                <Th>Role</Th>
                <Th>Added</Th>
                <Th>Status</Th>
                <Th align="right"> </Th>
              </tr>
            </Thead>
            <tbody>
              {users.map((user) => {
                const isMe = user.id === me?.id;
                return (
                  <Tr key={user.id} muted={!user.isActive}>
                    <Td className="font-medium">
                      {user.name}
                      {isMe && <span className="ms-1 text-xs text-gray-500">(you)</span>}
                    </Td>
                    <Td className="text-gray-600">{user.email}</Td>
                    <Td>
                      <Badge tone={user.role === 'OWNER' ? 'info' : 'neutral'}>{user.role}</Badge>
                    </Td>
                    <Td className="text-gray-600">{formatDate(user.createdAt)}</Td>
                    <Td>
                      <Badge tone={activeTone(user.isActive)}>{user.isActive ? 'Active' : 'Inactive'}</Badge>
                    </Td>
                    <Td align="right">
                      {isMe ? (
                        <span className="text-xs text-gray-500">Can't deactivate yourself</span>
                      ) : (
                        <Button
                          variant={user.isActive ? 'danger' : 'secondary'}
                          className="!px-2 !py-1 !text-xs"
                          onClick={() => toggleActive(user)}
                        >
                          {user.isActive ? 'Deactivate' : 'Activate'}
                        </Button>
                      )}
                    </Td>
                  </Tr>
                );
              })}
              {users.length === 0 && <TableEmptyRow colSpan={6}>No admin users.</TableEmptyRow>}
            </tbody>
          </Table>
        </Panel>
      )}
    </div>
  );
}
