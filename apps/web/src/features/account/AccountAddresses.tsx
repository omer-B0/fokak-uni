import { useCallback, useEffect, useRef, useState } from 'react';
import { pinAreaFor, type Pin } from '@fokak/shared';
import PinMiniMap from '../../components/map/PinMiniMap';
import Button from '../../components/ui/Button';
import ErrorState from '../../components/ui/ErrorState';
import { SelectField, TextField } from '../../components/ui/Field';
import LoadingBlock from '../../components/ui/LoadingBlock';
import { useLanguage } from '../../i18n/provider';
import { accountApiDelete, accountApiGet, accountApiPatch, accountApiPost } from '../../lib/accountApiClient';
import { focusFirstInvalid } from '../../lib/focusFirstInvalid';
import { flattenGovernorates, useShippingZones } from '../../lib/useShippingZones';
import type { SavedAddress } from '../../stores/customerAuth';
import { useCustomerAuth } from '../../stores/customerAuth';

// Saved delivery details.
//
// These are SEPARATE from the address on a past order, by design (decision #8). Editing one here
// must never change what a past order says was delivered where — the order keeps its own snapshot,
// and this is only what checkout offers to fill in next time.
type State = { status: 'loading' } | { status: 'error' } | { status: 'ready'; items: SavedAddress[] };

