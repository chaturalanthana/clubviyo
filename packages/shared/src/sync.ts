import { z } from 'zod';
import { assessmentValueInputSchema, identifiesMatchEvent, unidentifiedMatchEventIssue } from './performance.js';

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
    expectedUpdatedAt: z.string().nullable().optional(),
  })
  .strict();

export const assessmentSubmitPayloadSchema = z
  .object({
    id: z.string().uuid().optional(),
    templateVersionId: z.string().uuid(),
    playerId: z.string().uuid(),
    notes: optionalText,
    recordedAt: z.string().optional(),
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
    numericValue: z.number().nullable().optional(),
    recordedAt: z.string().optional(),
  })
  .strict()
  .refine(identifiesMatchEvent, unidentifiedMatchEventIssue);

export const matchEventReversalPayloadSchema = z
  .object({
    id: z.string().uuid().optional(),
    reversesClientTransactionId: z.string().uuid().optional(),
    reversesServerId: z.string().uuid().optional(),
    recordedAt: z.string().optional(),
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
    effectiveOn: z.string().min(8),
    notes: optionalText,
    expectedUpdatedAt: z.string().nullable().optional(),
  })
  .strict();

export const injuryUpsertPayloadSchema = z
  .object({
    id: z.string().uuid().optional(),
    playerId: z.string().uuid(),
    injuryTypeId: z.string().uuid().nullable().optional(),
    occurredOn: z.string().min(8),
    severity: z.enum(['minor', 'moderate', 'severe']).optional(),
    expectedReturnOn: z.string().nullable().optional(),
    notes: optionalText,
    status: z.string().trim().min(1).max(80).optional(),
    expectedUpdatedAt: z.string().nullable().optional(),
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
