import type { RequestHandler } from 'express';
import type { RequestLimiter } from '../../../application/ports';
import type { ApiClient } from '../../../domain/access/api-client';

/** Protects read endpoints too; call creation has its own CPS and concurrency limits. */
export const requestLimit =
  (limiter: RequestLimiter): RequestHandler =>
  async (_req, res, next) => {
    const { allowed, limit, remaining, resetSeconds } = await limiter.consume(
      (res.locals.client as ApiClient).id,
    );
    res.set({
      'RateLimit-Limit': String(limit),
      'RateLimit-Remaining': String(remaining),
      'RateLimit-Reset': String(resetSeconds),
    });
    if (allowed) next();
    else res.status(429).set('Retry-After', String(resetSeconds)).json({ error: 'Rate limit exceeded' });
  };
