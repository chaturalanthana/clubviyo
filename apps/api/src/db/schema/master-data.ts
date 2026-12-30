import { date, index, integer, numeric, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { tenants } from './tenants.js';

function namedRegistry(tableName: string) {
  return pgTable(
    tableName,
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
      unique(`${tableName}_tenant_code_unique`).on(table.tenantId, table.code),
      index(`${tableName}_tenant_search_idx`).on(table.tenantId, table.searchText),
    ],
  );
}

export const ageGroups = namedRegistry('age_groups');
export const playerPositions = pgTable(
  'player_positions',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    code: text('code').notNull(),
    name: text('name').notNull(),
    sportId: uuid('sport_id'),
    status: text('status').notNull().default('active'),
    searchText: text('search_text').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('player_positions_tenant_code_unique').on(table.tenantId, table.code),
    index('player_positions_tenant_search_idx').on(table.tenantId, table.searchText),
  ],
);
export const competitions = namedRegistry('competitions');
export const venues = namedRegistry('venues');
export const oppositionTeams = namedRegistry('opposition_teams');
export const staffRoles = namedRegistry('staff_roles');
export const injuryTypes = namedRegistry('injury_types');
export const incomeCategories = namedRegistry('income_categories');
export const expenseCategories = namedRegistry('expense_categories');
export const paymentMethods = namedRegistry('payment_methods');

export const namedRegistryTables = {
  'age-groups': ageGroups,
  'player-positions': playerPositions,
  competitions,
  venues,
  'opposition-teams': oppositionTeams,
  'staff-roles': staffRoles,
  'injury-types': injuryTypes,
  'income-categories': incomeCategories,
  'expense-categories': expenseCategories,
  'payment-methods': paymentMethods,
} as const;

export const seasons = pgTable(
  'seasons',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    code: text('code').notNull(),
    name: text('name').notNull(),
    startDate: date('start_date').notNull(),
    endDate: date('end_date').notNull(),
    status: text('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique('seasons_tenant_code_unique').on(table.tenantId, table.code)],
);

export const membershipPlans = pgTable(
  'membership_plans',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    code: text('code').notNull(),
    name: text('name').notNull(),
    fee: numeric('fee', { precision: 12, scale: 2 }).notNull(),
    billingCycle: text('billing_cycle').notNull(),
    graceDays: integer('grace_days').notNull().default(7),
    status: text('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique('membership_plans_tenant_code_unique').on(table.tenantId, table.code)],
);

export const documentSequences = pgTable(
  'document_sequences',
  {
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    kind: text('kind').notNull(),
    nextValue: integer('next_value').notNull().default(1),
  },
  (table) => [unique('document_sequences_tenant_kind_unique').on(table.tenantId, table.kind)],
);
