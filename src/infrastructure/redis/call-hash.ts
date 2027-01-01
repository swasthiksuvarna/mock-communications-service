import { Call } from '../../domain/calling/call';
import type { CallOutcome, CallStatus } from '../../domain/calling/call-status';

export const toHashFields = (call: Call): string[] => {
  const snapshot = call.toSnapshot();
  return Object.entries({
    id: snapshot.id,
    apiClientId: snapshot.apiClientId,
    from: snapshot.from,
    to: snapshot.to,
    metadata: JSON.stringify(snapshot.metadata),
    outcome: snapshot.outcome,
    status: snapshot.status,
    version: String(snapshot.version),
    createdAt: snapshot.createdAt.toISOString(),
    updatedAt: snapshot.updatedAt.toISOString(),
  }).flat();
};

export const fromHash = (hash: Record<string, string>): Call =>
  Call.rehydrate({
    id: hash.id!,
    apiClientId: hash.apiClientId!,
    from: hash.from!,
    to: hash.to!,
    metadata: JSON.parse(hash.metadata!) as Record<string, unknown>,
    outcome: hash.outcome as CallOutcome,
    status: hash.status as CallStatus,
    version: Number(hash.version),
    recordingKey: hash.recordingKey ?? null,
    createdAt: new Date(hash.createdAt!),
    updatedAt: new Date(hash.updatedAt!),
  });
