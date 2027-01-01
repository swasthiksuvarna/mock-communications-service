export const CallStatus = {
  Queued: 'QUEUED',
  Ringing: 'RINGING',
  Answered: 'ANSWERED',
  Unanswered: 'UNANSWERED',
  Completed: 'COMPLETED',
} as const;

export type CallStatus = (typeof CallStatus)[keyof typeof CallStatus];

export type CallOutcome = typeof CallStatus.Answered | typeof CallStatus.Unanswered;
