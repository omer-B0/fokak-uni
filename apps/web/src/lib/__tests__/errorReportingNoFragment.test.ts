import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reportError } from '../errorReporting';

// NO FRAGMENT AND NO TRACKING CODE REACHES AN ERROR REPORT (owner, 2026-10-25). The lookup token rides after '#' in the
// tracking link so that no server ever sees it; an error report goes to a third-party webhook, so it must not carry the
// token by ANY route — the page address, the message, the stack, or a caller's context. Every assertion is on the
// whole body as sent, never on one field, so a new field cannot become a way round it.
const TOKEN = 'Ab3_dE5-gH7jK9mN1pQ2rS'; // 22 base64url characters, LOOKUP_TOKEN_REGEX's shape
const LINK = `https://fokak.net/orders/track#${TOKEN}`;

function sentBody(fetchMock: ReturnType<typeof vi.fn>): string {
  return (fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string;
}

function expectNoFragment(body: string) {
  expect(body).not.toContain(TOKEN);
  // The only '#' allowed through is the scrubber's own marker.
  expect(body.replaceAll('#[removed]', '')).not.toContain('#');
}

describe('an error report never carries a fragment or a tracking code', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('VITE_ERROR_REPORTING_DSN', 'https://example.com/ingest');
    window.history.pushState({}, '', `/orders/track?ref=abc#${TOKEN}`);
  });

  afterEach(() => {
    window.history.pushState({}, '', '/');
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('sends the page address as origin and path only, while the page itself is the tracking link', async () => {
    expect(window.location.hash).toBe(`#${TOKEN}`);
    reportError(new Error('boom'));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const body = sentBody(fetchMock);
    expectNoFragment(body);
    expect(JSON.parse(body).url).toBe(`${window.location.origin}/orders/track`);
    expect(body).not.toContain('ref=abc');
  });

  it('removes a fragment from the message, the stack and the context', async () => {
    const error = new Error(`Failed to load ${LINK}`);
    error.stack = `Error: Failed to load ${LINK}\n    at track (${LINK}:1:2)`;
    reportError(error, { href: LINK, hash: `#${TOKEN}`, nested: { links: [LINK] } });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const body = sentBody(fetchMock);
    expectNoFragment(body);
    expect(JSON.parse(body).message).toBe('Failed to load https://fokak.net/orders/track#[removed]');
  });

  it('removes a bare tracking code with no "#" in front of it', async () => {
    reportError(new Error(`"${TOKEN}" is not a valid tracking code`), { input: ` ${TOKEN} ` });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expectNoFragment(sentBody(fetchMock));
  });

  it('removes it from a thrown non-Error value too', async () => {
    reportError(LINK);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expectNoFragment(sentBody(fetchMock));
  });

  it('leaves an ordinary report readable', async () => {
    window.history.pushState({}, '', '/cart');
    reportError(new Error('Cannot read properties of undefined (reading "price")'), { source: 'window.onerror' });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const body = JSON.parse(sentBody(fetchMock));
    expect(body.message).toBe('Cannot read properties of undefined (reading "price")');
    expect(body.context).toEqual({ source: 'window.onerror' });
  });
});
