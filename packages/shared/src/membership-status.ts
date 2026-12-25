export type MemberSubscriptionStatus = 'active' | 'due' | 'overdue' | 'lapsed';

export function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function addBillingCycle(isoDate: string, cycle: 'monthly' | 'quarterly' | 'annual'): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  if (cycle === 'monthly') date.setUTCMonth(date.getUTCMonth() + 1);
  else if (cycle === 'quarterly') date.setUTCMonth(date.getUTCMonth() + 3);
  else date.setUTCFullYear(date.getUTCFullYear() + 1);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

export function resolveMemberStatus(input: {
  today: string;
  endDate: string | null;
  graceDays: number;
  hasUnpaidDue: boolean;
  dueDate: string | null;
}): MemberSubscriptionStatus {
  if (!input.endDate) return 'lapsed';
  const graceEnd = addDays(input.endDate, input.graceDays);
  if (input.today > graceEnd) return 'lapsed';
  if (input.hasUnpaidDue && input.dueDate && input.today > input.dueDate) return 'overdue';
  if (input.today > input.endDate || input.hasUnpaidDue) return 'due';
  return 'active';
}
