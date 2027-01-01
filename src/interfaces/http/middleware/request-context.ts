import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';

/** Correlation id for support and logs; responses are per-tenant and must not be cached. */
export const requestContext: RequestHandler = (_req, res, next) => {
  const requestId = randomUUID();
  res.locals.requestId = requestId;
  res.set({ 'X-Request-Id': requestId, 'Cache-Control': 'no-store' });
  next();
};
