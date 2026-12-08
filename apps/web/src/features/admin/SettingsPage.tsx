import { useEffect, useState } from 'react';
import { SETTING_KINDS, formatSettingValue, parseSettingInput, settingHint } from '@fokak/shared';
import { AdminApiError, adminApiDelete, adminApiGet, adminApiPut } from '../../lib/adminApiClient';
import { formatMoney } from '../../lib/formatMoney';
import { extractErrorMessage } from '../../lib/adminErrors';
import {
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
} from '../../components/admin/AdminUI';
import { useConfirm } from '../../components/admin/ConfirmDialog';
import { useAdminToast } from '../../components/admin/Toast';
import { formatDateTime } from '../../lib/formatDate';

type Setting = { key: string; value: unknown; updatedAt: string };

export default function SettingsPage() {
  const confirm = useConfirm();
  const toast = useAdminToast();
  const [settings, setSettings] = useState<Setting[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [key, setKey] = useState('');
  const [valueText, setValueText] = useState('');

  async function load() {
    try {
      const data = await adminApiGet<{ items: Setting[] }>('/admin/settings');
      setSettings(data.items);
    } catch (err) {
      if (err instanceof AdminApiError && err.status === 403) {
        setForbidden(true);
      } else {
        setError("Couldn't load settings.");
      }
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleUpsert(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    // PLAIN VALUES (owner, 2026-10-05): type 01011010197, not "01011010197". Each known key is turned into
    // its kind (text, yes/no, number) by the shared table the API also checks against. A money key is typed in
    // POUNDS and sent as piastres (owner, 2026-10-09): 100 means EGP 100.00, as in every other admin money field.
    const parsed = parseSettingInput(key, valueText);
    if (!parsed.ok) {
      setError(parsed.message);
      return;
    }
    try {
      await adminApiPut(`/admin/settings/${encodeURIComponent(key.trim())}`, { value: parsed.value });
      setKey('');
      setValueText('');
      await load();
      toast.success('Setting saved.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to save setting.'));
    }
  }

  async function handleDelete(settingKey: string) {
    const ok = await confirm({
      title: `Delete "${settingKey}"?`,
      description: 'The store falls back to this key\'s default behavior once it no longer exists.',
      confirmLabel: 'Delete setting',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await adminApiDelete(`/admin/settings/${encodeURIComponent(settingKey)}`);
      await load();
      toast.success('Setting deleted.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to delete setting.'));
    }
  }

  if (forbidden) {
    return <ErrorMessage>Settings are owner-only.</ErrorMessage>;
  }

  return (
    <div>
      <PageHeader
        title="Settings"
        description={
          <>
            Store-wide config, e.g. <code>instapay.handle</code>, <code>checkout.minOrderMinor</code>. Type values
            plainly — no quotes. Amounts are typed in pounds (100 is EGP 100.00). Saving an existing key replaces its
            value; use Edit to start from the current one.
          </>
        }
      />

      <Panel className="mb-6">
        <form onSubmit={handleUpsert} className="flex flex-wrap items-end gap-2 text-sm">
          <label>
            <span className="mb-1 block font-medium">Key</span>
            <input
              required
              list="setting-keys"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              className="rounded border px-2 py-1"
            />
            <datalist id="setting-keys">
              {Object.keys(SETTING_KINDS).map((known) => (
                <option key={known} value={known} />
              ))}
            </datalist>
          </label>
          <label className="flex-1">
            <span className="mb-1 block font-medium">Value</span>
            <textarea
              required
              rows={key.trim().startsWith('legal.') ? 6 : 1}
              value={valueText}
              onChange={(e) => setValueText(e.target.value)}
              className="w-full rounded border px-2 py-1"
            />
            <span className="mt-1 block text-xs text-gray-500">{settingHint(key)}</span>
          </label>
          <FieldButton type="submit">Save</FieldButton>
        </form>
      </Panel>

      {error && <div className="mb-4"><ErrorMessage>{error}</ErrorMessage></div>}
      {settings === null && !error && <LoadingState />}

      {settings && (
        <Panel className="p-0">
          <Table>
            <Thead>
              <tr>
                <Th>Key</Th>
                <Th>Value</Th>
                <Th>Updated</Th>
                <Th align="right"> </Th>
              </tr>
            </Thead>
            <tbody>
              {settings.map((setting) => (
                <Tr key={setting.key}>
                  <Td className="font-medium">{setting.key}</Td>
                  <Td className="whitespace-pre-wrap text-xs">
                    {SETTING_KINDS[setting.key] === 'money' && typeof setting.value === 'number'
                      ? formatMoney(setting.value, 'en')
                      : formatSettingValue(setting.value)}
                  </Td>
                  <Td className="text-gray-500">{formatDateTime(setting.updatedAt)}</Td>
                  <Td align="right">
                    <Button
                      variant="secondary"
                      className="me-2 !px-2 !py-1 !text-xs"
                      onClick={() => {
                        setKey(setting.key);
                        setValueText(formatSettingValue(setting.value, setting.key));
                        setError(null);
                      }}
                    >
                      Edit
                    </Button>
                    <Button variant="danger" className="!px-2 !py-1 !text-xs" onClick={() => handleDelete(setting.key)}>
                      Delete
                    </Button>
                  </Td>
                </Tr>
              ))}
              {settings.length === 0 && <TableEmptyRow colSpan={4}>No settings yet.</TableEmptyRow>}
            </tbody>
          </Table>
        </Panel>
      )}
    </div>
  );
}
