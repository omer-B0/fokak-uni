import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { adminApiGet, adminApiPatch, adminApiPost } from '../../../lib/adminApiClient';
import { AdminConfirmProvider } from '../../../components/admin/ConfirmDialog';
import { AdminToastProvider } from '../../../components/admin/Toast';
import { isoShopDate } from '../../../lib/formatDate';
import { useAdminAuth } from '../../../stores/adminAuth';
import AdminLayout from '../AdminLayout';
import FundingPage from '../FundingPage';
import PartnersPage, { balanceInWords } from '../PartnersPage';

// FINANCE → PARTNERS (owner, 2026-11-06): OWNER only; capital and balance shown apart; a balance is said in words.

vi.mock('../../../lib/adminApiClient', async () => {
  const actual = await vi.importActual<typeof import('../../../lib/adminApiClient')>('../../../lib/adminApiClient');
  return { ...actual, adminApiGet: vi.fn(), adminApiPost: vi.fn(), adminApiPatch: vi.fn() };
});
vi.mock('../../../stores/adminAuth', () => ({ useAdminAuth: vi.fn() }));

const get = vi.mocked(adminApiGet);
// formatMoney puts a non-breaking space after "EGP"; compare text with plain spaces.
const plain = (text: string | null | undefined) => (text ?? '').replace(/\s/g, ' ');
const post = vi.mocked(adminApiPost);

function signedInAs(role: 'OWNER' | 'STAFF') {
  vi.mocked(useAdminAuth).mockReturnValue({
    state: { status: 'authenticated', admin: { id: 'a', name: 'A', email: 'a@fokak.com', role } },
    refresh: vi.fn(),
    logout: vi.fn(),
  } as never);
}

const HELMY = { id: '00000000-0000-4000-8000-0000000000b1', name: 'Helmy', isActive: true, createdAt: '2026-11-06T10:00:00.000Z' };
const OMAR = { id: '00000000-0000-4000-8000-0000000000a1', name: 'Omar', isActive: true, createdAt: '2026-11-06T10:00:00.000Z' };
const SARA = { id: '00000000-0000-4000-8000-0000000000c1', name: 'Sara', isActive: true, createdAt: '2026-11-06T10:00:00.000Z' };

const BALANCES = {
  pot: { balanceMinor: 421015, fundingMinor: 814000, collectedMinor: 230000, paidFromPotMinor: 533200, reimbursedMinor: 89785 },
  unrecordedPayer: { count: 12, totalMinor: 309600 },
  unattributedFundingMinor: 0,
  partners: [
    { ...HELMY, capitalMinor: 814000, frontedMinor: 0, loanMinor: 0, reimbursedMinor: 0, balanceMinor: 0 },
    { ...OMAR, capitalMinor: 0, frontedMinor: 129070, loanMinor: 0, reimbursedMinor: 89785, balanceMinor: 39285 },
    { ...SARA, capitalMinor: 50000, frontedMinor: 0, loanMinor: 0, reimbursedMinor: 12000, balanceMinor: -12000 },
  ],
};

function renderWithShell(node: React.ReactNode) {
  return render(
    <MemoryRouter>
      <AdminToastProvider>
        <AdminConfirmProvider>{node}</AdminConfirmProvider>
      </AdminToastProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  get.mockImplementation(async (path: string) => {
    if (path === '/admin/finance/partners/balances') return BALANCES as never;
    if (path === '/admin/finance/partners') return { items: [HELMY, OMAR, SARA] } as never;
    if (path === '/admin/finance/reimbursements') return { items: [] } as never;
    if (path === '/admin/finance/partner-options') return { items: [HELMY, OMAR, { ...SARA, isActive: false }] } as never;
    if (path === '/admin/finance/funding') return { items: [] } as never;
    throw new Error(`unexpected GET ${path}`);
  });
});

