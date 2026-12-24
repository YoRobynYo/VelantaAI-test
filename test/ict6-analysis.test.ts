import { describe, expect, it } from 'vitest';
import { analyzeFairValueGaps, type FvgBar } from '../playground/ict/ict6-analysis';

const bar = (high: number, low: number, close = (high + low) / 2): FvgBar => ({
  time: 0,
  open: (high + low) / 2,
  high,
  low,
  close,
});

describe('ICT6 fair value gap analysis', () => {
  it('detects a bullish three-candle wick gap and leaves it active until price returns', () => {
    const bars = [bar(10, 8), bar(13, 9), bar(12, 11), bar(14, 12)];

    expect(analyzeFairValueGaps(bars)).toEqual([
      { direction: 'bullish', low: 10, high: 11, startIndex: 0, confirmedIndex: 2 },
    ]);
  });

  it('detects a bearish gap and records the first later range that retests the zone', () => {
    const bars = [bar(12, 10), bar(11, 8), bar(9, 7), bar(10, 9.5)];

    expect(analyzeFairValueGaps(bars)).toEqual([
      { direction: 'bearish', low: 9, high: 10, startIndex: 0, confirmedIndex: 2, retestIndex: 3, completedIndex: 3 },
    ]);
  });

  it('records a bullish reaction only after a later candle closes back above the zone', () => {
    const bars = [
      bar(10, 8),
      bar(13, 9),
      bar(12, 11),
      bar(11.2, 10.5),
      bar(12, 10.7, 11.5),
    ];

    expect(analyzeFairValueGaps(bars)).toEqual([
      { direction: 'bullish', low: 10, high: 11, startIndex: 0, confirmedIndex: 2, retestIndex: 3, reactionIndex: 4 },
    ]);
  });

  it('records a bearish reaction only after a later candle closes back below the zone', () => {
    const bars = [
      bar(12, 10),
      bar(11, 8),
      bar(9, 7),
      bar(9.5, 8.5, 9.3),
      bar(9.1, 8, 8.5),
    ];

    expect(analyzeFairValueGaps(bars)).toEqual([
      { direction: 'bearish', low: 9, high: 10, startIndex: 0, confirmedIndex: 2, retestIndex: 3, reactionIndex: 4 },
    ]);
  });

  it('marks a bullish FVG complete when a later candle reaches its lower edge', () => {
    const bars = [
      bar(10, 8),
      bar(13, 9),
      bar(12, 11),
      bar(11.2, 10.5),
      bar(12, 10.7, 11.5),
      bar(10.5, 9.8),
    ];

    expect(analyzeFairValueGaps(bars)[0]).toMatchObject({
      direction: 'bullish',
      retestIndex: 3,
      reactionIndex: 4,
      completedIndex: 5,
    });
  });

  it('marks a bearish FVG complete when a later candle reaches its upper edge', () => {
    const bars = [
      bar(12, 10),
      bar(11, 8),
      bar(9, 7),
      bar(9.5, 8.5, 9.3),
      bar(9.1, 8, 8.5),
      bar(10.2, 9.5),
    ];

    expect(analyzeFairValueGaps(bars)[0]).toMatchObject({
      direction: 'bearish',
      retestIndex: 3,
      reactionIndex: 4,
      completedIndex: 5,
    });
  });

  it('requires strict wick separation and does not mark a candle that stops short as a retest', () => {
    const equalEdges = [bar(10, 8), bar(12, 9), bar(10, 7)];
    const untouched = [bar(10, 8), bar(13, 9), bar(12, 11), bar(9.9, 9)];

    expect(analyzeFairValueGaps(equalEdges)).toEqual([]);
    expect(analyzeFairValueGaps(untouched)[0]?.retestIndex).toBeUndefined();
  });
});
