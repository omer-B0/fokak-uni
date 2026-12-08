import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createErrorReporter, logErrorReportingStatus } from '../errorReporting.js';

describe('createErrorReporter', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('is a no-op and never calls fetch when no DSN is configured', () => {
    const reportError = createErrorReporter(undefined);
    reportError(new Error('boom'));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('POSTs a JSON payload with the error and context to the DSN when configured', async () => {
    const reportError = createErrorReporter('https://example.com/ingest');
    reportError(new Error('boom'), { url: '/orders', method: 'POST' });

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://example.com/ingest');
    expect(init.method).toBe('POST');
    const body = JSON.parse(init.body as string);
    expect(body).toMatchObject({
      message: 'boom',
      service: 'fokak-api',
      context: { url: '/orders', method: 'POST' },
    });
    expect(typeof body.stack).toBe('string');
  });

  // A bare Discord (`content`) or Slack (`text`) incoming webhook answers 400 to a
  // payload without its own field, and the fire-and-forget reporter swallows the
  // 400 — so a regression here would look like working monitoring that reports
  // nothing. Nothing else would catch it.
  it('sends `content` and `text` so a bare Discord or Slack webhook accepts it', async () => {
    createErrorReporter('https://example.com/ingest')(new Error('boom'));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const body = JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string);
    expect(body.content).toBe('FOKAK API error: boom');
    expect(body.text).toBe('FOKAK API error: boom');
  });

  it('caps the summary under Discord\'s 2000-character `content` limit but keeps the full message', async () => {
    const long = 'x'.repeat(5000);
    createErrorReporter('https://example.com/ingest')(new Error(long));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const body = JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string);
    expect(body.content.length).toBeLessThanOrEqual(2000);
    expect(body.text).toBe(body.content);
    expect(body.message).toBe(long);
  });

  it('handles a non-Error value being reported', async () => {
    const reportError = createErrorReporter('https://example.com/ingest');
    reportError('a plain string reason');

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(init.body as string);
    expect(body.message).toBe('a plain string reason');
    expect(body.stack).toBeUndefined();
  });

  it('never throws when the network request fails', () => {
    fetchMock.mockRejectedValue(new Error('network down'));
    const reportError = createErrorReporter('https://example.com/ingest');
    expect(() => reportError(new Error('boom'))).not.toThrow();
  });
});

// ERROR REPORTING THAT REPORTS NOTHING MUST NOT LOOK LIKE ERROR REPORTING THAT WORKS.
//
// `fetch` RESOLVES on a 400, so the old `.catch(() => {})` never saw a webhook refusing the payload
// — the exact failure the `content`/`text` fields exist to avoid, invisible. Nothing else catches it:
// there is no response to assert on, because reporting is deliberately fire-and-forget.
describe('a delivery failure is never silent', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let errors: string[];

  beforeEach(() => {
    errors = [];
    vi.spyOn(console, 'error').mockImplementation((message: unknown) => {
      errors.push(String(message));
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('says so when the endpoint REFUSES the payload (a 400 resolves, it does not throw)', async () => {
    fetchMock = vi.fn().mockResolvedValue(new Response('Cannot send an empty message', { status: 400 }));
    vi.stubGlobal('fetch', fetchMock);
    createErrorReporter('https://discord.example.com/api/webhooks/x')(new Error('boom'));
    await vi.waitFor(() => expect(errors.length).toBe(1));
    expect(errors[0]).toContain('ERROR REPORTING FAILED');
    expect(errors[0]).toContain('HTTP 400');
  });

  it('says so when the request never completes at all', async () => {
    fetchMock = vi.fn().mockRejectedValue(new Error('getaddrinfo ENOTFOUND'));
    vi.stubGlobal('fetch', fetchMock);
    createErrorReporter('https://discord.example.com/api/webhooks/x')(new Error('boom'));
    await vi.waitFor(() => expect(errors.length).toBe(1));
    expect(errors[0]).toContain('ERROR REPORTING FAILED');
    expect(errors[0]).toContain('ENOTFOUND');
  });

  it('never prints the DSN itself — it is a secret webhook URL and this goes to a log', async () => {
    fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 403 }));
    vi.stubGlobal('fetch', fetchMock);
    const dsn = 'https://discord.example.com/api/webhooks/123/SUPER-SECRET-TOKEN';
    createErrorReporter(dsn)(new Error('boom'));
    await vi.waitFor(() => expect(errors.length).toBe(1));
    expect(errors[0]).not.toContain('SUPER-SECRET-TOKEN');
    expect(errors[0]).toContain('discord.example.com');
  });

  it('stays quiet on success', async () => {
    fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);
    createErrorReporter('https://discord.example.com/api/webhooks/x')(new Error('boom'));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(errors).toEqual([]);
  });
});

// Unset is the state every environment has been in since this was written, and nothing said so.
describe('logErrorReportingStatus', () => {
  it('WARNS when no DSN is configured — an uncaught error pages nobody', () => {
    const lines: string[] = [];
    logErrorReportingStatus(undefined, { info: () => {}, warn: (m) => lines.push(m) });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('OFF');
    expect(lines[0]).toContain('ERROR_REPORTING_DSN');
  });

  it('names only the HOST when one is configured, never the secret URL', () => {
    const lines: string[] = [];
    logErrorReportingStatus('https://discord.example.com/api/webhooks/123/SECRET', { info: (m) => lines.push(m), warn: () => {} });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('discord.example.com');
    expect(lines[0]).not.toContain('SECRET');
  });
});

