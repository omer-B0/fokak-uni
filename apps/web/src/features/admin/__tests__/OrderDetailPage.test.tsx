import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { adminApiGet, adminApiPost } from '../../../lib/adminApiClient';
import { AdminConfirmProvider } from '../../../components/admin/ConfirmDialog';
import { AdminToastProvider } from '../../../components/admin/Toast';
import OrderDetailPage from '../OrderDetailPage';

vi.mock('../../../lib/adminApiClient', async () => {
  const actual = await vi.importActual<typeof import('../../../lib/adminApiClient')>(
    '../../../lib/adminApiClient',
  );
  return {
    ...actual,
    adminApiGet: vi.fn(),
    adminApiPost: vi.fn(),
  };
});

const ORDER_ID = 'order-1';
const ATTEMPT_ID = 'attempt-1';

function makeOrder(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: ORDER_ID,
    orderNumber: 'FOKAK-000099',
    placedAt: '2026-08-22T12:00:00.000Z',
    status: 'AWAITING_VERIFICATION',
    paymentProvider: 'INSTAPAY_MANUAL',
    paymentStatus: 'PENDING_REVIEW',
    currency: 'EGP',
    locale: 'en',
    customerName: 'Test Customer',
    customerPhone: '01099999999',
    customerEmail: null,
    shippingAddressLine: '1 Test St',
    shippingGovernorate: 'Cairo',
    shippingCity: null,
    shippingZoneNameEn: 'Cairo & Giza',
    subtotalMinor: 10000,
    shippingFeeMinor: 3000,
    discountMinor: 0,
    totalMinor: 13000,
    notes: null,
    lines: [],
    paymentAttempts: [
      {
        id: ATTEMPT_ID,
        provider: 'INSTAPAY_MANUAL',
        status: 'PENDING_REVIEW',
        amountMinor: 13000,
        reference: 'FOKAK-000099',
        proofUrl: null,
        verifiedByAdminId: null,
        verifiedAt: null,
        createdAt: '2026-08-22T12:01:00.000Z',
      },
    ],
    events: [],
    ...overrides,
  };
}

function renderOrderDetail() {
  return render(
    <AdminToastProvider>
      <AdminConfirmProvider>
        <MemoryRouter initialEntries={[`/admin/orders/${ORDER_ID}`]}>
          <Routes>
            <Route path="/admin/orders/:id" element={<OrderDetailPage />} />
          </Routes>
        </MemoryRouter>
      </AdminConfirmProvider>
    </AdminToastProvider>,
  );
}

