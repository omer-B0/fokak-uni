import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { adminApiGet } from '../../../lib/adminApiClient';
import FinanceDashboardPage from '../FinanceDashboardPage';

vi.mock('../../../lib/adminApiClient', async () => {
  const actual = await vi.importActual<typeof import('../../../lib/adminApiClient')>('../../../lib/adminApiClient');
  return { ...actual, adminApiGet: vi.fn() };
});

const STATS = {
  totalFundingMinor: 0,
  totalExpensesMinor: 0,
  bookCashMinor: 0,
  collectedMinor: 48500,
  toCollectMinor: 395000,
  bookedMinor: 443500,
  awaitingPaymentCount: 10,
  heldOnCancelledMinor: 0,
  heldOnCancelledCount: 0,
  latestPhysicalCashMinor: null,
  latestReconciliationDifferenceMinor: null,
};

async function renderPage(overrides: Partial<typeof STATS> = {}) {
  vi.mocked(adminApiGet).mockResolvedValue({ ...STATS, ...overrides });
  render(<FinanceDashboardPage />);
  await screen.findByText('Collected');
}

// The owner-approved layout (2026-09-20): a cash-on-delivery business books far more than it collects, and the
// biggest number nearest the top gets trusted. So: the smallest, most real figure first, all three the same size.
describe('FinanceDashboardPage sales figures', () => {
  beforeEach(() => vi.clearAllMocks());

  it('shows Collected, To collect and Booked, in that order, each saying what it is', async () => {
    await renderPage();
    const labels = ['Collected', 'To collect', 'Booked'].map((label) => screen.getByText(label));
    // Document order is left-to-right order in the grid.
    expect(labels[0]!.compareDocumentPosition(labels[1]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(labels[1]!.compareDocumentPosition(labels[2]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText('Money received, after refunds.')).toBeInTheDocument();
    expect(screen.getByText('Booked but not yet paid.')).toBeInTheDocument();
    expect(screen.getByText('Orders placed and still live, paid or not.')).toBeInTheDocument();
  });

  it('gives the three figures exactly the same size and weight (same card, same grid)', async () => {
    await renderPage();
    const cards = ['Collected', 'To collect', 'Booked'].map((label) => screen.getByText(label).parentElement!);
    const classes = cards.map((card) => card.className);
    expect(new Set(classes).size).toBe(1);
    const values = cards.map((card) => card.children[1]!.className);
    expect(new Set(values).size).toBe(1);
    // ...and all three sit in one row of one grid.
    expect(new Set(cards.map((card) => card.parentElement)).size).toBe(1);
  });

  it('no longer offers a single "Total sales" number, and renames the unpaid count', async () => {
    await renderPage();
    expect(screen.queryByText('Total sales')).not.toBeInTheDocument();
    expect(screen.queryByText('Outstanding receivables')).not.toBeInTheDocument();
    expect(screen.getByText('Orders awaiting payment')).toBeInTheDocument();
    expect(screen.queryByText('Unpaid orders')).not.toBeInTheDocument();
  });

  it('says how much is held on cancelled orders, only when there is any', async () => {
    await renderPage();
    expect(screen.queryByText(/held on/i)).not.toBeInTheDocument();
    vi.clearAllMocks();
    document.body.innerHTML = '';
    await renderPage({ heldOnCancelledMinor: 9000, heldOnCancelledCount: 1 });
    expect(screen.getByText(/held on 1 cancelled order awaiting a refund decision/i)).toBeInTheDocument();
  });
});
