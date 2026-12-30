import { describe, expect, it } from 'vitest';
import { netMatchScore, scoreCapturedValue, scoreMatchEvent } from '../services/scoring.js';

describe('server-side scoring', () => {
  it('scores linear, option map and points from the captured version', () => {
    expect(
      scoreCapturedValue(
        { valueType: 'number', scoringMethod: 'linear', scoringConfig: { min: 1.4, max: 3, higherIsBetter: false } },
        { numericValue: 1.4 },
      ),
    ).toBe(100);
    expect(
      scoreCapturedValue(
        { valueType: 'rating', scoringMethod: 'option_map', scoringConfig: { optionScores: { '5': 100 } } },
        { optionCode: '5' },
      ),
    ).toBe(100);
    expect(scoreMatchEvent({ valueType: 'integer', scoringMethod: 'points', scoringConfig: { points: 5 } }, 1)).toBe(5);
  });

  it('nets reversed match events to zero', () => {
    expect(
      netMatchScore([
        { id: 'a', eventKind: 'event', reversesEventId: null, score: 5 },
        { id: 'b', eventKind: 'reversal', reversesEventId: 'a', score: -5 },
      ]),
    ).toBe(0);
  });
});
