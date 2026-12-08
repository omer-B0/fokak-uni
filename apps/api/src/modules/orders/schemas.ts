import {
  createOrderRequestSchema,
  createOrderResponseSchema,
  orderSummarySchema,
  quoteRequestSchema,
  quoteResponseSchema,
  receiptParamsSchema,
  teamScoreResponseSchema,
  trackOrderRequestSchema,
  trackPaymentProofRequestSchema,
} from '@fokak/shared';

export const quoteCartSchema = {
  body: quoteRequestSchema,
  response: {
    200: quoteResponseSchema,
  },
};

export const createOrderSchema = {
  body: createOrderRequestSchema,
  response: {
    // The order plus its lookup token — the one moment the customer is given it.
    201: createOrderResponseSchema,
  },
};

// A guest's order, by their lookup token (2026-10-25) — in a POST body, never a URL.
export const trackOrderSchema = {
  body: trackOrderRequestSchema,
  response: {
    200: orderSummarySchema,
  },
};

export const trackPaymentProofSchema = {
  body: trackPaymentProofRequestSchema,
  response: {
    200: orderSummarySchema,
  },
};

// FOKAK OS Phase E — public (no auth), but only ever resolves a BOOTH-
// channel order (see orders/service.ts's getReceiptByIdentifier). A
// website order carries real PII (shipping address, phone) that this
// route must never expose without the existing phone-gated lookup.
export const receiptSchema = {
  params: receiptParamsSchema,
  response: {
    200: orderSummarySchema,
  },
};

// Team Cookie vs Team Brownie (post-Phase-8 redesign) — public, read-only.
export const teamScoreSchema = {
  response: {
    200: teamScoreResponseSchema,
  },
};

