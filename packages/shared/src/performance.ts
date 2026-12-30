import { z } from 'zod';
import { recordStatusSchema } from './master-data.js';

const optionalText = z.string().trim().max(500).nullable().optional();
const codeSchema = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9][a-z0-9_-]*$/i, 'Use letters, numbers, hyphens or underscores.');
const nameSchema = z.string().trim().min(1).max(160);

export const parameterValueTypeSchema = z.enum(['number', 'integer', 'boolean', 'text', 'option', 'rating']);
export type ParameterValueType = z.infer<typeof parameterValueTypeSchema>;

export const scoringMethodSchema = z.enum(['none', 'points', 'linear', 'bands', 'option_map']);
export type ScoringMethod = z.infer<typeof scoringMethodSchema>;

export const templateKindSchema = z.enum(['assessment', 'evaluation', 'match']);
export type TemplateKind = z.infer<typeof templateKindSchema>;

export const scoringBandSchema = z.object({
  min: z.number().optional(),
  max: z.number().optional(),
  score: z.number(),
});

export const scoringConfigSchema = z
  .object({
    points: z.number().optional(),
    higherIsBetter: z.boolean().optional(),
    min: z.number().optional(),
    max: z.number().optional(),
    bands: z.array(scoringBandSchema).optional(),
    optionScores: z.record(z.number()).optional(),
  })
  .strict();
export type ScoringConfig = z.infer<typeof scoringConfigSchema>;

export const createSportSchema = z
  .object({
    code: codeSchema.optional(),
    name: nameSchema,
    status: recordStatusSchema.optional(),
  })
  .strict();
export const updateSportSchema = createSportSchema.partial();

export const createMeasurementUnitSchema = z
  .object({
    code: codeSchema.optional(),
    name: nameSchema,
    symbol: z.string().trim().min(1).max(20),
    status: recordStatusSchema.optional(),
  })
  .strict();
export const updateMeasurementUnitSchema = createMeasurementUnitSchema.partial();

export const optionItemInputSchema = z
  .object({
    id: z.string().uuid().optional(),
    code: codeSchema,
    label: nameSchema,
    sortOrder: z.number().int().min(0).optional(),
    status: recordStatusSchema.optional(),
  })
  .strict();

export const createOptionSetSchema = z
  .object({
    code: codeSchema.optional(),
    name: nameSchema,
    status: recordStatusSchema.optional(),
    items: z.array(optionItemInputSchema).optional(),
  })
  .strict();
export const updateOptionSetSchema = createOptionSetSchema.partial();

export const createOptionItemSchema = optionItemInputSchema.omit({ id: true });
export const updateOptionItemSchema = createOptionItemSchema.partial();

export const parameterDefinitionSchema = z
  .object({
    valueType: parameterValueTypeSchema,
    unitId: z.string().uuid().nullable().optional(),
    optionSetId: z.string().uuid().nullable().optional(),
    minValue: z.number().nullable().optional(),
    maxValue: z.number().nullable().optional(),
    scoringMethod: scoringMethodSchema.optional(),
    scoringConfig: scoringConfigSchema.optional(),
  })
  .strict();

export const createParameterSchema = z
  .object({
    code: codeSchema.optional(),
    name: nameSchema,
    sportId: z.string().uuid().nullable().optional(),
    status: recordStatusSchema.optional(),
    definition: parameterDefinitionSchema,
  })
  .strict();

export const updateParameterSchema = z
  .object({
    name: nameSchema.optional(),
    sportId: z.string().uuid().nullable().optional(),
    status: recordStatusSchema.optional(),
    definition: parameterDefinitionSchema.optional(),
  })
  .strict();

export const templateParameterRefSchema = z
  .object({
    parameterId: z.string().uuid(),
    parameterVersionId: z.string().uuid().optional(),
    required: z.boolean().optional(),
    sortOrder: z.number().int().min(0).optional(),
  })
  .strict();

export const templateDefinitionSchema = z
  .object({
    parameters: z.array(templateParameterRefSchema).min(1),
  })
  .strict();

export const createTemplateSchema = z
  .object({
    code: codeSchema.optional(),
    name: nameSchema,
    kind: templateKindSchema,
    sportId: z.string().uuid().nullable().optional(),
    status: recordStatusSchema.optional(),
    definition: templateDefinitionSchema,
  })
  .strict();

export const updateTemplateSchema = z
  .object({
    name: nameSchema.optional(),
    sportId: z.string().uuid().nullable().optional(),
    status: recordStatusSchema.optional(),
    definition: templateDefinitionSchema.optional(),
  })
  .strict();

export const createPerformanceTargetSchema = z
  .object({
    parameterId: z.string().uuid(),
    squadId: z.string().uuid().nullable().optional(),
    sportId: z.string().uuid().nullable().optional(),
    targetValue: z.number().nullable().optional(),
    minValue: z.number().nullable().optional(),
    maxValue: z.number().nullable().optional(),
    comparison: z.enum(['gte', 'lte', 'between']).optional(),
    status: recordStatusSchema.optional(),
  })
  .strict();
