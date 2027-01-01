import type { MetricsSnapshot } from '../../application/ports';
import type { CallView } from '../../application/use-cases/get-call';

/** Response shapes are explicit so internal fields never leak by accident. */
export const presentCall = ({ call, recordingUrl }: CallView) => {
  const snapshot = call.toSnapshot();
  return {
    call_id: snapshot.id,
    from: snapshot.from,
    to: snapshot.to,
    metadata: snapshot.metadata,
    status: snapshot.status,
    recording_url: recordingUrl,
    created_at: snapshot.createdAt.toISOString(),
    updated_at: snapshot.updatedAt.toISOString(),
  };
};

export const presentMetrics = (metrics: MetricsSnapshot) => ({
  total_calls: metrics.totalCalls,
  active_calls: metrics.activeCalls,
  cps: metrics.callsPerSecond,
  uploads: metrics.recordingUploads,
});

export const presentPrometheus = (metrics: MetricsSnapshot): string =>
  (
    [
      ['comms_calls_total', 'counter', 'Calls accepted', metrics.totalCalls],
      ['comms_calls_active', 'gauge', 'Calls not yet completed', metrics.activeCalls],
      ['comms_calls_per_second', 'gauge', 'Calls accepted in the last second', metrics.callsPerSecond],
      ['comms_recording_uploads_total', 'counter', 'Recordings uploaded', metrics.recordingUploads],
    ] as const
  )
    .map(([name, type, help, value]) => `# HELP ${name} ${help}\n# TYPE ${name} ${type}\n${name} ${value}\n`)
    .join('');
