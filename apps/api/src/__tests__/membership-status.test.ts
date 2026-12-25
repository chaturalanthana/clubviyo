import { describe, expect, it } from 'vitest';
import { resolveMemberStatus } from '@cluberp/shared';

describe('member subscription status', () => {
  it('marks a current paid membership as active', () => {
    expect(
      resolveMemberStatus({
        today: '2026-06-01',
        endDate: '2026-12-31',
        graceDays: 14,
        hasUnpaidDue: false,
        dueDate: null,
      }),
    ).toBe('active');
  });
});
