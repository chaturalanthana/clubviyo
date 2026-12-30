import { z } from 'zod';

/** Largest value a Postgres `integer` column can store. */
export const MAX_STORED_INTEGER = 2_147_483_647;
/** Largest value a `numeric(12, 4)` column can store. */
export const MAX_STORED_DECIMAL = 99_999_999.9999;
/** Largest value a `numeric(12, 2)` column can store. */
export const MAX_STORED_MONEY = 9_999_999_999.99;

function isStorableTimestamp(value: string): boolean {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return false;
  const year = parsed.getUTCFullYear();
  return year >= 1 && year <= 9999;
}

function isCalendarDate(value: string): boolean {
  const match = /^(\d{4}-\d{2}-\d{2})(T.*)?$/.exec(value);
  if (!match) return false;
  const day = new Date(`${match[1]}T00:00:00.000Z`);
  if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== match[1]) return false;
  return isStorableTimestamp(value);
}

export const calendarDateSchema = z.string().refine(isCalendarDate, 'Enter a valid date (YYYY-MM-DD).');
/** Forms send an empty string for a cleared date. */
export const optionalCalendarDateSchema = calendarDateSchema.or(z.literal('')).nullable().optional();
export const timestampSchema = z.string().refine(isStorableTimestamp, 'Enter a valid date and time.');

export const storedDecimalSchema = z
  .number()
  .min(-MAX_STORED_DECIMAL, 'Number is too small.')
  .max(MAX_STORED_DECIMAL, 'Number is too large.');

export const moneySchema = z
  .string()
  .regex(/^\d+(\.\d{1,2})?$/, 'Enter a valid amount.')
  .refine((value) => Number(value) <= MAX_STORED_MONEY, 'Amount is too large.');

export function hasDistinct<T>(items: readonly T[], key: (item: T) => string): boolean {
  return new Set(items.map((item) => key(item).toLowerCase())).size === items.length;
}