export default function AccountAddresses() {
  const { t } = useLanguage();
  const { refresh } = useCustomerAuth();
  const formRef = useRef<HTMLFormElement>(null);
  const [state, setState] = useState<State>({ status: 'loading' });
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<SavedAddress | null>(null);
  const [form, setForm] = useState({ label: '', addressLine: '', governorate: '', city: '' });
  const [errors, setErrors] = useState<{ addressLine?: string; governorate?: string }>({});
  const zones = useShippingZones();

  const load = useCallback(async () => {
    setState({ status: 'loading' });
    try {
      const response = await accountApiGet<{ items: SavedAddress[] }>('/account/addresses');
      setState({ status: 'ready', items: response.items });
    } catch {
      setState({ status: 'error' });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    requestAnimationFrame(() => focusFirstInvalid(formRef.current));
    const nextErrors: typeof errors = {};
    if (!form.addressLine.trim()) nextErrors.addressLine = t('account.addresses.errors.addressRequired');
    if (!form.governorate.trim()) nextErrors.governorate = t('account.addresses.errors.governorateRequired');
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSaving(true);
    setSaveError(null);
    try {
      await accountApiPost('/account/addresses', {
        label: form.label.trim() || null,
        addressLine: form.addressLine.trim(),
        governorate: form.governorate.trim(),
        city: form.city.trim() || null,
      });
      setForm({ label: '', addressLine: '', governorate: '', city: '' });
      setAdding(false);
      await load();
      // The overview carries the default address, which this may have just created.
      await refresh();
    } catch {
      // A refused save must SAY it was refused. Closing the form and showing the old list would
      // look exactly like success.
      setSaveError(t('account.addresses.errors.saveFailed'));
    } finally {
      setSaving(false);
    }
  }

  // The map pin (maps stage 1): saved through the same address PATCH; a failure is thrown back to the map dialog, which
  // says so and keeps the customer's draft.
  async function savePin(address: SavedAddress, pin: Pin | null) {
    await accountApiPatch(`/account/addresses/${address.id}`, { pin });
    await load();
    await refresh();
  }

  async function makeDefault(address: SavedAddress) {
    setSaveError(null);
    try {
      await accountApiPatch(`/account/addresses/${address.id}`, { isDefault: true });
      await load();
      await refresh();
    } catch {
      setSaveError(t('account.addresses.errors.saveFailed'));
    }
  }

  async function confirmDelete() {
    if (!pendingDelete) return;
    const target = pendingDelete;
    setPendingDelete(null);
    setSaveError(null);
    try {
      await accountApiDelete(`/account/addresses/${target.id}`);
      await load();
      await refresh();
    } catch {
      setSaveError(t('account.addresses.errors.deleteFailed'));
    }
  }

  return (
    <section>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="font-display text-xl font-extrabold text-fokak-purple">{t('account.addresses.title')}</h2>
        {!adding && (
          <Button variant="secondary" size="sm" sharp onClick={() => setAdding(true)}>
            {t('account.addresses.add')}
          </Button>
        )}
      </div>

      {state.status === 'loading' && <LoadingBlock message={t("common.loading")} />}
      {state.status === 'error' && (
        <ErrorState message={t('account.addresses.error')} onRetry={load} retryLabel={t('common.retry')} />
      )}
      {state.status === 'ready' && state.items.length === 0 && !adding && (
        <p className="rounded-xl border-2 border-dashed border-fokak-purple/15 px-4 py-6 text-center text-sm font-semibold latin:font-medium text-fokak-purple/70">
          {t('account.addresses.empty')}
        </p>
      )}
      {state.status === 'ready' && state.items.length > 0 && (
        <ul className="space-y-3">
          {state.items.map((address) => (
            <li key={address.id} className="rounded-xl border-2 border-fokak-purple bg-fokak-cream shadow-[4px_4px_0_#241F3A] rtl:shadow-[-4px_4px_0_#241F3A] p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  {address.label && <p className="font-display text-base font-extrabold text-fokak-purple">{address.label}</p>}
                  <p className="text-sm font-semibold latin:font-medium text-fokak-purple/80">{address.addressLine}</p>
                  <p className="text-sm font-medium text-fokak-purple/70">
                    {[address.city, address.governorate].filter(Boolean).join('، ')}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {address.isDefault ? (
                    <span className="rounded-full bg-fokak-purple/10 px-3 py-1 text-xs font-bold text-fokak-purple">
                      {t('account.addresses.default')}
                    </span>
                  ) : (
                    <button type="button" onClick={() => makeDefault(address)} className="link-pop text-xs font-bold text-fokak-purple underline [--link-hover:#471E87]">
                      {t('account.addresses.makeDefault')}
                    </button>
                  )}
                  <button type="button" onClick={() => setPendingDelete(address)} className="link-pop text-xs font-bold text-red-700 underline [--link-hover:#991B1B]">
                    {t('account.addresses.remove')}
                  </button>
                </div>
              </div>
              {/* Offered where this address's governorate has a pin box (the rule the server checks), with that box. */}
              {pinAreaFor(address.governorate, zones.status === 'ready' ? zones.zones : []) && (
                <PinMiniMap
                  className="mt-3"
                  area={pinAreaFor(address.governorate, zones.status === 'ready' ? zones.zones : [])!}
                  pin={address.pin}
                  addressText={[address.addressLine, address.city].filter(Boolean).join(', ')}
                  onSave={(pin) => savePin(address, pin)}
                />
              )}
            </li>
          ))}
        </ul>
      )}

      {adding && (
        <form ref={formRef} onSubmit={handleSave} className="mt-4 space-y-3 rounded-xl border-2 border-fokak-purple bg-fokak-cream shadow-[4px_4px_0_#241F3A] rtl:shadow-[-4px_4px_0_#241F3A] p-4" noValidate>
          <TextField
            label={t('account.addresses.labelField')}
            value={form.label}
            onChange={(event) => setForm({ ...form, label: event.target.value })}
          />
          <TextField
            label={t('checkout.addressLine')}
            value={form.addressLine}
            onChange={(event) => {
              setForm({ ...form, addressLine: event.target.value });
              setErrors({ ...errors, addressLine: undefined });
            }}
            error={errors.addressLine}
          />
          {/* The same zone list checkout uses, so a saved address can only name a place that is
              actually delivered to. Its loading and failure states are the hook's own. */}
          {zones.status === 'ready' ? (
            <SelectField
              label={t('checkout.governorate')}
              value={form.governorate}
              onChange={(event) => {
                setForm({ ...form, governorate: event.target.value });
                setErrors({ ...errors, governorate: undefined });
              }}
              error={errors.governorate}
            >
              <option value="">{t('checkout.governoratePlaceholder')}</option>
              {flattenGovernorates(zones.zones).map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </SelectField>
          ) : (
            <TextField
              label={t('checkout.governorate')}
              value={form.governorate}
              onChange={(event) => {
                setForm({ ...form, governorate: event.target.value });
                setErrors({ ...errors, governorate: undefined });
              }}
              error={errors.governorate}
            />
          )}
          <TextField
            label={t('checkout.city')}
            value={form.city}
            onChange={(event) => setForm({ ...form, city: event.target.value })}
          />
          <div className="flex gap-2">
            <Button type="submit" sharp disabled={saving}>
              {t('account.addresses.save')}
            </Button>
            <Button type="button" variant="ghost" sharp onClick={() => setAdding(false)}>
              {t('common.cancel')}
            </Button>
          </div>
        </form>
      )}

      {saveError && (
        <p role="alert" className="mt-3 text-sm font-semibold latin:font-bold text-red-700">
          {saveError}
        </p>
      )}

      {/* Removing a saved address is reversible (retype it) but it is still a delete, so it asks
          first — and the SAFE choice is the one that gets focus, the rule the admin's danger
          confirmations already follow. Deliberately not the admin ConfirmDialog: that component
          carries the admin panel's plain styling, which has no place on the storefront. */}
      {pendingDelete && (
        <div role="alertdialog" aria-label={t('account.addresses.removeTitle')} className="mt-3 rounded-xl border-2 border-red-200 bg-red-50 p-4">
          <p className="text-sm font-semibold latin:font-bold text-fokak-purple">{t('account.addresses.removeTitle')}</p>
          <p className="mt-1 text-sm font-medium text-fokak-purple/70">{pendingDelete.addressLine}</p>
          <div className="mt-3 flex gap-2">
            <Button variant="ghost" size="sm" sharp autoFocus onClick={() => setPendingDelete(null)}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" size="sm" sharp onClick={confirmDelete}>
              {t('account.addresses.remove')}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
