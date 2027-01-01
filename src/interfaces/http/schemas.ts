import { z } from 'zod';
import { E164_PATTERN } from '../../domain/calling/phone-number';

const phoneNumber = z.string().regex(E164_PATTERN, 'must be an E.164 number, e.g. +14155550100');

const metadata = z
  .record(z.string(), z.unknown())
  .default({})
  .refine((value) => JSON.stringify(value).length <= 4096, 'must be at most 4096 characters as JSON')
  // PostgreSQL jsonb cannot store NUL; one such row would block the whole persistence batch.
  .refine((value) => !JSON.stringify(value).includes('\\u0000'), 'must not contain NUL characters');

export const createCallSchema = z.strictObject({ from: phoneNumber, to: phoneNumber, metadata });

export const createCallHeadersSchema = z.object({
  'idempotency-key': z
    .string()
    .regex(/^[\x21-\x7e]{1,128}$/, 'must be 1-128 visible ASCII characters')
    .optional(),
});

export const callParamsSchema = z.object({ id: z.uuid('must be a UUID') });

export const metricsQuerySchema = z.strictObject({ format: z.enum(['json', 'prometheus']).optional() });
