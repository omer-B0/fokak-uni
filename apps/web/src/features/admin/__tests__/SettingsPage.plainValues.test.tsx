import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SETTING_KINDS, formatSettingValue, minorToPounds, parseSettingInput, settingValueProblem } from '@fokak/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { adminApiGet, adminApiPut } from '../../../lib/adminApiClient';
import { AdminConfirmProvider } from '../../../components/admin/ConfirmDialog';
import { AdminToastProvider } from '../../../components/admin/Toast';
import SettingsPage from '../SettingsPage';

// Owner, 2026-10-05: "Admin → Settings currently rejects 01011010197 and demands "01011010197". A human entering a
// phone number, store hours or a handle should type the plain value."

vi.mock('../../../lib/adminApiClient', async () => {
  const actual = await vi.importActual<typeof import('../../../lib/adminApiClient')>('../../../lib/adminApiClient');
  return { ...actual, adminApiGet: vi.fn(), adminApiPut: vi.fn(), adminApiDelete: vi.fn() };
});

describe('what a person types becomes the right stored value', () => {
  const ok = (key: string, raw: string) => {
    const parsed = parseSettingInput(key, raw);
    if (!parsed.ok) throw new Error(parsed.message);
    return parsed.value;
  };
  const refused = (key: string, raw: string) => {
    const parsed = parseSettingInput(key, raw);
    if (parsed.ok) throw new Error(`accepted ${JSON.stringify(parsed.value)}`);
    return parsed.message;
  };

  it('text keys take the plain text — a phone number with its leading zero intact', () => {
    expect(ok('instapay.handle', '01011010197')).toBe('01011010197');
    expect(ok('contact.whatsapp', '+201011010197')).toBe('+201011010197');
    expect(ok('store.hoursEn', 'Daily, 12pm – 11pm')).toBe('Daily, 12pm – 11pm');
    // A number-looking text stays text: "100" in a text field is not the number 100.
    expect(ok('store.closedMessageEn', '100')).toBe('100');
  });

  it('the old quoted habit still works', () => {
    expect(ok('instapay.handle', '"01011010197"')).toBe('01011010197');
  });

  it('yes/no and numbers become their real types', () => {
    expect(ok('store.open', 'yes')).toBe(true);
    expect(ok('store.open', 'No')).toBe(false);
    expect(ok('store.open', 'true')).toBe(true);
    expect(ok('planning.operatingDaysPerMonth', '26')).toBe(26);
    expect(ok('planning.operatingHoursPerDay', '7.5')).toBe(7.5);
  });

  it('refuses in plain language — never "Value must be valid JSON"', () => {
    const messages = [
      refused('store.open', 'maybe'),
      refused('planning.operatingDaysPerMonth', '26.5'),
      refused('checkout.minOrderMinor', 'a hundred'),
      refused('instapay.handle', '   '),
      refused('some.custom', '{"a": 1,'),
    ];
    for (const message of messages) expect(message).not.toMatch(/JSON/);
    expect(messages[0]).toMatch(/Type yes or no/);
    expect(messages[1]).toMatch(/whole number — no decimal point/);
    expect(messages[2]).toMatch(/amount in pounds/);
    expect(messages[3]).toMatch(/use Delete/);
  });

  // Owner, 2026-10-09: "typing 100 for EGP 100 would set it to EGP 1". Every money key is typed in POUNDS and stored
  // in piastres, like every other admin money field.
  it('every money key is typed in pounds and stored in piastres', () => {
    const money = Object.entries(SETTING_KINDS).filter(([, kind]) => kind === 'money').map(([key]) => key).sort();
    expect(money).toEqual(['checkout.minOrderMinor', 'planning.avgOrderValueMinor', 'planning.boothRentMinor', 'planning.fixedOpexMinor']);
    for (const key of money) {
      expect(ok(key, '100')).toBe(10000);
      expect(ok(key, '45.50')).toBe(4550);
      expect(ok(key, '45.5')).toBe(4550);
      expect(ok(key, '1,250')).toBe(125000);
      expect(ok(key, 'EGP 100')).toBe(10000);
      expect(ok(key, '0.07')).toBe(7);
      expect(refused(key, '45.555')).toMatch(/at most two digits/);
      expect(refused(key, '-5')).toMatch(/amount in pounds/);
    }
    // Every key that ends in "Minor" is a money key — none can slip through as raw piastres.
    expect(Object.keys(SETTING_KINDS).filter((key) => key.endsWith('Minor')).sort()).toEqual(money);
  });

  it('a stored amount reads back in pounds, and the API still takes only whole piastres', () => {
    expect(formatSettingValue(10000, 'checkout.minOrderMinor')).toBe('100');
    expect(formatSettingValue(4550, 'checkout.minOrderMinor')).toBe('45.50');
    expect(formatSettingValue(7, 'checkout.minOrderMinor')).toBe('0.07');
    expect(minorToPounds(125005)).toBe('1250.05');
    expect(settingValueProblem('checkout.minOrderMinor', 10000)).toBeNull();
    expect(settingValueProblem('checkout.minOrderMinor', 100.5)).toMatch(/piastres/);
    expect(settingValueProblem('checkout.minOrderMinor', -1)).toMatch(/negative/);
  });

  it('keeps real JSON working for a key that holds a list or an object', () => {
    expect(ok('some.custom', '{"handle": "@fokak"}')).toEqual({ handle: '@fokak' });
    expect(ok('some.custom', '[1, 2]')).toEqual([1, 2]);
    expect(ok('some.custom', 'plain words')).toBe('plain words');
  });
});

