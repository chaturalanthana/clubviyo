import { boolean, date, index, integer, numeric, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { tenants } from './tenants.js';
import { membershipPlans, paymentMethods } from './master-data.js';

export const members = pgTable(
  'members',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    code: text('code').notNull(),
    firstName: text('first_name').notNull(),
    lastName: text('last_name').notNull(),
    email: text('email'),
    phone: text('phone'),
    address: text('address'),
    designation: text('designation'),
    company: text('company'),
    batchYear: integer('batch_year'),
    photoData: text('photo_data'),
    joinedOn: date('joined_on'),
    emailOptIn: boolean('email_opt_in').notNull().default(true),
    smsOptIn: boolean('sms_opt_in').notNull().default(true),
    status: text('status').notNull().default('active'),
    searchText: text('search_text').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('members_tenant_code_unique').on(table.tenantId, table.code),
    index('members_tenant_search_idx').on(table.tenantId, table.searchText),
  ],
);

export const subscriptions = pgTable(
  'subscriptions',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    memberId: uuid('member_id')
      .notNull()
      .references(() => members.id),
    planId: uuid('plan_id')
      .notNull()
      .references(() => membershipPlans.id),
    startDate: date('start_date').notNull(),
    endDate: date('end_date').notNull(),
    status: text('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('subscriptions_tenant_member_idx').on(table.tenantId, table.memberId)],
);

export const subscriptionDues = pgTable(
  'subscription_dues',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    memberId: uuid('member_id')
      .notNull()
      .references(() => members.id),
    subscriptionId: uuid('subscription_id')
      .notNull()
      .references(() => subscriptions.id),
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    dueDate: date('due_date').notNull(),
    status: text('status').notNull().default('unpaid'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('subscription_dues_tenant_status_idx').on(table.tenantId, table.status)],
);

export const subscriptionPayments = pgTable('subscription_payments', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id),
  memberId: uuid('member_id')
    .notNull()
    .references(() => members.id),
  dueId: uuid('due_id')
    .notNull()
    .references(() => subscriptionDues.id),
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  paidOn: date('paid_on').notNull(),
  paymentMethodId: uuid('payment_method_id').references(() => paymentMethods.id),
  incomeId: uuid('income_id'),
  notes: text('notes'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
