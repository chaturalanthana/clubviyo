import { z } from 'zod';
import { recordStatusSchema } from './master-data.js';

const optionalText = z.string().trim().max(500).nullable().optional();
const money = z.string().regex(/^\d+(\.\d{1,2})?$/, 'Enter a valid amount.');

export const playerDocumentSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(200),
  category: z.string().min(1).max(60),
  mimeType: z.string().max(120),
  size: z.number().int().nonnegative(),
  dataUrl: z.string().min(1),
  uploadedAt: z.string(),
});

export type PlayerDocument = z.infer<typeof playerDocumentSchema>;

export const playerFamilyMemberSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  relationship: z.string(),
  phone: z.string(),
  email: z.string(),
});

export const playerSchema = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  dateOfBirth: z.string().nullable().optional(),
  positionId: z.string().uuid().nullable().optional(),
  squadId: z.string().uuid().nullable().optional(),
  jerseyNumber: z.string().trim().max(8).nullable().optional(),
  heightCm: z.coerce.number().int().min(50).max(250).nullable().optional(),
  weightKg: z.coerce.number().min(20).max(250).nullable().optional(),
  medicalNotes: optionalText,
  guardianName: optionalText,
  guardianPhone: optionalText,
  guardianEmail: z.string().email().nullable().optional().or(z.literal('')),
  familyMembers: z.array(playerFamilyMemberSchema).optional(),
  phone: optionalText,
  email: z.string().email().nullable().optional().or(z.literal('')),
  photoData: z.string().nullable().optional(),
  documents: z.array(playerDocumentSchema).optional(),
  status: recordStatusSchema.optional(),
});

export const squadSchema = z.object({
  name: z.string().trim().min(1).max(120),
  ageGroupId: z.string().uuid().nullable().optional(),
  seasonId: z.string().uuid().nullable().optional(),
  sportId: z.string().uuid().nullable().optional(),
  status: recordStatusSchema.optional(),
});
export const updateSquadSchema = squadSchema.partial();
export type UpdateSquad = z.infer<typeof updateSquadSchema>;

export const staffSchema = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  staffRoleId: z.string().uuid().nullable().optional(),
  phone: optionalText,
  email: z.string().email().nullable().optional().or(z.literal('')),
  squadIds: z.array(z.string().uuid()).optional(),
  userId: z.string().uuid().nullable().optional(),
  documents: z.array(playerDocumentSchema).optional(),
  status: recordStatusSchema.optional(),
});

export const fixtureSchema = z.object({
  seasonId: z.string().uuid().nullable().optional(),
  competitionId: z.string().uuid().nullable().optional(),
  squadId: z.string().uuid().nullable().optional(),
  opponentId: z.string().uuid().nullable().optional(),
  venueId: z.string().uuid().nullable().optional(),
  homeAway: z.enum(['home', 'away']),
  kickoffAt: z.string().min(8),
  period: z.string().trim().max(40).nullable().optional(),
  status: z.enum(['scheduled', 'played', 'cancelled']).optional(),
});

export const matchResultSchema = z.object({
  homeScore: z.coerce.number().int().min(0),
  awayScore: z.coerce.number().int().min(0),
  notes: optionalText,
  scorers: z
    .array(
      z.object({
        playerId: z.string().uuid(),
        tries: z.coerce.number().int().min(0).default(0),
        conversions: z.coerce.number().int().min(0).default(0),
        penalties: z.coerce.number().int().min(0).default(0),
        dropGoals: z.coerce.number().int().min(0).default(0),
        yellowCards: z.coerce.number().int().min(0).default(0),
        redCards: z.coerce.number().int().min(0).default(0),
      }),
    )
    .optional(),
  playerIds: z.array(z.string().uuid()).optional(),
});

export const trainingSessionSchema = z.object({
  squadId: z.string().uuid(),
  venueId: z.string().uuid().nullable().optional(),
  startsAt: z.string().min(8),
  notes: optionalText,
});

export const attendanceSchema = z.object({
  records: z.array(
    z.object({
      playerId: z.string().uuid(),
      status: z.string().trim().min(1).max(80),
      remarks: z.string().trim().max(500).nullable().optional(),
      expectedUpdatedAt: z.string().nullable().optional(),
    }),
  ),
});