describe('Finance → Partners', () => {
  it('a balance is always said in words', () => {
    const words = (minor: number, name: string) => {
      const w = balanceInWords(minor, name);
      return { ...w, text: plain(w.text) };
    };
    expect(words(39285, 'Omar')).toEqual({ text: 'Business owes Omar EGP 392.85', tone: 'owed' });
    expect(words(-12000, 'Sara')).toEqual({ text: 'Owes the business EGP 120.00', tone: 'owes' });
    expect(words(0, 'Helmy')).toEqual({ text: 'Settled', tone: 'settled' });
  });

  it('leads with the balance; capital is a separate line, not a column', async () => {
    signedInAs('OWNER');
    renderWithShell(<PartnersPage />);
    expect(plain((await screen.findByTestId('pot-balance')).textContent)).toBe('EGP 4,210.15');
    expect(plain(screen.getByRole('status').textContent)).toMatch(/12 expenses \(EGP 3,096.00\) have no payer recorded/);

    const table = screen.getByRole('columnheader', { name: 'Paid from own pocket' }).closest('table')!;
    // Every partner's lent total is zero, so there is no Lent column; capital is never a column.
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Partner',
      'Balance',
      'Paid from own pocket',
      'Paid back',
    ]);
    const rowOf = (name: string) => within(table).getByText(name).closest('tr')!;
    const sara = rowOf('Sara');
    const cells = within(sara).getAllByRole('cell').map((c) => plain(c.textContent));
    expect(cells).toEqual(['Sara', 'Owes the business EGP 120.00', 'EGP 0.00', 'EGP 120.00']);
    expect(sara.querySelector('[data-balance-tone]')!.getAttribute('data-balance-tone')).toBe('owes');
    const omar = rowOf('Omar');
    expect(plain(omar.querySelector('[data-balance-tone]')!.textContent)).toBe('Business owes Omar EGP 392.85');
    expect(within(rowOf('Helmy')).getByText('Settled')).toBeTruthy();
    expect(within(table).queryByText('EGP 8,140.00')).toBeNull();

    // Capital: its own line below, EVERY partner listed — Omar's zero included — not owed back.
    const capital = plain(screen.getByTestId('partner-capital').textContent);
    expect(capital).toBe('Capital contributed (not owed back): Helmy EGP 8,140.00 · Omar EGP 0.00 · Sara EGP 500.00.');
  });

  it('shows the Lent column again as soon as any partner has lent something', async () => {
    signedInAs('OWNER');
    get.mockImplementation(async (path: string) => {
      if (path === '/admin/finance/partners/balances')
        return {
          ...BALANCES,
          partners: BALANCES.partners.map((p) => (p.name === 'Omar' ? { ...p, loanMinor: 20000, balanceMinor: 59285 } : p)),
        } as never;
      if (path === '/admin/finance/partners') return { items: [HELMY, OMAR, SARA] } as never;
      if (path === '/admin/finance/reimbursements') return { items: [] } as never;
      throw new Error(`unexpected GET ${path}`);
    });
    renderWithShell(<PartnersPage />);
    const table = (await screen.findByRole('columnheader', { name: 'Lent' })).closest('table')!;
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Partner',
      'Balance',
      'Paid from own pocket',
      'Lent',
      'Paid back',
    ]);
    const omar = within(table).getByText('Omar').closest('tr')!;
    expect(within(omar).getAllByRole('cell').map((c) => plain(c.textContent))).toEqual([
      'Omar',
      'Business owes Omar EGP 592.85',
      'EGP 1,290.70',
      'EGP 200.00',
      'EGP 897.85',
    ]);
    expect(plain(screen.getByText(/^Balance = /).textContent)).toBe('Balance = paid from own pocket + lent − paid back.');
  });

  it('lists every partner on the capital line even when all capital is zero; the unattributed note is there, not in the pot', async () => {
    signedInAs('OWNER');
    get.mockImplementation(async (path: string) => {
      if (path === '/admin/finance/partners/balances')
        return {
          ...BALANCES,
          unattributedFundingMinor: 814000,
          partners: BALANCES.partners.map((p) => ({ ...p, capitalMinor: 0 })),
        } as never;
      if (path === '/admin/finance/partners') return { items: [HELMY, OMAR, SARA] } as never;
      if (path === '/admin/finance/reimbursements') return { items: [] } as never;
      throw new Error(`unexpected GET ${path}`);
    });
    renderWithShell(<PartnersPage />);
    const potBlock = (await screen.findByTestId('pot-balance')).parentElement!;
    expect(plain(screen.getByTestId('partner-capital').textContent)).toBe(
      "Capital contributed (not owed back): Helmy EGP 0.00 · Omar EGP 0.00 · Sara EGP 0.00. EGP 8,140.00 of funding is not attributed to a partner (in the pot, not in anyone's capital).",
    );
    // The note appears exactly once on the page — on the capital line, never in the pot block.
    expect(screen.getAllByText(/of funding is not attributed to a partner/)).toHaveLength(1);
    expect(within(potBlock).queryByText(/not attributed/)).toBeNull();
    expect(within(potBlock).getByText('Cash in the pot (Book cash)')).toBeTruthy();
  });

  it('records a reimbursement after a confirmation', async () => {
    signedInAs('OWNER');
    post.mockResolvedValue({} as never);
    renderWithShell(<PartnersPage />);
    await screen.findByTestId('pot-balance');
    await userEvent.selectOptions(screen.getByLabelText('Partner'), OMAR.id);
    await userEvent.type(screen.getByLabelText('Amount (EGP)'), '392.85');
    await userEvent.click(screen.getByRole('button', { name: 'Record reimbursement' }));
    const dialog = await screen.findByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record reimbursement' }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith('/admin/finance/reimbursements', {
        partnerId: OMAR.id,
        date: isoShopDate(new Date()),
        amountMinor: 39285,
        paymentMethod: 'CASH',
        notes: undefined,
      }),
    );
  });

  it('a STAFF admin sees a refusal, and the page asks the API for nothing', () => {
    signedInAs('STAFF');
    renderWithShell(<PartnersPage />);
    expect(screen.getByText('Only an owner can see partner balances.')).toBeTruthy();
    expect(get).not.toHaveBeenCalled();
  });

  it('the sidebar shows Partners to an OWNER only', () => {
    signedInAs('OWNER');
    const { unmount } = render(
      <MemoryRouter>
        <AdminLayout>
          <div />
        </AdminLayout>
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'Partners' }).getAttribute('href')).toBe('/admin/finance/partners');
    unmount();
    signedInAs('STAFF');
    render(
      <MemoryRouter>
        <AdminLayout>
          <div />
        </AdminLayout>
      </MemoryRouter>,
    );
    expect(screen.queryByRole('link', { name: 'Partners' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Expenses' })).toBeTruthy();
  });
});

