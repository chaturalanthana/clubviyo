import { describe, expect, it } from 'vitest';
import { addBillingCycle, resolveMemberStatus } from './membership-status.js';

describe('resolveMemberStatus', () => {
  it('returns active when the subscription is current and paid', () => {
    expect(
      resolveMemberStatus({
        today: '2026-03-01',
        endDate: '2026-03-31',
        graceDays: 7,
        hasUnpaidDue: false,
        dueDate: null,
      }),
    ).toBe('active');
  });

  it('returns due inside the grace window', () => {
    expect(
      resolveMemberStatus({
        today: '2026-04-03',
        endDate: '2026-03-31',
        graceDays: 7,
        hasUnpaidDue: false,
        dueDate: null,
      }),
    ).toBe('due');
  });

  it('returns overdue when an unpaid due is past its due date', () => {
    expect(
      resolveMemberStatus({
        today: '2026-03-10',
        endDate: '2026-03-31',
        graceDays: 7,
        hasUnpaidDue: true,
        dueDate: '2026-03-01',
      }),
    ).toBe('overdue');
  });

  it('returns lapsed after grace', () => {
    expect(
      resolveMemberStatus({
        today: '2026-04-10',
        endDate: '2026-03-31',
        graceDays: 7,
        hasUnpaidDue: true,
        dueDate: '2026-03-01',
      }),
    ).toBe('lapsed');
  });
});

describe('addBillingCycle', () => {
  it('ends a monthly cycle the day before the next month', () => {
    expect(addBillingCycle('2026-01-01', 'monthly')).toBe('2026-01-31');
  });
});
