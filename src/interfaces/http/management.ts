import express, { type Express } from 'express';

export type ReadinessCheck = () => Promise<unknown>;

/**
 * Probes live on a separate, unpublished port, so the public API keeps requiring a key.
 * Readiness fails while draining, which takes the task out of the load balancer.
 */
export function createManagementApp(checks: readonly ReadinessCheck[], isDraining: () => boolean): Express {
  const app = express();
  app.disable('x-powered-by');
  app.get('/live', (_req, res) => {
    res.json({ status: 'live' });
  });
  app.get('/ready', async (_req, res) => {
    const healthy =
      !isDraining() &&
      (await Promise.all(checks.map((check) => check())).then(
        () => true,
        () => false,
      ));
    res.status(healthy ? 200 : 503).json({ status: healthy ? 'ready' : 'unavailable' });
  });
  return app;
}
