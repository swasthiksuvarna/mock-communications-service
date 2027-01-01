import { Worker, type ConnectionOptions } from 'bullmq';
import type { Logger } from 'pino';
import type { AdvanceCall } from '../../application/use-cases/advance-call';
import type { UploadRecording } from '../../application/use-cases/upload-recording';
import {
  RECORDING_QUEUE,
  TRANSITION_QUEUE,
  type RecordingJob,
  type TransitionJob,
} from '../../infrastructure/queue/bullmq';

export function startWorkers(
  connection: ConnectionOptions,
  advanceCall: AdvanceCall,
  uploadRecording: UploadRecording,
  logger: Logger,
): Worker[] {
  // Separate queues: slow uploads cannot delay state transitions.
  const workers = [
    new Worker<TransitionJob>(
      TRANSITION_QUEUE,
      (job) => advanceCall.execute(job.data.callId, job.data.expected),
      { connection, concurrency: 50 },
    ),
    new Worker<RecordingJob>(RECORDING_QUEUE, (job) => uploadRecording.execute(job.data.callId), {
      connection,
      concurrency: 10,
    }),
  ];
  workers.forEach((worker) => {
    worker.on('failed', (job, error) => logger.warn({ jobId: job?.id, error }, `${worker.name} job failed`));
    worker.on('error', (error) => logger.error({ error }, `${worker.name} worker error`));
  });
  return workers;
}