export const updatePerformanceTargetSchema = createPerformanceTargetSchema.partial();

export const matchSquadEntrySchema = z
  .object({
    playerId: z.string().uuid(),
    jerseyNumber: z.string().trim().max(8).nullable().optional(),
  })
  .strict();

export const saveMatchSquadSchema = z
  .object({
    players: z.array(matchSquadEntrySchema),
  })
  .strict();

export const saveMatchRecordersSchema = z
  .object({
    userIds: z.array(z.string().uuid()),
  })
  .strict();

export const assessmentValueInputSchema = z
  .object({
    parameterId: z.string().uuid(),
    parameterVersionId: z.string().uuid().optional(),
    numericValue: z.number().nullable().optional(),
    textValue: z.string().max(2000).nullable().optional(),
    booleanValue: z.boolean().nullable().optional(),
    optionItemId: z.string().uuid().nullable().optional(),
  })
  .strict();

export const submitAssessmentSchema = z
  .object({
    id: z.string().uuid().optional(),
    playerId: z.string().uuid(),
    templateVersionId: z.string().uuid(),
    notes: optionalText,
    recordedAt: z.string().optional(),
    values: z.array(assessmentValueInputSchema).min(1),
  })
  .strict();

export function identifiesMatchEvent(value: { parameterVersionId?: string; eventCode?: string }): boolean {
  return Boolean(value.parameterVersionId || value.eventCode);
}
export const unidentifiedMatchEventIssue = {
  message: 'parameterVersionId or eventCode is required.',
  path: ['parameterVersionId'],
};

export const submitMatchEventSchema = z
  .object({
    id: z.string().uuid().optional(),
    playerId: z.string().uuid(),
    parameterVersionId: z.string().uuid().optional(),
    eventCode: z.string().trim().max(80).optional(),
    period: z.string().trim().max(40).nullable().optional(),
    numericValue: z.number().nullable().optional(),
    recordedAt: z.string().optional(),
  })
  .strict()
  .refine(identifiesMatchEvent, unidentifiedMatchEventIssue);

export const reverseMatchEventSchema = z
  .object({
    id: z.string().uuid().optional(),
    recordedAt: z.string().optional(),
  })
  .strict();

export const upsertAvailabilitySchema = z
  .object({
    id: z.string().uuid().optional(),
    status: z.string().trim().min(1).max(80),
    effectiveOn: z.string().min(8),
    notes: optionalText,
  })
  .strict();

export const injuryUpdateSchema = z
  .object({
    id: z.string().uuid().optional(),
    status: z.string().trim().min(1).max(80).optional(),
    notes: optionalText,
    recordedAt: z.string().optional(),
  })
  .strict();

export const meContextSchema = z.object({
  user: z.object({
    id: z.string().uuid(),
    email: z.string(),
    displayName: z.string(),
    mustChangePassword: z.boolean(),
  }),
  club: z.object({
    id: z.string().uuid(),
    name: z.string(),
    timezone: z.string(),
  }),
  membership: z.object({
    roleId: z.string().uuid(),
    roleKey: z.string(),
    permissions: z.array(z.string()),
    squadScope: z.enum(['all', 'assigned']),
  }),
  squads: z.array(
    z.object({
      id: z.string().uuid(),
      code: z.string(),
      name: z.string(),
      seasonId: z.string().uuid().nullable(),
      sportId: z.string().uuid().nullable(),
      status: z.string(),
    }),
  ),
  seasons: z.array(
    z.object({
      id: z.string().uuid(),
      code: z.string(),
      name: z.string(),
      startDate: z.string(),
      endDate: z.string(),
      status: z.string(),
    }),
  ),
  offlinePolicy: z.object({
    normalAccessHours: z.number().int(),
    medicalAccessHours: z.number().int(),
  }),
  serverTime: z.string(),
});

export type MeContext = z.infer<typeof meContextSchema>;
export type CreateSport = z.infer<typeof createSportSchema>;
export type UpdateSport = z.infer<typeof updateSportSchema>;
export type CreateMeasurementUnit = z.infer<typeof createMeasurementUnitSchema>;
export type CreateOptionSet = z.infer<typeof createOptionSetSchema>;
export type CreateParameter = z.infer<typeof createParameterSchema>;
export type UpdateParameter = z.infer<typeof updateParameterSchema>;
export type CreateTemplate = z.infer<typeof createTemplateSchema>;
export type UpdateTemplate = z.infer<typeof updateTemplateSchema>;
export type CreatePerformanceTarget = z.infer<typeof createPerformanceTargetSchema>;
export type UpdatePerformanceTarget = z.infer<typeof updatePerformanceTargetSchema>;
export type TemplateDefinition = z.infer<typeof templateDefinitionSchema>;
export type SubmitAssessment = z.infer<typeof submitAssessmentSchema>;
export type SubmitMatchEvent = z.infer<typeof submitMatchEventSchema>;
export type UpdateMeasurementUnit = z.infer<typeof updateMeasurementUnitSchema>;
export type UpdateOptionSet = z.infer<typeof updateOptionSetSchema>;
