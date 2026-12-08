import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminApiDelete, adminApiPost } from '../adminApiClient';

// A JSON Content-Type on a request with NO body makes Fastify answer 400 before the route runs. The admin client
// sent one on every DELETE, so every admin delete failed with "The request could not be understood" (2026-09-29).
afterEach(() => vi.unstubAllGlobals());

const sentHeaders = () => {
  const fetchMock = vi.fn(async () => ({ ok: true, status: 204, json: async () => ({}), text: async () => '' }));
  vi.stubGlobal('fetch', fetchMock);
  return () => ((fetchMock.mock.calls[0] as unknown[])[1] as RequestInit).headers as Record<string, string>;
};

describe('the admin API client', () => {
  it('sends no JSON Content-Type on a DELETE, which has no body', async () => {
    const headers = sentHeaders();
    await adminApiDelete('/admin/products/x').catch(() => undefined);
    expect(headers()['Content-Type']).toBeUndefined();
  });

  it('still sends it when there is a body', async () => {
    const headers = sentHeaders();
    await adminApiPost('/admin/products', { a: 1 }).catch(() => undefined);
    expect(headers()['Content-Type']).toBe('application/json');
  });
});
