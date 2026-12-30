import { describe, expect, it } from 'vitest';
import { updateClubSettingsSchema } from './master-data.js';

describe('updateClubSettingsSchema', () => {
  it('accepts configurable offline hours', () => {
    const parsed = updateClubSettingsSchema.parse({
      offlineNormalHours: 48,
      offlineMedicalHours: 12,
    });
    expect(parsed.offlineNormalHours).toBe(48);
    expect(parsed.offlineMedicalHours).toBe(12);
  });

  it('rejects offline hours outside 1 to 720', () => {
    expect(() => updateClubSettingsSchema.parse({ offlineNormalHours: 0 })).toThrow();
    expect(() => updateClubSettingsSchema.parse({ offlineMedicalHours: 721 })).toThrow();
  });
});
