import { describe, expect, it } from 'vitest';
import { analyzeFairValueGaps, type FvgBar } from '../playground/ict/ict6-analysis';

const bar = (high: number, low: number): FvgBar => ({
  time: 0,
  open: (high + low) / 2,
  high,
  low,
  close: (high + low) / 2,
});

describe('ICT6 fair value gap analysis', () => {
  it('detects a bullish three-candle wick gap and leaves it active until price returns', () => {
    const bars = [bar(10, 8), bar(13, 9), bar(12, 11), bar(14, 12)];

    expect(analyzeFairValueGaps(bars)).toEqual([
      { direction: 'bullish', low: 10, high: 11, startIndex: 0, confirmedIndex: 2 },
    ]);
  });

  it('detects a bearish gap and records the first later range that touches the zone', () => {
    const bars = [bar(12, 10), bar(11, 8), bar(9, 7), bar(10, 9.5)];

    expect(analyzeFairValueGaps(bars)).toEqual([
      { direction: 'bearish', low: 9, high: 10, startIndex: 0, confirmedIndex: 2, mitigationIndex: 3 },
    ]);
  });

  it('requires strict wick separation and does not mark a candle that stops short as a touch', () => {
    const equalEdges = [bar(10, 8), bar(12, 9), bar(10, 7)];
    const untouched = [bar(10, 8), bar(13, 9), bar(12, 11), bar(9.9, 9)];

    expect(analyzeFairValueGaps(equalEdges)).toEqual([]);
    expect(analyzeFairValueGaps(untouched)[0]?.mitigationIndex).toBeUndefined();
  });
});
