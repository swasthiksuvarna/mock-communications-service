import { AdvanceCall } from '../application/use-cases/advance-call';
import { PersistCalls } from '../application/use-cases/persist-calls';
import { ReconcileCalls } from '../application/use-cases/reconcile-calls';
import { UploadRecording } from '../application/use-cases/upload-recording';
import { loadConfig } from '../infrastructure/config';
import { PeriodicTask } from '../interfaces/worker/periodic-task';
import { startWorkers } from '../interfaces/worker/workers';
import { buildContainer, closeContainer, onShutdown, startManagement } from './container';

async function main(): Promise<void> {
  const container = await buildContainer(loadConfig());
  if (container.config.S3_ENDPOINT) await container.storage.ensureBucket();

  const advanceCall = new AdvanceCall(
    container.store,
    container.scheduler,
    container.recordings,
    container.timing,
    container.clock,
  );
  const workers = startWorkers(
    container.queueConnection,
    advanceCall,
    new UploadRecording(container.store, container.storage, container.clock),
    container.logger,
  );

  const persist = new PersistCalls(container.outbox, container.store, container.repository);
  const reconcile = new ReconcileCalls(
    container.store,
    advanceCall,
    container.clock,
    container.config.RECONCILE_INTERVAL_MS,
  );
  const tasks = [
    new PeriodicTask(
      'persist-calls',
      container.config.PERSIST_INTERVAL_MS,
      () => persist.execute(),
      container.logger,
    ),
    new PeriodicTask(
      'reconcile-calls',
      container.config.RECONCILE_INTERVAL_MS,
      () => reconcile.execute(),
      container.logger,
    ),
  ];
  tasks.forEach((task) => task.start());
  container.logger.info('worker started');

  const drain = startManagement(container);

  onShutdown(container.logger, async () => {
    drain();
    await Promise.all(workers.map((worker) => worker.close()));
    await Promise.all(tasks.map((task) => task.stop()));
    await persist.execute();
    await closeContainer(container);
  });
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
