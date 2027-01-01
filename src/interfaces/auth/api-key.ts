import { createHash } from 'node:crypto';

/** API keys are high-entropy random strings, so a fast hash is sufficient (unlike passwords). */
export const hashApiKey = (apiKey: string): string => createHash('sha256').update(apiKey).digest('hex');
