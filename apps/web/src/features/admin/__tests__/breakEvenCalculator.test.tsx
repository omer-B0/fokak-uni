import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminApiError } from '../../../lib/adminApiError';
import { adminApiGet, adminApiPut } from '../../../lib/adminApiClient';
import { AdminToastProvider } from '../../../components/admin/Toast';
import BreakEvenCalculatorPage from '../BreakEvenCalculatorPage';

// Owner, 2026-10-09: "a planning tool that says I break even at EGP 600 a month instead of 60,000 is worse than
// anything the payment review found". The page stored pounds in piastre keys and displayed them as piastres.

vi.mock('../../../lib/adminApiClient', async () => {
  const actual = await vi.importActual<typeof import('../../../lib/adminApiClient')>('../../../lib/adminApiClient');
  return { ...actual, adminApiGet: vi.fn(), adminApiPut: vi.fn() };
});

const notFound = () => Promise.reject(new AdminApiError(404, 'Setting not found', { error: { code: 'SETTING_NOT_FOUND' } }));

function storedSettings(values: Record<string, unknown>) {
  vi.mocked(adminApiGet).mockImplementation(((path: string) => {
    const key = decodeURIComponent(path.replace('/admin/settings/', ''));
    return key in values ? Promise.resolve({ key, value: values[key], updatedAt: '2026-10-09T00:00:00Z' }) : notFound();
  }) as never);
}

const renderPage = () =>
  render(
    <AdminToastProvider>
      <BreakEvenCalculatorPage />
    </AdminToastProvider>,
  );

// The Conservative column is the first scenario (50% margin).
const row = (label: string) => screen.getByText(label).closest('tr')!;
const conservative = (label: string) => within(row(label)).getAllByRole('cell')[1]!.textContent;

describe('the Break-Even Calculator', () => {
  beforeEach(() => {
    vi.mocked(adminApiGet).mockReset();
    vi.mocked(adminApiPut).mockReset().mockResolvedValue({ items: [] } as never);
  });

  it('EGP 30,000 of monthly costs at a 50% margin needs EGP 60,000 a month — not EGP 600', async () => {
    storedSettings({});
    const user = userEvent.setup();
    renderPage();
    await user.type(await screen.findByLabelText('Fixed monthly OPEX (EGP)'), '30000');
    await user.type(screen.getByLabelText('Operating days/month'), '30');
    await user.type(screen.getByLabelText('Operating hours/day'), '10');
    await user.type(screen.getByLabelText('Average order value (EGP)'), '100');

    expect(conservative('Revenue needed / month')).toMatch(/EGP\s*60,000\.00/);
    expect(conservative('Revenue needed / day')).toMatch(/EGP\s*2,000\.00/);
    expect(conservative('Transactions / day')).toBe('20.0');
    expect(conservative('Transactions / hour')).toBe('2.00');
  });

  it('stored piastres come back as pounds in the fields', async () => {
    storedSettings({ 'planning.fixedOpexMinor': 3_000_000, 'planning.avgOrderValueMinor': 4550, 'planning.operatingDaysPerMonth': 26 });
    renderPage();
    expect(await screen.findByLabelText('Fixed monthly OPEX (EGP)')).toHaveValue(30000);
    expect(screen.getByLabelText('Average order value (EGP)')).toHaveValue(45.5);
    expect(screen.getByLabelText('Operating days/month')).toHaveValue(26);
  });

  it('saves all five in ONE request, amounts in piastres (cents included), an empty field as not set', async () => {
    storedSettings({});
    const user = userEvent.setup();
    renderPage();
    await user.type(await screen.findByLabelText('Fixed monthly OPEX (EGP)'), '30000');
    await user.type(screen.getByLabelText('Booth rent (EGP)'), '5000');
    await user.type(screen.getByLabelText('Operating days/month'), '26');
    await user.type(screen.getByLabelText('Average order value (EGP)'), '45.50');
    await user.click(screen.getByRole('button', { name: 'Save assumptions' }));

    await waitFor(() => expect(adminApiPut).toHaveBeenCalledTimes(1));
    expect(adminApiPut).toHaveBeenCalledWith('/admin/settings', {
      values: {
        'planning.fixedOpexMinor': 3_000_000,
        'planning.boothRentMinor': 500_000,
        'planning.operatingDaysPerMonth': 26,
        'planning.operatingHoursPerDay': null,
        'planning.avgOrderValueMinor': 4550,
      },
    });
  });

  it('a bad field is named under itself and NOTHING is sent', async () => {
    storedSettings({});
    const user = userEvent.setup();
    renderPage();
    await user.type(await screen.findByLabelText('Average order value (EGP)'), '45.555');
    await user.type(screen.getByLabelText('Operating days/month'), '26.5');
    await user.click(screen.getByRole('button', { name: 'Save assumptions' }));

    expect(await screen.findByText(/Nothing was saved — fix the highlighted field/)).toBeInTheDocument();
    expect(screen.getByText(/at most two digits after the point/)).toBeInTheDocument();
    expect(screen.getByText(/whole number — no decimal point/)).toBeInTheDocument();
    expect(adminApiPut).not.toHaveBeenCalled();
  });

  it('says the REAL reason a save failed — never "settings are OWNER-only" for something else', async () => {
    storedSettings({});
    const user = userEvent.setup();
    renderPage();
    await user.type(await screen.findByLabelText('Operating days/month'), '26');

    vi.mocked(adminApiPut).mockRejectedValueOnce(
      new AdminApiError(400, 'refused', {
        error: { code: 'INVALID_SETTING_VALUE', message: 'Nothing was saved. planning.operatingDaysPerMonth must be a whole number.', details: [{ message: 'planning.operatingDaysPerMonth must be a whole number.' }] },
      }),
    );
    await user.click(screen.getByRole('button', { name: 'Save assumptions' }));
    expect(await screen.findByText('planning.operatingDaysPerMonth must be a whole number.')).toBeInTheDocument();
    expect(screen.queryByText(/OWNER-only/)).not.toBeInTheDocument();

    vi.mocked(adminApiPut).mockRejectedValueOnce(new AdminApiError(403, 'forbidden', { error: { code: 'FORBIDDEN', message: 'Insufficient permissions for this action' } }));
    await user.click(screen.getByRole('button', { name: 'Save assumptions' }));
    expect(await screen.findByText(/needs the owner's account/)).toBeInTheDocument();
  });
});