describe('the Settings page', () => {
  beforeEach(() => {
    vi.mocked(adminApiGet).mockResolvedValue({
      items: [{ key: 'instapay.handle', value: '@fokak-REPLACE-ME', updatedAt: '2026-10-05T10:00:00Z' }],
    } as never);
    vi.mocked(adminApiPut).mockReset().mockResolvedValue(undefined as never);
  });

  const renderPage = () =>
    render(
      <AdminToastProvider>
        <AdminConfirmProvider>
          <SettingsPage />
        </AdminConfirmProvider>
      </AdminToastProvider>,
    );

  it('saves a bare phone number as text', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.type(await screen.findByLabelText('Key'), 'instapay.handle');
    await user.type(screen.getByLabelText(/^Value/), '01011010197');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(adminApiPut).toHaveBeenCalledWith('/admin/settings/instapay.handle', { value: '01011010197' }));
  });

  it('refuses a bad number without calling the API, and says why plainly', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.type(await screen.findByLabelText('Key'), 'planning.operatingDaysPerMonth');
    await user.type(screen.getByLabelText(/^Value/), '26.5');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/no decimal point/)).toBeInTheDocument();
    expect(adminApiPut).not.toHaveBeenCalled();
  });

  it('the minimum order is typed in pounds: 100 saves EGP 100.00 (10000 piastres), never EGP 1', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.type(await screen.findByLabelText('Key'), 'checkout.minOrderMinor');
    expect(screen.getByText(/In pounds: type 100 for EGP 100\.00/)).toBeInTheDocument();
    await user.type(screen.getByLabelText(/^Value/), '100');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(adminApiPut).toHaveBeenCalledWith('/admin/settings/checkout.minOrderMinor', { value: 10000 }));
  });

  it('a stored minimum order shows as EGP, and Edit starts from pounds', async () => {
    vi.mocked(adminApiGet).mockResolvedValue({
      items: [{ key: 'checkout.minOrderMinor', value: 10000, updatedAt: '2026-10-05T10:00:00Z' }],
    } as never);
    const user = userEvent.setup();
    renderPage();
    expect(await screen.findByText(/EGP\s*100\.00/)).toBeInTheDocument();
    expect(screen.queryByText('10000')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByLabelText(/^Value/)).toHaveValue('100');
  });

  it('shows stored values as a person would type them, and Edit starts from the current one', async () => {
    const user = userEvent.setup();
    renderPage();
    expect(await screen.findByText('@fokak-REPLACE-ME')).toBeInTheDocument();
    expect(screen.queryByText('"@fokak-REPLACE-ME"')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByLabelText('Key')).toHaveValue('instapay.handle');
    expect(screen.getByLabelText(/^Value/)).toHaveValue('@fokak-REPLACE-ME');
  });
});
