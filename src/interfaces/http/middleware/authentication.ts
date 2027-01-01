import type { RequestHandler } from 'express';
import type { Authenticator } from '../../auth/authenticator';

export const authentication =
  (authenticator: Authenticator): RequestHandler =>
  async (req, res, next) => {
    const result = await authenticator.authenticate(req.header('authorization'), req.ip ?? 'unknown');
    if (result.kind === 'ok') {
      res.locals.client = result.client;
      next();
    } else if (result.kind === 'throttled') {
      res
        .status(429)
        .set('Retry-After', '60')
        .json({ error: 'Too many failed authentication attempts', code: 'AUTH_THROTTLED' });
    } else {
      res
        .status(401)
        .set('WWW-Authenticate', 'Bearer')
        .json({ error: 'Invalid or missing API key', code: 'UNAUTHORIZED' });
    }
  };
