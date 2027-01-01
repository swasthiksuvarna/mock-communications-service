import { Router } from 'express';
import type { MetricsReader } from '../../../application/ports';
import { methodNotAllowed } from '../middleware/errors';
import { presentMetrics, presentPrometheus } from '../presenters';
import { metricsQuerySchema } from '../schemas';

export function metricsRoutes(metrics: MetricsReader): Router {
  const router = Router();

  router
    .route('/')
    .get(async (req, res) => {
      const { format } = metricsQuerySchema.parse(req.query);
      const prometheus = format
        ? format === 'prometheus'
        : req.accepts(['json', 'text/plain']) === 'text/plain';
      const snapshot = await metrics.read();
      if (prometheus) res.type('text/plain; version=0.0.4').send(presentPrometheus(snapshot));
      else res.json(presentMetrics(snapshot));
    })
    .all(methodNotAllowed('GET, HEAD'));

  return router;
}
