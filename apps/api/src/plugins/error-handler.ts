import type { FastifyInstance } from 'fastify';
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';
import { withoutQuery } from '../lib/logSafeUrl.js';
import { classifyBusy, wasRolledBack } from '../lib/dbErrors.js';
import { AppError } from '../lib/errors.js';

export async function registerErrorHandler(app: FastifyInstance) {
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      reply.status(error.statusCode).send({
        error: {
          code: error.code,
          message: error.message,
          ...(error.details !== undefined ? { details: error.details } : {}),
        },
      });
      return;
    }

    if (hasZodFastifySchemaValidationErrors(error)) {
      reply.status(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Request validation failed',
          details: error.validation,
        },
      });
      return;
    }

    // Fastify raises its own 4xx errors for things a client did wrong before any route runs:
    // a body of the wrong content type (415), malformed or empty JSON (400), an oversized
    // body (413). They used to fall through to the 500 below, which also reported each one to
    // the error channel, so any bot probing the API paged the owner. They are not server faults.
    const clientStatus = (error as { statusCode?: unknown }).statusCode;
    if (typeof clientStatus === 'number' && clientStatus >= 400 && clientStatus < 500) {
      const known: Record<number, { code: string; message: string }> = {
        413: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body is too large' },
        415: { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Send the request body as application/json' },
      };
      const { code, message } = known[clientStatus] ?? { code: 'BAD_REQUEST', message: 'The request could not be understood' };
      reply.status(clientStatus).send({ error: { code, message } });
      return;
    }

    // The database was busy (deadlock, lock_timeout, statement_timeout): retryable, and the response says
    // whether anything was saved — lib/dbErrors.ts. Still reported: it should be rare, and a run of them
    // means something is holding locks.
    const busy = classifyBusy(error);
    if (busy) {
      request.log.warn({ err: error, reason: busy.reason }, 'database busy — answered retryable 503');
      request.server.reportError(error, { url: withoutQuery(request.url), method: request.method, busy: busy.reason });
      reply
        .status(busy.status)
        .header('Retry-After', '2')
        .send({ error: { code: busy.code, message: busy.message, details: { reason: busy.reason, nothingSaved: busy.code === 'BUSY_NOTHING_SAVED' } } });
      return;
    }

    request.log.error(error);
    request.server.reportError(error, { url: withoutQuery(request.url), method: request.method });
    // `nothingSaved` only when it is guaranteed: the failure escaped a transaction, which rolled back.
    // Otherwise the client must not tell anyone nothing was saved (an earlier write may have committed).
    reply.status(500).send({
      error: { code: 'INTERNAL_ERROR', message: 'Something went wrong', details: { nothingSaved: wasRolledBack(error) } },
    });
  });

  app.setNotFoundHandler((_request, reply) => {
    reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Route not found' } });
  });
}
