export interface CallLimits {
  readonly maxConcurrentCalls: number;
  readonly maxCallsPerSecond: number;
}

export interface ApiClient {
  readonly id: string;
  readonly name: string;
  readonly limits: CallLimits;
}
