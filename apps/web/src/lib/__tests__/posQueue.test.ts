import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CreatePosSaleRequest } from '@fokak/shared';
import {
  enqueueSale,
  listRefusedSales,
  markRefusedSaleHandled,
  queueLength,
  queuedSalesForSession,
  retryRefusedSale,
  ringSale,
  saleLineLabels,
  syncQueuedSales,
  unhandledRefusedCount,
} from '../posQueue';

const TILL = '11111111-1111-1111-1111-111111111111';

function makeSale(idempotencyKey: string, cashSessionId = TILL): CreatePosSaleRequest {
  return {
    idempotencyKey,
    cashSessionId,
    locale: 'en',
    paymentMethod: 'CASH',
    items: [{ flavorVariantId: '22222222-2222-2222-2222-222222222222', quantity: 1, unitPriceMinor: 4500 }],
    soldAt: '2026-09-29T12:00:00.000Z',
  };
}

describe('posQueue — offline-first sale recording', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    window.localStorage.clear();
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('ringSale returns the server response and never queues on success', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ order: { id: 'order-1' }, stockWarning: false }), { status: 201 }),
    );

    const result = await ringSale(makeSale('sale-1'));

    expect(result).toEqual({ order: { id: 'order-1' }, stockWarning: false });
    expect(queueLength()).toBe(0);
  });

  it('ringSale queues the sale (never throws) when the network itself fails', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    const result = await ringSale(makeSale('sale-2'));

    expect(result).toBeNull();
    expect(queueLength()).toBe(1);
  });

  it('ringSale does NOT queue a real server rejection — it throws instead', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: { code: 'VARIANT_NOT_FOUND' } }), { status: 404 }));

    await expect(ringSale(makeSale('sale-3'))).rejects.toMatchObject({ status: 404 });
    expect(queueLength()).toBe(0);
  });

  it('syncQueuedSales drains every queued sale once the server accepts them', async () => {
    enqueueSale(makeSale('sale-4'));
    enqueueSale(makeSale('sale-5'));
    // A Response body can only be read once — mockImplementation (a fresh
    // Response per call) rather than mockResolvedValue (the same instance
    // reused) matters here specifically because this test drains TWO
    // queued sales, each triggering its own staffApiPost -> response.json().
    fetchMock.mockImplementation(
      async () => new Response(JSON.stringify({ order: { id: 'x' }, stockWarning: false }), { status: 201 }),
    );

    const result = await syncQueuedSales();

    expect(result).toEqual({ synced: 2, remaining: 0, refused: 0 });
    expect(queueLength()).toBe(0);
  });

  it('syncQueuedSales stops at the first still-offline sale and leaves the rest queued', async () => {
    enqueueSale(makeSale('sale-6'));
    enqueueSale(makeSale('sale-7'));
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    const result = await syncQueuedSales();

    expect(result).toEqual({ synced: 0, remaining: 2, refused: 0 });
    expect(queueLength()).toBe(2);
  });

  // ---- A refused sale is KEPT, never dropped (2026-09-29) ----
  // It used to be removed from the queue with no record: a real sale, rung offline and paid for, could vanish.

  const refusal = (code: string, status = 409) =>
    new Response(JSON.stringify({ error: { code, message: `${code} message` } }), { status });
  const accepted = () => new Response(JSON.stringify({ order: { id: 'x' }, stockWarning: false }), { status: 201 });

  it('a sale the server refuses on sync is moved to the refused store with its reason — not dropped', async () => {
    enqueueSale(makeSale('sale-8'), { '22222222-2222-2222-2222-222222222222': { nameEn: 'Ya Sater — 60g', nameAr: 'يا ساتر — 60g' } });
    fetchMock.mockResolvedValue(refusal('CASH_SESSION_CLOSED'));

    const result = await syncQueuedSales();

    expect(result).toEqual({ synced: 0, remaining: 0, refused: 1 });
    expect(queueLength()).toBe(0);
    const kept = listRefusedSales()[0]!;
    expect(kept.sale).toEqual(makeSale('sale-8'));
    expect(kept).toMatchObject({ status: 409, code: 'CASH_SESSION_CLOSED', handled: null });
    expect(unhandledRefusedCount()).toBe(1);
    // What the lines were survives too, so a person can read the sale later.
    expect(saleLineLabels('sale-8')['22222222-2222-2222-2222-222222222222']?.nameEn).toBe('Ya Sater — 60g');
  });

  it('one refused sale does not hold up the rest of the queue', async () => {
    enqueueSale(makeSale('bad'));
    enqueueSale(makeSale('good'));
    fetchMock.mockResolvedValueOnce(refusal('VARIANT_NOT_FOUND', 404)).mockResolvedValueOnce(accepted());

    const result = await syncQueuedSales();

    expect(result).toEqual({ synced: 1, remaining: 0, refused: 1 });
    expect(listRefusedSales().map((entry) => entry.sale.idempotencyKey)).toEqual(['bad']);
  });

  it.each([
    [401, 'an expired staff session'],
    [429, 'rate limiting'],
    [500, 'a server error'],
    [503, 'the server being down'],
  ])('a %i on sync (%s) is not a refusal: the sale stays queued', async (status) => {
    enqueueSale(makeSale('sale-9'));
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ error: { code: 'X' } }), { status }));

    const result = await syncQueuedSales();

    expect(result).toEqual({ synced: 0, remaining: 1, refused: 0 });
    expect(listRefusedSales()).toEqual([]);
  });

  it('a sale stays queued through repeated offline syncs, then syncs once the connection is back', async () => {
    enqueueSale(makeSale('sale-10'));
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(await syncQueuedSales()).toEqual({ synced: 0, remaining: 1, refused: 0 });
    }
    expect(queuedSalesForSession(TILL)).toBe(1);

    fetchMock.mockReset();
    fetchMock.mockImplementation(async () => accepted());
    expect(await syncQueuedSales()).toEqual({ synced: 1, remaining: 0, refused: 0 });
    expect(queuedSalesForSession(TILL)).toBe(0);
  });

  it('a refused sale can be retried: back into the queue, and gone from the refused store once it syncs', async () => {
    enqueueSale(makeSale('sale-11'));
    fetchMock.mockResolvedValueOnce(refusal('VARIANT_NOT_FOUND', 404));
    await syncQueuedSales();
    expect(unhandledRefusedCount()).toBe(1);

    retryRefusedSale('sale-11');
    expect(queueLength()).toBe(1);
    expect(listRefusedSales()).toEqual([]);

    fetchMock.mockResolvedValueOnce(accepted());
    expect(await syncQueuedSales()).toEqual({ synced: 1, remaining: 0, refused: 0 });
    // The retry sent the same sale — same idempotency key, same time rung — so it can never be recorded twice.
    const body = JSON.parse(fetchMock.mock.calls.at(-1)![1].body as string);
    expect(body).toEqual(makeSale('sale-11'));
    expect(listRefusedSales()).toEqual([]);
  });

  it('a sale refused because its till closed can be recorded in the till that is open now, keeping its sale time', async () => {
    const OPEN_TILL = '33333333-3333-3333-3333-333333333333';
    const original = makeSale('sale-12');
    enqueueSale(original);
    fetchMock.mockResolvedValueOnce(refusal('CASH_SESSION_CLOSED'));
    await syncQueuedSales();

    retryRefusedSale('sale-12', { cashSessionId: OPEN_TILL });
    fetchMock.mockResolvedValueOnce(accepted());
    await syncQueuedSales();

    const body = JSON.parse(fetchMock.mock.calls.at(-1)![1].body as string);
    expect(body).toEqual({ ...original, cashSessionId: OPEN_TILL });
  });

  it('a retried sale refused again comes back to the refused store with the new reason', async () => {
    enqueueSale(makeSale('sale-13'));
    fetchMock.mockResolvedValueOnce(refusal('CASH_SESSION_CLOSED'));
    await syncQueuedSales();
    retryRefusedSale('sale-13');
    fetchMock.mockResolvedValueOnce(refusal('VARIANT_NOT_FOUND', 404));
    await syncQueuedSales();

    expect(listRefusedSales()).toHaveLength(1);
    expect(listRefusedSales()[0]).toMatchObject({ code: 'VARIANT_NOT_FOUND', status: 404 });
  });

  it('marking a refused sale handled needs a note and KEEPS the record; it only stops counting as outstanding', async () => {
    enqueueSale(makeSale('sale-14'));
    fetchMock.mockResolvedValueOnce(refusal('VARIANT_NOT_FOUND', 404));
    await syncQueuedSales();

    expect(() => markRefusedSaleHandled('sale-14', '   ')).toThrow();
    markRefusedSaleHandled('sale-14', 'Entered by hand as a manual sale');

    expect(unhandledRefusedCount()).toBe(0);
    expect(listRefusedSales()).toHaveLength(1);
    expect(listRefusedSales()[0]?.handled?.note).toBe('Entered by hand as a manual sale');
    expect(listRefusedSales()[0]?.sale).toEqual(makeSale('sale-14'));
  });

  it('ringSale queues (never throws) on a server error, which says nothing about the sale', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 502 }));

    expect(await ringSale(makeSale('sale-15'))).toBeNull();
    expect(queueLength()).toBe(1);
  });
});