describe('Funding form (owner, 2026-11-06)', () => {
  it('has a Cairo-today date (never the future), an active-partner dropdown, and no REIMBURSEMENT type', async () => {
    signedInAs('STAFF');
    post.mockResolvedValue({} as never);
    renderWithShell(<FundingPage />);
    const dateInput = (await screen.findByLabelText('Date')) as HTMLInputElement;
    expect(dateInput.value).toBe(isoShopDate(new Date()));
    expect(dateInput.max).toBe(isoShopDate(new Date()));
    const types = within(screen.getByLabelText('Type')).getAllByRole('option').map((o) => o.textContent);
    expect(types).not.toContain('REIMBURSEMENT');
    await waitFor(() => expect(within(screen.getByLabelText('Partner')).getAllByRole('option')).toHaveLength(3));
    expect(within(screen.getByLabelText('Partner')).queryByRole('option', { name: 'Sara' })).toBeNull(); // inactive

    await userEvent.clear(dateInput);
    await userEvent.type(dateInput, '2026-10-12');
    await userEvent.type(screen.getByLabelText('Amount (EGP)'), '3940');
    await userEvent.type(screen.getByLabelText('Source'), 'Helmy cash');
    await userEvent.selectOptions(screen.getByLabelText('Partner'), HELMY.id);
    await userEvent.click(screen.getByRole('button', { name: 'Add funding' }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith(
        '/admin/finance/funding',
        expect.objectContaining({ date: '2026-10-12', amountMinor: 394000, partnerId: HELMY.id, fundingType: 'FOUNDER_CONTRIBUTION' }),
      ),
    );
  });

  it('a row with no partner can have one recorded, after a confirmation; a recorded one shows the name and no control', async () => {
    signedInAs('STAFF');
    const patch = vi.mocked(adminApiPatch);
    patch.mockResolvedValue({} as never);
    const entry = (over: Record<string, unknown>) => ({
      id: '44444444-4444-4444-8444-444444444444',
      date: '2026-10-12T21:00:00.000Z',
      amountMinor: 394000,
      source: 'Original project funding',
      fundingType: 'FOUNDER_CONTRIBUTION',
      notes: null,
      voidedAt: null,
      voidReason: null,
      partnerId: null,
      ...over,
    });
    get.mockImplementation(async (path: string) => {
      if (path === '/admin/finance/partner-options') return { items: [HELMY, OMAR] } as never;
      if (path === '/admin/finance/funding')
        return {
          items: [
            entry({}),
            entry({ id: '55555555-5555-4555-8555-555555555555', source: 'Additional project funding', partnerId: OMAR.id }),
          ],
        } as never;
      throw new Error(`unexpected GET ${path}`);
    });
    renderWithShell(<FundingPage />);

    const recorded = (await screen.findByText('Additional project funding')).closest('tr')!;
    await waitFor(() => expect(within(recorded).getByText('Omar')).toBeTruthy());
    expect(within(recorded).queryByRole('button', { name: 'Set' })).toBeNull();

    const blank = screen.getByText('Original project funding').closest('tr')!;
    const set = within(blank).getByRole('button', { name: 'Set' }) as HTMLButtonElement;
    expect(set.disabled).toBe(true);
    await userEvent.selectOptions(within(blank).getByLabelText('Whose money: Original project funding'), HELMY.id);
    await userEvent.click(set);
    expect(patch).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog.textContent).toMatch(/can't be changed afterwards/);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record whose money' }));
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith('/admin/finance/funding/44444444-4444-4444-8444-444444444444/partner', {
        partnerId: HELMY.id,
      }),
    );
  });
});
