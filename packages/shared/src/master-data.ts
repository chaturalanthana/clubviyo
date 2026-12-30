import { z } from 'zod';
import { calendarDateSchema } from './validation.js';

export const recordStatusSchema = z.enum(['active', 'inactive']);
export type RecordStatus = z.infer<typeof recordStatusSchema>;

const nameSchema = z.string().trim().min(1).max(160);

export const namedRecordSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  name: z.string(),
  status: recordStatusSchema,
  createdAt: z.string(),
});

export const createNamedRecordSchema = z.object({ name: nameSchema }).strict();
export const updateNamedRecordSchema = z
  .object({
    name: nameSchema.optional(),
    status: recordStatusSchema.optional(),
  })
  .strict();

export const nextMasterCodeSchema = z.object({ code: z.string() });

export type NamedRecord = z.infer<typeof namedRecordSchema>;
export type CreateNamedRecord = z.infer<typeof createNamedRecordSchema>;
export type UpdateNamedRecord = z.infer<typeof updateNamedRecordSchema>;
export type NextMasterCode = z.infer<typeof nextMasterCodeSchema>;

export const NAMED_REGISTRIES = [
  { key: 'age-groups', table: 'age_groups', title: 'Age groups', prefix: 'AG' },
  { key: 'player-positions', table: 'player_positions', title: 'Player positions', prefix: 'POS' },
  { key: 'competitions', table: 'competitions', title: 'Competitions', prefix: 'CMP' },
  { key: 'venues', table: 'venues', title: 'Venues', prefix: 'VEN' },
  { key: 'opposition-teams', table: 'opposition_teams', title: 'Opposition teams', prefix: 'OPP' },
  { key: 'staff-roles', table: 'staff_roles', title: 'Staff roles', prefix: 'STR' },
  { key: 'injury-types', table: 'injury_types', title: 'Injury types', prefix: 'INJ' },
  { key: 'income-categories', table: 'income_categories', title: 'Income categories', prefix: 'INC' },
  { key: 'expense-categories', table: 'expense_categories', title: 'Expense categories', prefix: 'EXP' },
  { key: 'payment-methods', table: 'payment_methods', title: 'Payment methods', prefix: 'PAY' },
] as const;

export type NamedRegistryKey = (typeof NAMED_REGISTRIES)[number]['key'];

export const billingCycleSchema = z.enum(['monthly', 'quarterly', 'annual']);
export type BillingCycle = z.infer<typeof billingCycleSchema>;

export const membershipPlanSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  name: z.string(),
  fee: z.string(),
  billingCycle: billingCycleSchema,
  graceDays: z.number().int(),
  status: recordStatusSchema,
  createdAt: z.string(),
});

export const createMembershipPlanSchema = z
  .object({
    name: nameSchema,
    fee: z.string().regex(/^\d+(\.\d{1,2})?$/, 'Enter a valid fee.'),
    billingCycle: billingCycleSchema,
    graceDays: z.coerce.number().int().min(0).max(365),
  })
  .strict();

export const updateMembershipPlanSchema = createMembershipPlanSchema.partial().extend({
  status: recordStatusSchema.optional(),
});

export type MembershipPlan = z.infer<typeof membershipPlanSchema>;
export type CreateMembershipPlan = z.infer<typeof createMembershipPlanSchema>;
export type UpdateMembershipPlan = z.infer<typeof updateMembershipPlanSchema>;

export const seasonSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  name: z.string(),
  startDate: z.string(),
  endDate: z.string(),
  status: recordStatusSchema,
  createdAt: z.string(),
});

export const createSeasonSchema = z
  .object({
    name: nameSchema,
    startDate: calendarDateSchema,
    endDate: calendarDateSchema,
  })
  .strict();

export const updateSeasonSchema = createSeasonSchema.partial().extend({
  status: recordStatusSchema.optional(),
});

export type Season = z.infer<typeof seasonSchema>;
export type CreateSeason = z.infer<typeof createSeasonSchema>;
export type UpdateSeason = z.infer<typeof updateSeasonSchema>;

export const SPORT_MODES = [
  'rugby',
  'cricket',
  'badminton',
  'tennis',
  'football',
  'basketball',
  'swimming',
  'athletics',
] as const;

export type SportMode = (typeof SPORT_MODES)[number];

export const clubSettingsSchema = z.object({
  legalName: z.string().nullable(),
  email: z.string().nullable(),
  mobile: z.string().nullable(),
  addressLine1: z.string().nullable(),
  city: z.string().nullable(),
  country: z.string().nullable(),
  baseCurrency: z.string(),
  financialYearStartMonth: z.number().int(),
  smsSenderId: z.string().nullable(),
  logoData: z.string().nullable(),
  sportMode: z.enum(SPORT_MODES),
  offlineNormalHours: z.number().int(),
  offlineMedicalHours: z.number().int(),
});

export const updateClubSettingsSchema = z
  .object({
    legalName: z.string().trim().max(160).nullable().optional(),
    email: z.string().email().nullable().optional().or(z.literal('')),
    mobile: z.string().trim().max(40).nullable().optional(),
    addressLine1: z.string().trim().max(160).nullable().optional(),
    city: z.string().trim().max(80).nullable().optional(),
    country: z.string().trim().max(80).nullable().optional(),
    baseCurrency: z.string().length(3).optional(),
    financialYearStartMonth: z.coerce.number().int().min(1).max(12).optional(),
    smsSenderId: z.string().trim().max(20).nullable().optional(),
    logoData: z.string().nullable().optional(),
    sportMode: z.enum(SPORT_MODES).optional(),
    offlineNormalHours: z.coerce.number().int().min(1).max(720).optional(),
    offlineMedicalHours: z.coerce.number().int().min(1).max(720).optional(),
  })
  .strict();

export type ClubSettings = z.infer<typeof clubSettingsSchema>;
export type UpdateClubSettings = z.infer<typeof updateClubSettingsSchema>;
