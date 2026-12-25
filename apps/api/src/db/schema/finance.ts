import { date, index, numeric, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { tenants } from './tenants.js';
import { expenseCategories, incomeCategories, paymentMethods } from './master-data.js';
import { members } from './members.js';
import { fixtures, players, squads, staff } from './rugby.js';

export const income = pgTable(
  'income',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    receiptNumber: text('receipt_number').notNull(),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => incomeCategories.id),
    source: text('source').notNull(),
    memberId: uuid('member_id').references(() => members.id),
    playerId: uuid('player_id').references(() => players.id),
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    receivedOn: date('received_on').notNull(),
    paymentMethodId: uuid('payment_method_id').references(() => paymentMethods.id),
    notes: text('notes'),
    attachmentName: text('attachment_name'),
    attachmentData: text('attachment_data'),
    status: text('status').notNull().default('posted'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('income_tenant_receipt_unique').on(table.tenantId, table.receiptNumber),
    index('income_tenant_received_idx').on(table.tenantId, table.receivedOn),
  ],
);

export const expenses = pgTable(
  'expenses',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    voucherNumber: text('voucher_number').notNull(),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => expenseCategories.id),
    payee: text('payee').notNull(),
    squadId: uuid('squad_id').references(() => squads.id),
    fixtureId: uuid('fixture_id').references(() => fixtures.id),
    playerId: uuid('player_id').references(() => players.id),
    staffId: uuid('staff_id').references(() => staff.id),
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    incurredOn: date('incurred_on').notNull(),
    paymentMethodId: uuid('payment_method_id').references(() => paymentMethods.id),
    notes: text('notes'),
    attachmentName: text('attachment_name'),
    attachmentData: text('attachment_data'),
    status: text('status').notNull().default('pending'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('expenses_tenant_voucher_unique').on(table.tenantId, table.voucherNumber),
    index('expenses_tenant_status_idx').on(table.tenantId, table.status),
  ],
);
