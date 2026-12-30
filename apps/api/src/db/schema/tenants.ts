import { char, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

export const tenants = pgTable('tenants', {
  id: uuid('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  status: text('status').notNull().default('active'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const tenantSettings = pgTable('tenant_settings', {
  tenantId: uuid('tenant_id')
    .primaryKey()
    .references(() => tenants.id),
  locale: text('locale').notNull().default('en-LK'),
  timeZone: text('time_zone').notNull().default('Asia/Colombo'),
  baseCurrency: char('base_currency', { length: 3 }).notNull().default('LKR'),
  financialYearStartMonth: integer('financial_year_start_month').notNull().default(1),
  legalName: text('legal_name'),
  email: text('email'),
  mobile: text('mobile'),
  addressLine1: text('address_line1'),
  city: text('city'),
  country: text('country'),
  logoData: text('logo_data'),
  sportMode: text('sport_mode').notNull().default('rugby'),
  offlineNormalHours: integer('offline_normal_hours').notNull().default(72),
  offlineMedicalHours: integer('offline_medical_hours').notNull().default(24),
  smsSenderId: text('sms_sender_id'),
  emailFrom: text('email_from'),
  smsApiUrl: text('sms_api_url'),
  documentTemplates: jsonb('document_templates').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