export const injurySchema = z.object({
  playerId: z.string().uuid(),
  injuryTypeId: z.string().uuid().nullable().optional(),
  occurredOn: z.string().min(8),
  severity: z.enum(['minor', 'moderate', 'severe']),
  expectedReturnOn: z.string().nullable().optional(),
  notes: optionalText,
  status: z.string().trim().min(1).max(80).optional(),
});

export const memberSchema = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().max(80).optional().or(z.literal('')),
  email: z.string().email().nullable().optional().or(z.literal('')),
  phone: optionalText,
  address: optionalText,
  designation: optionalText,
  company: optionalText,
  batchYear: z.number().int().min(1900).max(2100).nullable().optional(),
  photoData: z.string().max(3_000_000).nullable().optional(),
  joinedOn: z.string().nullable().optional(),
  emailOptIn: z.boolean().optional(),
  smsOptIn: z.boolean().optional(),
  status: recordStatusSchema.optional(),
});

export const assignSubscriptionSchema = z.object({
  planId: z.string().uuid(),
  startDate: z.string().min(8),
});

export const renewSubscriptionsSchema = z
  .object({
    memberIds: z.array(z.string().uuid()).min(1, 'Select at least one member.').max(100),
    planId: z.string().uuid(),
    paidOn: z.string().min(8),
    paymentMethodId: z.string().uuid().nullable().optional(),
  })
  .strict();

export const recordPaymentSchema = z.object({
  amount: money,
  paidOn: z.string().min(8),
  paymentMethodId: z.string().uuid().nullable().optional(),
  notes: optionalText,
});

export const incomeSchema = z.object({
  categoryId: z.string().uuid(),
  source: z.string().trim().min(1).max(160),
  memberId: z.string().uuid().nullable().optional(),
  playerId: z.string().uuid().nullable().optional(),
  amount: money,
  receivedOn: z.string().min(8),
  paymentMethodId: z.string().uuid().nullable().optional(),
  notes: optionalText,
});

export const expenseSchema = z.object({
  categoryId: z.string().uuid(),
  payee: z.string().trim().min(1).max(160),
  squadId: z.string().uuid().nullable().optional(),
  fixtureId: z.string().uuid().nullable().optional(),
  playerId: z.string().uuid().nullable().optional(),
  staffId: z.string().uuid().nullable().optional(),
  amount: money,
  incurredOn: z.string().min(8),
  paymentMethodId: z.string().uuid().nullable().optional(),
  notes: optionalText,
});

export const notificationTemplateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  channel: z.enum(['email', 'sms']),
  subject: z.string().trim().max(200).nullable().optional(),
  body: z.string().trim().min(1).max(4000),
  triggerKey: z.string().trim().max(80).nullable().optional(),
  status: recordStatusSchema.optional(),
});

export const broadcastSchema = z.object({
  channel: z.enum(['email', 'sms']),
  audience: z.enum(['members', 'squad', 'parents']),
  squadId: z.string().uuid().nullable().optional(),
  subject: z.string().trim().max(200).nullable().optional(),
  body: z.string().trim().min(1).max(4000),
});

export const notificationProvidersSchema = z.object({
  emailFrom: z.string().trim().max(200).nullable().optional(),
  smsSenderId: z.string().trim().max(20).nullable().optional(),
  smsApiUrl: z.string().trim().max(300).nullable().optional(),
});

export type DashboardExpenseSlice = { label: string; amount: string };
export type DashboardPerformancePoint = {
  label: string;
  turnover: string;
  collections: string;
  expenses: string;
};
export type PosDashboardHourlyPoint = { label: string; amount: string; hour?: number };

export type Dashboard = {
  activeMembers: number;
  monthIncome: string;
  monthExpenses: string;
  netBalance: string;
  overdueDues: number;
  memberDonations?: string;
  attendanceRate: number;
  upcomingFixtures: Array<{ id: string; label: string; kickoffAt: string }>;
  recentInjuries: Array<{ id: string; playerName: string; occurredOn: string; status: string }>;
  performance: DashboardPerformancePoint[];
  expenseSlices: DashboardExpenseSlice[];
};