describe('OrderDetailPage — rejecting an InstaPay payment attempt', () => {
  let currentOrder: ReturnType<typeof makeOrder>;

  beforeEach(() => {
    currentOrder = makeOrder();
    vi.mocked(adminApiGet).mockImplementation((path: string) => {
      if (path === `/admin/orders/${ORDER_ID}`) return Promise.resolve(currentOrder);
      return Promise.reject(new Error(`unexpected adminApiGet path: ${path}`));
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('keeps "Mark FAILED" disabled — and never calls the API — until a reason is entered', async () => {
    vi.mocked(adminApiPost).mockRejectedValue(new Error('should not be called without a reason'));
    const user = userEvent.setup();
    renderOrderDetail();

    const markFailed = await screen.findByRole('button', { name: 'Mark FAILED' });
    expect(markFailed).toBeDisabled();

    const reasonInput = screen.getByLabelText('Rejection reason (required to mark FAILED)');
    await user.type(reasonInput, 'Amount does not match');
    expect(markFailed).toBeEnabled();

    await user.clear(reasonInput);
    expect(markFailed).toBeDisabled();

    // A disabled button can't be clicked, but assert directly too: the
    // verify endpoint was never hit for either state above.
    expect(adminApiPost).not.toHaveBeenCalled();
  });

  it('rejects the payment attempt once a reason is provided, and reflects the update afterwards', async () => {
    vi.mocked(adminApiPost).mockImplementation((path: string, body?: unknown) => {
      if (path !== `/admin/orders/${ORDER_ID}/payment-attempts/${ATTEMPT_ID}/verify`) {
        return Promise.reject(new Error(`unexpected adminApiPost path: ${path}`));
      }
      const { status, reason } = body as { status: string; reason?: string };
      expect(status).toBe('FAILED');
      expect(reason).toBe('Amount does not match');
      currentOrder = makeOrder({
        status: 'PENDING_PAYMENT',
        paymentStatus: 'FAILED',
        paymentAttempts: [
          { ...currentOrder.paymentAttempts[0], status: 'FAILED' },
        ],
      });
      return Promise.resolve(currentOrder);
    });
    const user = userEvent.setup();
    renderOrderDetail();

    const reasonInput = await screen.findByLabelText('Rejection reason (required to mark FAILED)');
    await user.type(reasonInput, 'Amount does not match');
    const markFailed = screen.getByRole('button', { name: 'Mark FAILED' });
    await user.click(markFailed);

    // Marking a payment failed is destructive enough to get the shared
    // confirm dialog too, on top of the required reason above — confirm it.
    const confirmDialog = await screen.findByRole('alertdialog');
    await user.click(within(confirmDialog).getByRole('button', { name: 'Mark failed' }));

    expect(adminApiPost).toHaveBeenCalledWith(
      `/admin/orders/${ORDER_ID}/payment-attempts/${ATTEMPT_ID}/verify`,
      { status: 'FAILED', reason: 'Amount does not match' },
    );

    // Reloaded order reflects the rejection: status back at PENDING_PAYMENT,
    // and the now-terminal attempt no longer offers Mark PAID/FAILED.
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Mark FAILED' })).not.toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: 'Mark PAID' })).not.toBeInTheDocument();
    const statusHeading = screen.getByText('Status');
    expect(statusHeading.closest('div')).toHaveTextContent('PENDING_PAYMENT');
  });
});

describe('OrderDetailPage — requiring a note to refund an order', () => {
  beforeEach(() => {
    vi.mocked(adminApiGet).mockImplementation((path: string) => {
      if (path === `/admin/orders/${ORDER_ID}`) return Promise.resolve(makeOrder());
      return Promise.reject(new Error(`unexpected adminApiGet path: ${path}`));
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('requires a note only when REFUNDED is selected, and never calls the API without one', async () => {
    vi.mocked(adminApiPost).mockImplementation((path: string) => {
      if (path !== `/admin/orders/${ORDER_ID}/status`) {
        return Promise.reject(new Error(`unexpected adminApiPost path: ${path}`));
      }
      return Promise.reject(new Error('should not be called without a note'));
    });
    const user = userEvent.setup();
    renderOrderDetail();

    const statusSelect = await screen.findByLabelText('New status');
    const updateButton = screen.getByRole('button', { name: 'Update status' });

    // A non-REFUNDED target never requires a note.
    expect(updateButton).toBeEnabled();
    expect(screen.getByText('Note (optional)')).toBeInTheDocument();

    await user.selectOptions(statusSelect, 'REFUNDED');
    expect(updateButton).toBeDisabled();
    const noteInput = screen.getByLabelText('Note (required — how was the customer refunded?)');

    await user.type(noteInput, 'Refunded via InstaPay, ref MANUAL-002');
    expect(updateButton).toBeEnabled();

    await user.clear(noteInput);
    expect(updateButton).toBeDisabled();

    // Switching back off REFUNDED lifts the requirement again.
    await user.selectOptions(statusSelect, 'CANCELLED');
    expect(updateButton).toBeEnabled();
    expect(screen.getByText('Note (optional)')).toBeInTheDocument();

    expect(adminApiPost).not.toHaveBeenCalled();
  });
});

describe('OrderDetailPage — the Items list says WHICH product, not just the size', () => {
  beforeEach(() => {
    vi.mocked(adminApiGet).mockImplementation(async (path: string) => {
      if (path === `/admin/orders/${ORDER_ID}`) {
        return makeOrder({
          lines: [
            // Three different Cookie Fries products. In the real catalog
            // every one of their variants is called "10 pcs", so before the
            // product name was snapshotted these were three identical rows.
            { kind: 'PRODUCT', nameEn: '10 pcs', productNameEn: 'Dallamha', quantity: 1, unitPriceMinor: 3800, lineTotalMinor: 3800 },
            { kind: 'PRODUCT', nameEn: '10 pcs', productNameEn: 'Hat Wa7da', quantity: 1, unitPriceMinor: 3800, lineTotalMinor: 3800 },
            // An order placed before migration 0012 has no product name to
            // show, and must still render rather than showing a stray dash.
            { kind: 'PRODUCT', nameEn: 'Legacy line', quantity: 1, unitPriceMinor: 1000, lineTotalMinor: 1000 },
            {
              kind: 'BOX',
              nameEn: 'Box of 4',
              quantity: 1,
              unitPriceMinor: 10000,
              lineTotalMinor: 10000,
              components: [
                { productNameEn: 'Ya Sater', flavorNameEn: '60g', quantity: 2 },
                { productNameEn: 'Lakhbata', flavorNameEn: '6x6cm', quantity: 2 },
              ],
            },
          ],
        });
      }
      throw new Error(`unexpected adminApiGet path: ${path}`);
    });
  });

  it('names the product beside the variant, so two same-sized lines are distinguishable', async () => {
    renderOrderDetail();

    expect(await screen.findByText('Dallamha — 10 pcs × 1')).toBeInTheDocument();
    expect(screen.getByText('Hat Wa7da — 10 pcs × 1')).toBeInTheDocument();
  });

  it('renders a pre-0012 line with the name it has, and never a dangling separator', async () => {
    renderOrderDetail();

    expect(await screen.findByText('Legacy line × 1')).toBeInTheDocument();
    expect(screen.queryByText(/—\s*Legacy line/)).not.toBeInTheDocument();
  });

  it("lists a box's contents by product, never by the size every one of them shares", async () => {
    renderOrderDetail();

    expect(await screen.findByText('2 × Ya Sater, 2 × Lakhbata')).toBeInTheDocument();
    expect(screen.queryByText('2 × 60g, 2 × 6x6cm')).not.toBeInTheDocument();
  });
});

// THE TRACKING LINK FOR STAFF (owner, 2026-12-02): shown with a Copy button so staff can send it to a customer who lost
// theirs; an order from before tracking links existed says so plainly — never an empty box or a broken link.
describe('OrderDetailPage — the customer\'s tracking link', () => {
  const show = (lookupToken: string | null) => {
    vi.mocked(adminApiGet).mockImplementation((path: string) =>
      path === `/admin/orders/${ORDER_ID}` ? Promise.resolve(makeOrder({ lookupToken })) : Promise.reject(new Error(path)),
    );
    renderOrderDetail();
  };
  afterEach(() => vi.clearAllMocks());

  it('shows the full link and copies it', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    show('AbCdEfGhIjKlMnOpQrStUv');
    const block = await screen.findByText(`${window.location.origin}/orders/track#AbCdEfGhIjKlMnOpQrStUv`);
    expect(block.closest('[data-order-tracking-link]')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/orders/track#AbCdEfGhIjKlMnOpQrStUv`));
    expect(await screen.findByText(/Tracking link copied/)).toBeInTheDocument();
  });

  it('an order from before tracking links: says so plainly, no link and no Copy button', async () => {
    show(null);
    expect(await screen.findByText(/placed before tracking links existed/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy link' })).toBeNull();
    expect(document.querySelector('[data-order-tracking-link]')).toBeNull();
  });
});

