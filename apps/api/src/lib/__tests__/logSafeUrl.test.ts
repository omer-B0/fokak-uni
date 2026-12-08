import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { logSafeRequest, withoutQuery } from '../logSafeUrl.js';

// Owner, 2026-10-25: a phone number in a query string was written to the request log beside the visitor's IP. No query
// string may reach a log line or an error report.
const here = dirname(fileURLToPath(import.meta.url));
const source = (path: string) => readFileSync(resolve(here, path), 'utf-8');
const PHONE = '01099999999';

describe('no query string reaches a log', () => {
  it('drops the query and marks that one was there', () => {
    expect(withoutQuery(`/orders/lookup?orderNumber=FOKAK-000001&phone=${PHONE}`)).toBe('/orders/lookup?[query removed]');
    expect(withoutQuery('/orders/lookup')).toBe('/orders/lookup');
  });

  it('a real logger with this serializer writes the path and the address, never the phone', () => {
    let written = '';
    const sink = new Writable({ write(chunk, _enc, done) { written += chunk.toString(); done(); } });
    const logger = pino({ serializers: { req: logSafeRequest } }, sink);
    const req = { method: 'GET', url: `/orders/team-score/personal?phone=${PHONE}`, headers: {}, host: 'api.fokak.net', ip: '203.0.113.7', socket: { remotePort: 4242 } };
    logger.info({ req }, 'incoming request');
    expect(written).toContain('/orders/team-score/personal?[query removed]');
    expect(written).toContain('203.0.113.7'); // the client address stays: the proxy-chain check and login review need it
    expect(written).not.toContain(PHONE);
  });

  it('the app logs requests through it, and every error report sends the URL without its query', () => {
    expect(source('../../app.ts')).toContain('serializers: { req: logSafeRequest }');
    for (const file of ['../../plugins/error-handler.ts', '../../modules/accounts/routes.ts']) {
      const s = source(file);
      expect(s).not.toMatch(/reportError\([^)]*url: request\.url/);
      expect(s).toMatch(/url: withoutQuery\(request\.url\)/);
    }
  });
});
