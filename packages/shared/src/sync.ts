import { z } from 'zod';
import { assessmentValueInputSchema, identifiesMatchEvent, unidentifiedMatchEventIssue } from './performance.js';
import { calendarDateSchema, optionalCalendarDateSchema, storedDecimalSchema, timestampSchema } from './validation.js';

const optionalText = z.string().trim().max(500).nullable().optional();

export const syncTransactionTypeSchema = z.enum([
  'attendance.upsert',
  'assessment.submit',
  'match.event',
  'match.event.reversal',
  'evaluation.submit',
  'availability.upsert',
  'injury.upsert',
]);
export type SyncTransactionType = z.infer<typeof syncTransactionTypeSchema>;

export const attendanceUpsertPayloadSchema = z
  .object({
    sessionId: z.string().uuid(),
    playerId: z.string().uuid(),
    status: z.string().trim().min(1).max(80),
    remarks: optionalText,
    expectedUpdatedAt: timestampSchema.nullable().optional(),
  })
  .strict();

export const assessmentSubmitPayloadSchema = z
  .object({
    id: z.string().uuid().optional(),
    templateVersionId: z.string().uuid(),
    playerId: z.string().uuid(),
    notes: optionalText,
    recordedAt: timestampSchema.optional(),
    values: z.array(assessmentValueInputSchema).min(1),
  })
  .strict();

export const evaluationSubmitPayloadSchema = assessmentSubmitPayloadSchema;

export const matchEventPayloadSchema = z
  .object({
    id: z.string().uuid().optional(),
    fixtureId: z.string().uuid(),
    playerId: z.string().uuid(),
    parameterVersionId: z.string().uuid().optional(),
    eventCode: z.string().trim().max(80).optional(),
    period: z.string().trim().max(40).nullable().optional(),
    numericValue: storedDecimalSchema.nullable().optional(),
    recordedAt: timestampSchema.optional(),
  })
  .strict()
  .refine(identifiesMatchEvent, unidentifiedMatchEventIssue);

export const matchEventReversalPayloadSchema = z
  .object({
    id: z.string().uuid().optional(),
    reversesClientTransactionId: z.string().uuid().optional(),
    reversesServerId: z.string().uuid().optional(),
    recordedAt: timestampSchema.optional(),
  })
  .strict()
  .refine((value) => Boolean(value.reversesClientTransactionId || value.reversesServerId), {
    message: 'reversesClientTransactionId or reversesServerId is required.',
  });

export const availabilityUpsertPayloadSchema = z
  .object({
    id: z.string().uuid().optional(),
    playerId: z.string().uuid(),
    status: z.string().trim().min(1).max(80),
    effectiveOn: calendarDateSchema,
    notes: optionalText,
    expectedUpdatedAt: timestampSchema.nullable().optional(),
  })
  .strict();

export const injuryUpsertPayloadSchema = z
  .object({
    id: z.string().uuid().optional(),
    playerId: z.string().uuid(),
    injuryTypeId: z.string().uuid().nullable().optional(),
    occurredOn: calendarDateSchema,
    severity: z.enum(['minor', 'moderate', 'severe']).optional(),
    expectedReturnOn: optionalCalendarDateSchema,
    notes: optionalText,
    status: z.string().trim().min(1).max(80).optional(),
    expectedUpdatedAt: timestampSchema.nullable().optional(),
  })
  .strict();

export const syncTransactionSchema = z
  .object({
    clientTransactionId: z.string().uuid(),
    type: z.string().trim().min(1).max(80),
    occurredAt: z.string().optional(),
    squadId: z.string().uuid().optional(),
    payload: z.record(z.unknown()),
  })
  .strict();

export const syncTransactionsRequestSchema = z
  .object({
    transactions: z.array(syncTransactionSchema).min(1).max(100),
  })
  .strict();

export type SyncTransaction = z.infer<typeof syncTransactionSchema>;
export type SyncTransactionsRequest = z.infer<typeof syncTransactionsRequestSchema>;
export type AttendanceUpsertPayload = z.infer<typeof attendanceUpsertPayloadSchema>;
export type AssessmentSubmitPayload = z.infer<typeof assessmentSubmitPayloadSchema>;
export type MatchEventPayload = z.infer<typeof matchEventPayloadSchema>;
export type MatchEventReversalPayload = z.infer<typeof matchEventReversalPayloadSchema>;
export type AvailabilityUpsertPayload = z.infer<typeof availabilityUpsertPayloadSchema>;
export type InjuryUpsertPayload = z.infer<typeof injuryUpsertPayloadSchema>;
