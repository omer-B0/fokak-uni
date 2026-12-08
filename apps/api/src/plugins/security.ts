import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import type { FastifyInstance } from 'fastify';

export function parseAllowedOrigins(corsOrigin: string): string[] {
  return corsOrigin.split(',').map((origin) => origin.trim());
}

export async function registerSecurity(app: FastifyInstance, corsOrigin: string) {
  const origins = parseAllowedOrigins(corsOrigin);

  // CORS_ORIGIN is a fixed allowlist, never a wildcard — with credentials:
  // true, `@fastify/cors` would reject a literal '*' at request time anyway
  // (browsers refuse `Access-Control-Allow-Origin: *` alongside
  // credentialed requests), but failing loudly at startup catches a
  // misconfigured .env before it ever reaches a request.
  if (origins.some((origin) => origin === '*' || origin.length === 0)) {
    throw new Error(
      `CORS_ORIGIN must be a comma-separated list of specific origins, never a wildcard: "${corsOrigin}"`,
    );
  }

  // This API only ever serves JSON — the CSP below is deliberately
  // maximally restrictive (default-src 'none') rather than helmet's
  // browser-page defaults, since there is no HTML/JS/CSS of our own for a
  // relaxed policy to permit.
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
  });
  await app.register(cors, {
    origin: origins,
    credentials: true,
  });
}
