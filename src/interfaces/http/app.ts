import compression from 'compression';
import express, { type Express } from 'express';
import helmet from 'helmet';
import type { Logger } from 'pino';
import type { MetricsReader, RequestLimiter } from '../../application/ports';
import type { Authenticator } from '../auth/authenticator';
import { authentication } from './middleware/authentication';
import { errorHandler, notFound } from './middleware/errors';
import { requestContext } from './middleware/request-context';
import { requestLogger } from './middleware/request-logger';
import { requestLimit } from './middleware/request-limit';
import { callRoutes, type CallRouteDependencies } from './routes/calls.routes';
import { metricsRoutes } from './routes/metrics.routes';

export interface AppDependencies extends CallRouteDependencies {
  authenticator: Authenticator;
  metrics: MetricsReader;
  limiter: RequestLimiter;
  trustProxyHops: number;
  logger: Logger;
}

export function createApp(deps: AppDependencies): Express {
  const app = express();
  app.set('trust proxy', deps.trustProxyHops);
  app.use(
    helmet(),
    requestContext,
    requestLogger(deps.logger),
    compression({ threshold: 1024 }),
    authentication(deps.authenticator),
    requestLimit(deps.limiter),
  );
  app.use('/calls', callRoutes(deps));
  app.use('/metrics', metricsRoutes(deps.metrics));
  app.use(notFound);
  app.use(errorHandler(deps.logger));
  return app;
}
