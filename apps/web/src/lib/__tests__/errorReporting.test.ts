import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reportError, warnIfErrorReportingUnconfigured } from '../errorReporting';

describe('reportError', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('is a no-op and never calls fetch when no DSN is configured', () => {
    vi.stubEnv('VITE_ERROR_REPORTING_DSN', '');
    reportError(new Error('boom'));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('POSTs a JSON payload with the error and context when a DSN is configured', async () => {
    vi.stubEnv('VITE_ERROR_REPORTING_DSN', 'https://example.com/ingest');
    reportError(new Error('boom'), { source: 'window.onerror' });

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://example.com/ingest');
    expect(init.method).toBe('POST');
    const body = JSON.parse(init.body as string);
    expect(body).toMatchObject({
      message: 'boom',
      service: 'fokak-web',
      context: { source: 'window.onerror' },
    });
  });

  it('sends `content` and `text` so a bare Discord or Slack webhook accepts it', async () => {
    vi.stubEnv('VITE_ERROR_REPORTING_DSN', 'https://example.com/ingest');
    reportError(new Error('boom'));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const body = JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string);
    expect(body.content).toBe('FOKAK web error: boom');
    expect(body.text).toBe('FOKAK web error: boom');
  });

  it("caps the summary under Discord's 2000-character `content` limit but keeps the full message", async () => {
    vi.stubEnv('VITE_ERROR_REPORTING_DSN', 'https://example.com/ingest');
    const long = 'x'.repeat(5000);
    reportError(new Error(long));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const body = JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string);
    expect(body.content.length).toBeLessThanOrEqual(2000);
    expect(body.text).toBe(body.content);
    expect(body.message).toBe(long);
  });

  it('never throws when the network request fails', () => {
    vi.stubEnv('VITE_ERROR_REPORTING_DSN', 'https://example.com/ingest');
    fetchMock.mockRejectedValue(new Error('network down'));
    expect(() => reportError(new Error('boom'))).not.toThrow();
  });
});

// ERROR REPORTING THAT REPORTS NOTHING MUST NOT LOOK LIKE ERROR REPORTING THAT WORKS.
//
// `fetch` RESOLVES on a 400, so the old `.catch(() => {})` never saw a webhook refusing the payload.
// Reporting is deliberately fire-and-forget — there is no return value to assert on — so this
// console line is the only thing that can tell anyone it failed.
describe('a delivery failure is never silent', () => {
  let errors: string[];

  beforeEach(() => {
    errors = [];
    vi.spyOn(console, 'error').mockImplementation((message: unknown) => {
      errors.push(String(message));
    });
    vi.stubEnv('VITE_ERROR_REPORTING_DSN', 'https://discord.example.com/api/webhooks/123/SUPER-SECRET');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('says so when the endpoint REFUSES the payload (a 400 resolves, it does not throw)', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Cannot send an empty message', { status: 400 })));
    reportError(new Error('boom'));
    await vi.waitFor(() => expect(errors.length).toBe(1));
    expect(errors[0]).toContain('ERROR REPORTING FAILED');
    expect(errors[0]).toContain('HTTP 400');
  });

  it('says so when the request never completes', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Failed to fetch')));
    reportError(new Error('boom'));
    await vi.waitFor(() => expect(errors.length).toBe(1));
    expect(errors[0]).toContain('ERROR REPORTING FAILED');
  });

  it('never prints the DSN itself — it is a secret webhook URL', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 403 })));
    reportError(new Error('boom'));
    await vi.waitFor(() => expect(errors.length).toBe(1));
    expect(errors[0]).not.toContain('SUPER-SECRET');
    expect(errors[0]).toContain('discord.example.com');
  });

  it('stays quiet on success', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);
    reportError(new Error('boom'));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(errors).toEqual([]);
  });
});

// "Configured" and "silently inert" looked identical from the outside until 2026-10-02, and inert is
// what every environment has actually been in — the web reporter has never reported anything.
describe('warnIfErrorReportingUnconfigured', () => {
  let warnings: string[];

  beforeEach(() => {
    warnings = [];
    vi.spyOn(console, 'warn').mockImplementation((message: unknown) => {
      warnings.push(String(message));
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('warns, in a development build, that a browser crash pages nobody', () => {
    vi.stubEnv('DEV', true);
    vi.stubEnv('VITE_ERROR_REPORTING_DSN', '');
    warnIfErrorReportingUnconfigured();
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('VITE_ERROR_REPORTING_DSN');
    // Says the thing that is actually easy to get wrong: it is inlined at BUILD time.
    expect(warnings[0]).toContain('BUILD-TIME');
  });

  it('says nothing once a DSN is configured', () => {
    vi.stubEnv('DEV', true);
    vi.stubEnv('VITE_ERROR_REPORTING_DSN', 'https://example.com/hook');
    warnIfErrorReportingUnconfigured();
    expect(warnings).toEqual([]);
  });

  // In a production build the same fact is said in the BUILD log (vite.config.ts), where whoever
  // deploys would see it — not in every visitor's console, where nobody who can act on it is looking.
  it('says nothing in a production build, whatever the DSN', () => {
    vi.stubEnv('DEV', false);
    vi.stubEnv('VITE_ERROR_REPORTING_DSN', '');
    warnIfErrorReportingUnconfigured();
    expect(warnings).toEqual([]);
  });
});

