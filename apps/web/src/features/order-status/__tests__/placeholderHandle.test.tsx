import { render, screen } from '@testing-library/react';
import type { OrderSummary } from '@fokak/shared';
import { isPlaceholderSetting } from '@fokak/shared';
import { describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../../i18n/provider';
import PaymentPanel from '../PaymentPanel';

vi.mock('../../../lib/apiClient', () => ({ apiPost: vi.fn() }));

// The InstaPay handle is SNAPSHOTTED on each order, so an order placed while the handle was still the seeded
// "@fokak-REPLACE-ME" carries it forever. The panel omits that line rather than tell a customer to pay it
// (packages/shared/src/lib/placeholders.ts, 2026-09-28).
function order(handle: string): OrderSummary {
  return {
    id: '00000000-0000-0000-0000-000000000001',
    orderNumber: 'FOKAK-000042',
    status: 'PENDING_PAYMENT',
    paymentProvider: 'INSTAPAY_MANUAL',
    paymentStatus: 'UNPAID',
    customerPhone: '01012345678',
    paymentInstructions: { handle, amountMinor: 12000, reference: 'FOKAK-000042' },
    paymentRejectionReason: null,
    subtotalMinor: 12000,
    shippingFeeMinor: 0,
    totalMinor: 12000,
    createdAt: new Date().toISOString(),
    lines: [],
  } as unknown as OrderSummary;
}

const renderPanel = (handle: string) =>
  render(
    <LanguageProvider>
      <PaymentPanel token="AAAAAAAAAAAAAAAAAAAAAA" order={order(handle)} onOrderUpdated={() => {}} />
    </LanguageProvider>,
  );

describe('the InstaPay handle on an order', () => {
  it('is omitted while it is the seeded placeholder — the rest of the instructions stay', () => {
    renderPanel('@fokak-REPLACE-ME');
    expect(screen.queryByText('@fokak-REPLACE-ME')).not.toBeInTheDocument();
    expect(screen.getByText('EGP 120.00')).toBeInTheDocument();
  });

  it('is shown once it is real', () => {
    renderPanel('@fokak');
    expect(screen.getByText('@fokak')).toBeInTheDocument();
  });
});

describe('isPlaceholderSetting', () => {
  it('catches every stand-in the seed writes, and an empty value', () => {
    for (const value of [
      'PLACEHOLDER — Daily, 10am – 10pm',
      'نص مؤقت — يوميًا، من ١٠ صباحًا لـ ١٠ مساءً',
      '@fokak-REPLACE-ME',
      '+201000000000',
      '+20 100 000 0000',
      '',
      '   ',
      null,
      undefined,
    ]) {
      expect(isPlaceholderSetting(value), String(value)).toBe(true);
    }
  });

  it('lets real values through', () => {
    for (const value of ['Daily, 12pm – 11pm', '+201234567890', '@fokak', 'إحنا قافلين دلوقتي — هنرجع بكرة']) {
      expect(isPlaceholderSetting(value), value).toBe(false);
    }
  });
});
