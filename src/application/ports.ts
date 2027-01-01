import type { ApiClient, CallLimits } from '../domain/access/api-client';
import type { Call } from '../domain/calling/call';
import type { CallStateChanged } from '../domain/calling/call-event';
import type { CallOutcome, CallStatus } from '../domain/calling/call-status';

export interface Clock {
  now(): Date;
}

export interface IdGenerator {
  next(): string;
}

export interface OutcomePicker {
  pick(): CallOutcome;
}

export interface IdempotencyToken {
  readonly key: string;
  readonly fingerprint: string;
}

export type AdmissionResult =
  | { readonly kind: 'admitted' }
  | { readonly kind: 'duplicate'; readonly callId: string }
  | { readonly kind: 'conflict' }
  | { readonly kind: 'rejected'; readonly limit: 'cps' | 'concurrency' };

/** Admission must be atomic: limit check and call creation succeed or fail together. */
export interface CallAdmission {
  admit(
    call: Call,
    limits: CallLimits,
    dueAt: Date,
    idempotency?: IdempotencyToken,
  ): Promise<AdmissionResult>;
}

export interface CallReader {
  findById(id: string): Promise<Call | null>;
}

export interface LiveCallStore extends CallReader {
  /** Single round trip; unknown ids are omitted. */
  findByIds(ids: readonly string[]): Promise<Call[]>;
  /** Compare-and-set on status. Returns false when another actor already moved the call. */
  commitTransition(next: Call, expected: CallStatus, dueAt: Date): Promise<boolean>;
  /** Returns false when a recording is already attached. */
  attachRecording(callId: string, recordingKey: string, now: Date): Promise<boolean>;
  history(callId: string): Promise<CallStateChanged[]>;
  findOverdue(before: Date, limit: number): Promise<string[]>;
}

export interface PersistenceMarker {
  readonly id: string;
  readonly version: number;
}

export interface PersistenceOutbox {
  pending(limit: number): Promise<PersistenceMarker[]>;
  acknowledge(markers: readonly PersistenceMarker[]): Promise<void>;
}

export interface AuthThrottle {
  isBlocked(source: string): Promise<boolean>;
  recordFailure(source: string): Promise<void>;
}

export interface RequestAllowance {
  readonly allowed: boolean;
  readonly limit: number;
  readonly remaining: number;
  readonly resetSeconds: number;
}

export interface RequestLimiter {
  consume(clientId: string): Promise<RequestAllowance>;
}

export interface CallRepository extends CallReader {
  saveAll(calls: readonly Call[]): Promise<void>;
}

export interface ApiClientRepository {
  findByKeyHash(keyHash: string): Promise<ApiClient | null>;
}

export interface TransitionScheduler {
  /** Idempotent for a given (call, status) pair. */
  schedule(call: Call, delayMs: number): Promise<void>;
}

export interface RecordingQueue {
  enqueue(callId: string): Promise<void>;
}

export interface RecordingStorage {
  upload(callId: string): Promise<string>;
  urlFor(recordingKey: string): Promise<string>;
}

export interface CallEventStream {
  /** Returns the unsubscribe function. */
  subscribe(callId: string, listener: (event: CallStateChanged) => void): () => void;
}

export interface MetricsSnapshot {
  readonly totalCalls: number;
  readonly activeCalls: number;
  readonly callsPerSecond: number;
  readonly recordingUploads: number;
}

export interface MetricsReader {
  read(): Promise<MetricsSnapshot>;
}
