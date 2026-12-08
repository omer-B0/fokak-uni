import {
  createOrderRequestSchema,
  egyptianPhoneSchema,
  fullNameSchema,
  guestCustomerSchema,
  normalizeEgyptianPhone,
  normalizeOrderNumberInput,
  lookupTokenSchema,
  shippingAddressInputSchema,
} from '@fokak/shared';
import { describe, expect, it } from 'vitest';

describe('normalizeEgyptianPhone', () => {
  it('leaves an already-canonical local number unchanged', () => {
    expect(normalizeEgyptianPhone('01012345678')).toBe('01012345678');
  });

  it('strips spaces', () => {
    expect(normalizeEgyptianPhone('010 1234 5678')).toBe('01012345678');
  });

  it('converts a +20-prefixed international number to local form', () => {
    expect(normalizeEgyptianPhone('+20 101 234 5678')).toBe('01012345678');
  });

  it('converts a 0020-prefixed international number to local form', () => {
    expect(normalizeEgyptianPhone('0020 101 234 5678')).toBe('01012345678');
  });

  it('strips dashes and parens', () => {
    expect(normalizeEgyptianPhone('(010) 1234-5678')).toBe('01012345678');
  });
});

describe('normalizeOrderNumberInput', () => {
  it.each([
    ['15', 'FOKAK-000015'],
    ['000015', 'FOKAK-000015'],
    ['fokak-000015', 'FOKAK-000015'],
    ['FOKAK-000015', 'FOKAK-000015'],
    ['  15  ', 'FOKAK-000015'],
    ['0000015', 'FOKAK-000015'],
  ])('normalizes %s to %s', (input, expected) => {
    expect(normalizeOrderNumberInput(input)).toBe(expected);
  });

  it('passes non-numeric input through trimmed, unmatched by any real order', () => {
    expect(normalizeOrderNumberInput('  garbage  ')).toBe('garbage');
  });
});

describe('fullNameSchema', () => {
  it('accepts English names', () => {
    expect(fullNameSchema.parse('Ahmed Mohamed')).toBe('Ahmed Mohamed');
  });

  it('accepts Arabic names', () => {
    expect(fullNameSchema.parse('أحمد محمد')).toBe('أحمد محمد');
  });

  it('rejects ASCII digits', () => {
    expect(() => fullNameSchema.parse('Ahmed123')).toThrow();
  });

  it('rejects Arabic-Indic digits', () => {
    expect(() => fullNameSchema.parse('أحمد٣')).toThrow();
  });

  it('rejects empty input', () => {
    expect(() => fullNameSchema.parse('')).toThrow();
  });

  it('rejects a name over the max length', () => {
    expect(() => fullNameSchema.parse('a'.repeat(121))).toThrow();
  });

  it('trims surrounding whitespace', () => {
    expect(fullNameSchema.parse('  Ahmed  ')).toBe('Ahmed');
  });
});

describe('egyptianPhoneSchema', () => {
  it.each(['01012345678', '010 1234 5678', '+20 101 234 5678', '0020 101 234 5678', ' 01012345678 '])(
    'accepts and normalizes %s',
    (input) => {
      expect(egyptianPhoneSchema.parse(input)).toBe('01012345678');
    },
  );

  it.each(['123', '0982', '', '02012345678', '01312345678'])('rejects %s', (input) => {
    expect(() => egyptianPhoneSchema.parse(input)).toThrow();
  });
});

describe('guestCustomerSchema', () => {
  it('accepts a valid guest customer without email', () => {
    const result = guestCustomerSchema.parse({ name: 'Ahmed', phone: '01012345678' });
    expect(result).toEqual({ name: 'Ahmed', phone: '01012345678' });
  });

  it('accepts a valid email', () => {
    const result = guestCustomerSchema.parse({
      name: 'Ahmed',
      phone: '01012345678',
      email: 'ahmed@example.com',
    });
    expect(result.email).toBe('ahmed@example.com');
  });

  it('rejects an invalid email', () => {
    expect(() =>
      guestCustomerSchema.parse({ name: 'Ahmed', phone: '01012345678', email: 'not-an-email' }),
    ).toThrow();
  });

  it('rejects a name containing digits', () => {
    expect(() =>
      guestCustomerSchema.parse({ name: 'Ahmed2', phone: '01012345678' }),
    ).toThrow();
  });
});

describe('shippingAddressInputSchema', () => {
  it('accepts a valid address', () => {
    const result = shippingAddressInputSchema.parse({
      addressLine: '1 Nile St',
      governorate: 'Cairo',
    });
    expect(result.addressLine).toBe('1 Nile St');
  });

  it('rejects an address line over the max length', () => {
    expect(() =>
      shippingAddressInputSchema.parse({
        addressLine: 'a'.repeat(241),
        governorate: 'Cairo',
      }),
    ).toThrow();
  });
});

describe('createOrderRequestSchema notes', () => {
  const base = {
    idempotencyKey: '11111111-1111-1111-1111-111111111111',
    customer: { name: 'Ahmed', phone: '01012345678' },
    shippingAddress: { addressLine: '1 Nile St', governorate: 'Cairo' },
    paymentProvider: 'COD' as const,
    locale: 'en' as const,
    items: [{ kind: 'PRODUCT' as const, flavorVariantId: '22222222-2222-2222-2222-222222222222', quantity: 1 }],
  };

  it('accepts notes within the max length', () => {
    expect(() => createOrderRequestSchema.parse({ ...base, notes: 'Ring the bell' })).not.toThrow();
  });

  it('rejects notes over the max length', () => {
    expect(() => createOrderRequestSchema.parse({ ...base, notes: 'a'.repeat(1001) })).toThrow();
  });
});

// (orderLookupQuerySchema — the order-number + phone lookup — was removed on 2026-10-25; a guest's key is the lookup
// token. normalizeOrderNumberInput keeps its own tests above.)
describe('the lookup token', () => {
  it('accepts exactly 22 base64url characters', () => {
    expect(lookupTokenSchema.parse('AbCdEfGhIjKlMnOpQrStU_')).toBe('AbCdEfGhIjKlMnOpQrStU_');
    for (const bad of ['FOKAK-000015', '01012345678', 'A'.repeat(21), 'A'.repeat(23), 'AbCdEfGhIjKlMnOpQrSt+/']) {
      expect(() => lookupTokenSchema.parse(bad), bad).toThrow();
    }
  });
});

