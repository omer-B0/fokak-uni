import type { FastifyRequest } from 'fastify';

// NO QUERY STRING REACHES A LOG OR AN ERROR REPORT (owner, 2026-10-25). Two public endpoints used to take a phone
// number in the query string (/orders/lookup, /orders/team-score/personal), and Fastify's request log writes the full
// URL beside the visitor's IP — so phone numbers sat in Railway's logs (docs/data-inventory.md, e). The phone now
// travels in a POST body; this is the second wall, for ANY query string, present or future: the path is kept, the
// query is dropped and marked, so a log line still says a query was there without saying what it held.
export function withoutQuery(url: string): string {
  const at = url.indexOf('?');
  return at === -1 ? url : `${url.slice(0, at)}?[query removed]`;
}

/** Fastify's own request serializer (fastify/lib/logger-pino.js), with the query string removed from `url`. */
export function logSafeRequest(req: FastifyRequest) {
  const version = req.headers?.['accept-version'];
  return {
    method: req.method,
    url: withoutQuery(req.url),
    version: Array.isArray(version) ? version.join(',') : version,
    host: req.host,
    remoteAddress: req.ip,
    remotePort: req.socket ? req.socket.remotePort : undefined,
  };
}
