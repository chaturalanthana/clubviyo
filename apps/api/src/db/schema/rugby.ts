import {
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from './users.js';
import { tenants } from './tenants.js';
import {
  ageGroups,
  competitions,
  injuryTypes,
  oppositionTeams,
  playerPositions,
  seasons,
  staffRoles,
  venues,
} from './master-data.js';

export const squads = pgTable(
  'squads',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    code: text('code').notNull(),
    name: text('name').notNull(),
    ageGroupId: uuid('age_group_id').references(() => ageGroups.id),
    seasonId: uuid('season_id').references(() => seasons.id),
    sportId: uuid('sport_id'),
    status: text('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('squads_tenant_idx').on(table.tenantId)],
);

export const players = pgTable(
  'players',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    code: text('code').notNull(),
    firstName: text('first_name').notNull(),
    lastName: text('last_name').notNull(),
    dateOfBirth: date('date_of_birth'),
    positionId: uuid('position_id').references(() => playerPositions.id),
    squadId: uuid('squad_id').references(() => squads.id),
    jerseyNumber: text('jersey_number'),
    heightCm: integer('height_cm'),
    weightKg: numeric('weight_kg', { precision: 6, scale: 2 }),
    medicalNotes: text('medical_notes'),
    guardianName: text('guardian_name'),
    guardianPhone: text('guardian_phone'),
    guardianEmail: text('guardian_email'),
    familyMembers: jsonb('family_members')
      .$type<Array<{ id: string; name: string; relationship: string; phone: string; email: string }>>()
      .notNull()
      .default([]),
    phone: text('phone'),
    email: text('email'),
    photoData: text('photo_data'),
    documents: jsonb('documents')
      .$type<Array<{ id: string; name: string; category: string; mimeType: string; size: number; dataUrl: string; uploadedAt: string }>>()
      .notNull()
      .default([]),
    status: text('status').notNull().default('active'),
    searchText: text('search_text').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('players_tenant_search_idx').on(table.tenantId, table.searchText)],
);

export const staff = pgTable(
  'staff',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    code: text('code').notNull(),
    firstName: text('first_name').notNull(),
    lastName: text('last_name').notNull(),
    staffRoleId: uuid('staff_role_id').references(() => staffRoles.id),
    userId: uuid('user_id'),
    phone: text('phone'),
    email: text('email'),
    documents: jsonb('documents').$type<Record<string, unknown>[]>().notNull().default([]),
    status: text('status').notNull().default('active'),
    searchText: text('search_text').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('staff_tenant_search_idx').on(table.tenantId, table.searchText)],
);

export const staffSquads = pgTable(
  'staff_squads',
  {
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    staffId: uuid('staff_id')
      .notNull()
      .references(() => staff.id),
    squadId: uuid('squad_id')
      .notNull()
      .references(() => squads.id),
  },
  (table) => [primaryKey({ columns: [table.staffId, table.squadId] })],
);

export const fixtures = pgTable(
  'fixtures',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    seasonId: uuid('season_id').references(() => seasons.id),
    competitionId: uuid('competition_id').references(() => competitions.id),
    squadId: uuid('squad_id').references(() => squads.id),
    opponentId: uuid('opponent_id').references(() => oppositionTeams.id),
    venueId: uuid('venue_id').references(() => venues.id),
    homeAway: text('home_away').notNull().default('home'),
    kickoffAt: timestamp('kickoff_at', { withTimezone: true }).notNull(),
    period: text('period'),
    status: text('status').notNull().default('scheduled'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('fixtures_tenant_kickoff_idx').on(table.tenantId, table.kickoffAt)],
);

export const matchResults = pgTable('match_results', {
  fixtureId: uuid('fixture_id')
    .primaryKey()
    .references(() => fixtures.id),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id),
  homeScore: integer('home_score').notNull().default(0),
  awayScore: integer('away_score').notNull().default(0),
  notes: text('notes'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const matchSquad = pgTable(
  'match_squad',
  {
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    fixtureId: uuid('fixture_id')
      .notNull()
      .references(() => fixtures.id),
    playerId: uuid('player_id')
      .notNull()
      .references(() => players.id),
    jerseyNumber: text('jersey_number'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.fixtureId, table.playerId] })],
);

export const matchEvents = pgTable('match_events', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id),
  fixtureId: uuid('fixture_id')
    .notNull()
    .references(() => fixtures.id),
  playerId: uuid('player_id')
    .notNull()
    .references(() => players.id),
  tries: integer('tries').notNull().default(0),
  conversions: integer('conversions').notNull().default(0),
  penalties: integer('penalties').notNull().default(0),
  dropGoals: integer('drop_goals').notNull().default(0),
  yellowCards: integer('yellow_cards').notNull().default(0),
  redCards: integer('red_cards').notNull().default(0),
});

export const trainingSessions = pgTable(
  'training_sessions',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    squadId: uuid('squad_id')
      .notNull()
      .references(() => squads.id),
    venueId: uuid('venue_id').references(() => venues.id),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('training_sessions_tenant_starts_idx').on(table.tenantId, table.startsAt)],
);

export const trainingAttendance = pgTable(
  'training_attendance',
  {
    id: uuid('id').notNull().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => trainingSessions.id),
    playerId: uuid('player_id')
      .notNull()
      .references(() => players.id),
    status: text('status').notNull().default('present'),
    remarks: text('remarks'),
    recordedBy: uuid('recorded_by'),
    recordedAt: timestamp('recorded_at', { withTimezone: true }),
    otherEditAt: timestamp('other_edit_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.sessionId, table.playerId] })],
);

export const injuries = pgTable(
  'injuries',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    playerId: uuid('player_id')
      .notNull()
      .references(() => players.id),
    injuryTypeId: uuid('injury_type_id').references(() => injuryTypes.id),
    occurredOn: date('occurred_on').notNull(),
    severity: text('severity').notNull().default('minor'),
    expectedReturnOn: date('expected_return_on'),
    notes: text('notes'),
    status: text('status').notNull().default('open'),
    recordedBy: uuid('recorded_by').references(() => users.id),
    recordedAt: timestamp('recorded_at', { withTimezone: true }),
    otherEditAt: timestamp('other_edit_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('injuries_tenant_status_idx').on(table.tenantId, table.status)],
);
