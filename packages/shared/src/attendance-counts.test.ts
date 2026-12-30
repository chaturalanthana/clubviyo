import { describe, expect, it } from 'vitest';
import { defaultCountsTowardAttendance, updateOptionItemSchema } from './performance.js';

describe('defaultCountsTowardAttendance', () => {
  it('counts present and late, and nothing else', () => {
    const codes = ['present', 'late', 'Late', 'absent', 'excused', 'partial'];
    expect(codes.filter(defaultCountsTowardAttendance)).toEqual(['present', 'late', 'Late']);
  });

  it('accepts the setting on its own when an item is edited', () => {
    expect(updateOptionItemSchema.parse({ countsTowardAttendance: false })).toEqual({ countsTowardAttendance: false });
    expect(updateOptionItemSchema.safeParse({ countsTowardAttendance: 'yes' }).success).toBe(false);
  });
});
