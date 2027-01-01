import type { RequestHandler } from 'express';
import type { Logger } from 'pino';
import type { ApiClient } from '../../../domain/access/api-client';

/** One structured line per request. Query strings, headers and bodies are never logged. */
export const requestLogger =
  (logger: Logger): RequestHandler =>
  (req, res, next) => {
    const startedAt = performance.now();
    const path = req.path;
    res.on('finish', () => {
      logger.info(
        {
          requestId: res.locals.requestId as string,
          clientId: (res.locals.client as ApiClient | undefined)?.id,
          method: req.method,
          path,
          status: res.statusCode,
          durationMs: Math.round(performance.now() - startedAt),
        },
        'request completed',
      );
    });
    next();
  };
