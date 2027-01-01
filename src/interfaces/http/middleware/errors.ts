import type { ErrorRequestHandler, RequestHandler } from 'express';
import type { Logger } from 'pino';
import { ZodError, z } from 'zod';
import { DomainError, type ErrorCode } from '../../../domain/calling/errors';

/** Exhaustive: a new error code does not compile until it has a status. */
const STATUS_BY_CODE: Record<ErrorCode, number> = {
  CALL_NOT_FOUND: 404,
  IDEMPOTENCY_CONFLICT: 422,
  INVALID_PHONE_NUMBER: 400,
  INVALID_TRANSITION: 409,
  RATE_LIMIT_EXCEEDED: 429,
};

export const notFound: RequestHandler = (_req, res) => {
  res.status(404).json({ error: 'Not found', code: 'ROUTE_NOT_FOUND' });
};

export const methodNotAllowed =
  (allow: string): RequestHandler =>
  (_req, res) => {
    res.status(405).set('Allow', allow).json({ error: 'Method not allowed', code: 'METHOD_NOT_ALLOWED' });
  };

export const requireJson: RequestHandler = (req, res, next) => {
  if (req.is('application/json')) next();
  else
    res.status(415).json({ error: 'Content-Type must be application/json', code: 'UNSUPPORTED_MEDIA_TYPE' });
};

/** Body-parser errors carry a numeric `status`. */
const clientStatus = (error: unknown): number | undefined => {
  const status = (error as { status?: unknown }).status;
  return typeof status === 'number' && status >= 400 && status < 500 ? status : undefined;
};

/** Maps errors to HTTP once; internal details are logged, never returned. */
export const errorHandler =
  (logger: Logger): ErrorRequestHandler =>
  (error: unknown, _req, res, _next) => {
    if (error instanceof DomainError) {
      const status = STATUS_BY_CODE[error.code];
      if (status === 429) res.set('Retry-After', '1');
      // The 429 body is a fixed contract: exactly `{ error }`.
      res.status(status).json({ error: error.message, ...(status !== 429 && { code: error.code }) });
    } else if (error instanceof ZodError) {
      res
        .status(400)
        .json({ error: 'Validation failed', code: 'VALIDATION_FAILED', details: z.flattenError(error) });
    } else if (clientStatus(error)) {
      res.status(clientStatus(error)!).json({ error: 'Invalid request body', code: 'INVALID_BODY' });
    } else {
      logger.error({ err: error, requestId: res.locals.requestId as string }, 'unhandled request error');
      res.status(500).json({ error: 'Internal server error', code: 'INTERNAL_ERROR' });
    }
  };
