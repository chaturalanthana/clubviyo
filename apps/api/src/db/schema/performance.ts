import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { tenants } from './tenants.js';
import { users } from './users.js';
import { seasons } from './master-data.js';
import { fixtures, injuries, players, squads } from './rugby.js';

export const sports = pgTable(
  'sports',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    code: text('code').notNull(),
    name: text('name').notNull(),
    status: text('status').notNull().default('active'),
    searchText: text('search_text').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('sports_tenant_code_unique').on(table.tenantId, table.code),
    index('sports_tenant_search_idx').on(table.tenantId, table.searchText),
  ],
);

export const measurementUnits = pgTable(
  'measurement_units',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    code: text('code').notNull(),
    name: text('name').notNull(),
    symbol: text('symbol').notNull(),
    isDefault: boolean('is_default').notNull().default(false),
    status: text('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique('measurement_units_tenant_code_unique').on(table.tenantId, table.code)],
);

export const optionSets = pgTable(
  'option_sets',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    code: text('code').notNull(),
    name: text('name').notNull(),
    status: text('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique('option_sets_tenant_code_unique').on(table.tenantId, table.code)],
);

export const optionItems = pgTable(
  'option_items',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    optionSetId: uuid('option_set_id')
      .notNull()
      .references(() => optionSets.id),
    code: text('code').notNull(),
    label: text('label').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    status: text('status').notNull().default('active'),
    /** Only meaningful in the attendance_status set. Always false elsewhere. */
    countsTowardAttendance: boolean('counts_toward_attendance').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('option_items_set_code_unique').on(table.optionSetId, table.code),
    index('option_items_set_idx').on(table.tenantId, table.optionSetId),
  ],
);

export const parameters = pgTable(
  'parameters',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    code: text('code').notNull(),
    name: text('name').notNull(),
    sportId: uuid('sport_id').references(() => sports.id),
    status: text('status').notNull().default('active'),
    currentVersionId: uuid('current_version_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique('parameters_tenant_code_unique').on(table.tenantId, table.code)],
);

export const parameterVersions = pgTable(
  'parameter_versions',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    parameterId: uuid('parameter_id')
      .notNull()
      .references(() => parameters.id),
    version: integer('version').notNull(),
    valueType: text('value_type').notNull(),
    unitId: uuid('unit_id').references(() => measurementUnits.id),
    optionSetId: uuid('option_set_id').references(() => optionSets.id),
    minValue: numeric('min_value', { precision: 12, scale: 4 }),
    maxValue: numeric('max_value', { precision: 12, scale: 4 }),
    scoringMethod: text('scoring_method').notNull().default('none'),
    scoringConfig: jsonb('scoring_config').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique('parameter_versions_parameter_version_unique').on(table.parameterId, table.version)],
);

export const templates = pgTable(
  'templates',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    code: text('code').notNull(),
    name: text('name').notNull(),
    kind: text('kind').notNull(),
    sportId: uuid('sport_id').references(() => sports.id),
    status: text('status').notNull().default('active'),
    currentVersionId: uuid('current_version_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique('templates_tenant_code_unique').on(table.tenantId, table.code)],
);

export type TemplateParameterRef = {
  parameterId: string;
  parameterVersionId: string;
  required: boolean;
  sortOrder: number;
};

export type TemplateDefinition = {
  parameters: TemplateParameterRef[];
};

export const templateVersions = pgTable(
  'template_versions',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    templateId: uuid('template_id')
      .notNull()
      .references(() => templates.id),
    version: integer('version').notNull(),
    definition: jsonb('definition').$type<TemplateDefinition>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique('template_versions_template_version_unique').on(table.templateId, table.version)],
);

export const performanceTargets = pgTable(
  'performance_targets',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    parameterId: uuid('parameter_id')
      .notNull()
      .references(() => parameters.id),
    squadId: uuid('squad_id').references(() => squads.id),
    sportId: uuid('sport_id').references(() => sports.id),
    seasonId: uuid('season_id').references(() => seasons.id),
    targetValue: numeric('target_value', { precision: 12, scale: 4 }),
    minValue: numeric('min_value', { precision: 12, scale: 4 }),
    maxValue: numeric('max_value', { precision: 12, scale: 4 }),
    comparison: text('comparison').notNull().default('gte'),
    status: text('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('performance_targets_tenant_idx').on(table.tenantId, table.parameterId)],
);

export const assessments = pgTable(
  'assessments',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    playerId: uuid('player_id')
      .notNull()
      .references(() => players.id),
    squadId: uuid('squad_id').references(() => squads.id),
    templateId: uuid('template_id')
      .notNull()
      .references(() => templates.id),
    templateVersionId: uuid('template_version_id')
      .notNull()
      .references(() => templateVersions.id),
    kind: text('kind').notNull(),
    notes: text('notes'),
    recordedBy: uuid('recorded_by').references(() => users.id),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
    totalScore: numeric('total_score', { precision: 12, scale: 4 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('assessments_player_idx').on(table.tenantId, table.playerId, table.recordedAt)],
);

export const assessmentValues = pgTable(
  'assessment_values',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    assessmentId: uuid('assessment_id')
      .notNull()
      .references(() => assessments.id),
    parameterId: uuid('parameter_id')
      .notNull()
      .references(() => parameters.id),
    parameterVersionId: uuid('parameter_version_id')
      .notNull()
      .references(() => parameterVersions.id),
    numericValue: numeric('numeric_value', { precision: 12, scale: 4 }),
    textValue: text('text_value'),
    booleanValue: boolean('boolean_value'),
    optionItemId: uuid('option_item_id').references(() => optionItems.id),
    score: numeric('score', { precision: 12, scale: 4 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique('assessment_values_assessment_parameter_unique').on(table.assessmentId, table.parameterId)],
);

export const matchPerformanceEvents = pgTable(
  'match_performance_events',
  {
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
    parameterId: uuid('parameter_id').references(() => parameters.id),
    parameterVersionId: uuid('parameter_version_id').references(() => parameterVersions.id),
    eventCode: text('event_code'),
    period: text('period'),
    numericValue: numeric('numeric_value', { precision: 12, scale: 4 }),
    score: numeric('score', { precision: 12, scale: 4 }),
    eventKind: text('event_kind').notNull().default('event'),
    reversesEventId: uuid('reverses_event_id'),
    recordedBy: uuid('recorded_by').references(() => users.id),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('match_performance_events_fixture_idx').on(table.tenantId, table.fixtureId, table.recordedAt),
    index('match_performance_events_player_idx').on(table.tenantId, table.playerId),
  ],
);

export const matchRecorders = pgTable(
  'match_recorders',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    fixtureId: uuid('fixture_id')
      .notNull()
      .references(() => fixtures.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique('match_recorders_fixture_user_unique').on(table.fixtureId, table.userId)],
);

export const playerAvailability = pgTable(
  'player_availability',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    playerId: uuid('player_id')
      .notNull()
      .references(() => players.id),
    status: text('status').notNull(),
    effectiveOn: date('effective_on').notNull(),
    notes: text('notes'),
    recordedBy: uuid('recorded_by').references(() => users.id),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
    otherEditAt: timestamp('other_edit_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('player_availability_player_idx').on(table.tenantId, table.playerId, table.effectiveOn)],
);

export const clientTransactions = pgTable(
  'client_transactions',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    clientTransactionId: uuid('client_transaction_id').notNull(),
    userId: uuid('user_id').references(() => users.id),
    type: text('type').notNull(),
    status: text('status').notNull(),
    result: jsonb('result').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('client_transactions_tenant_client_id_unique').on(table.tenantId, table.clientTransactionId),
    index('client_transactions_tenant_created_idx').on(table.tenantId, table.createdAt),
  ],
);

export const injuryUpdates = pgTable(
  'injury_updates',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    injuryId: uuid('injury_id')
      .notNull()
      .references(() => injuries.id),
    playerId: uuid('player_id')
      .notNull()
      .references(() => players.id),
    status: text('status'),
    notes: text('notes'),
    recordedBy: uuid('recorded_by').references(() => users.id),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('injury_updates_injury_idx').on(table.tenantId, table.injuryId, table.recordedAt)],
);
