import type { ScoringConfig, ScoringMethod } from '@cluberp/shared';

export type ScoreableVersion = {
  valueType: string;
  scoringMethod: string;
  scoringConfig: ScoringConfig | Record<string, unknown> | null;
  minValue?: string | number | null;
  maxValue?: string | number | null;
};

export type ScoreableValue = {
  numericValue?: number | null;
  booleanValue?: boolean | null;
  optionCode?: string | null;
  optionItemId?: string | null;
};

function num(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function configOf(version: ScoreableVersion): ScoringConfig {
  return (version.scoringConfig ?? {}) as ScoringConfig;
}

export function scoreCapturedValue(version: ScoreableVersion, value: ScoreableValue): number | null {
  const method = (version.scoringMethod || 'none') as ScoringMethod;
  const config = configOf(version);
  if (method === 'none') return null;

  if (method === 'points') {
    const points = config.points ?? 1;
    if (value.numericValue !== null && value.numericValue !== undefined) return value.numericValue * points;
    if (value.booleanValue === true) return points;
    if (value.booleanValue === false) return 0;
    return points;
  }

  if (method === 'option_map') {
    const key = value.optionCode ?? value.optionItemId ?? '';
    if (!key) return null;
    const mapped = config.optionScores?.[key];
    return mapped === undefined ? null : mapped;
  }

  const numeric = value.numericValue ?? (value.booleanValue === true ? 1 : value.booleanValue === false ? 0 : null);
  if (numeric === null) return null;

  if (method === 'bands') {
    for (const band of config.bands ?? []) {
      const minOk = band.min === undefined || numeric >= band.min;
      const maxOk = band.max === undefined || numeric <= band.max;
      if (minOk && maxOk) return band.score;
    }
    return null;
  }

  if (method === 'linear') {
    const min = config.min ?? num(version.minValue) ?? 0;
    const max = config.max ?? num(version.maxValue) ?? 100;
    if (max === min) return 0;
    const higherIsBetter = config.higherIsBetter !== false;
    const ratio = (numeric - min) / (max - min);
    const clamped = Math.max(0, Math.min(1, ratio));
    const score = higherIsBetter ? clamped * 100 : (1 - clamped) * 100;
    return Math.round(score * 100) / 100;
  }

  return null;
}

export function scoreMatchEvent(version: ScoreableVersion | null, numericValue?: number | null): number {
  if (!version) return numericValue ?? 1;
  const scored = scoreCapturedValue(version, { numericValue: numericValue ?? 1 });
  if (scored !== null) return scored;
  const config = configOf(version);
  return (numericValue ?? 1) * (config.points ?? 1);
}

export function netMatchScore(
  events: Array<{ id: string; eventKind: string; reversesEventId: string | null; score: string | number | null }>,
): number {
  const reversed = new Set(
    events.filter((event) => event.eventKind === 'reversal' && event.reversesEventId).map((event) => event.reversesEventId!),
  );
  return events
    .filter((event) => event.eventKind !== 'reversal' && !reversed.has(event.id))
    .reduce((sum, event) => sum + Number(event.score ?? 0), 0);
}
