import { describe, expect, it } from 'vitest';
import {
  analyzeIct3,
  findConfirmedIct3Swings,
  type Ict3Candle,
} from '../playground/ict/ict3-analysis';

function candle(index: number, patch: Partial<Ict3Candle> = {}): Ict3Candle {
  return {
    time: index * 1_000,
    open: 100,
    high: 102,
    low: 98,
    close: 100,
    volume: 1,
    ...patch,
  };
}

function barsWithTwoRisingLowsAndFallingHighs(length = 10): Ict3Candle[] {
  const bars = Array.from({ length }, (_, index) => candle(index));
  bars[2] = candle(2, { high: 110, low: 90 });
  bars[7] = candle(7, { high: 105, low: 95 });
  return bars;
}

describe('ICT3 analysis', () => {
  it('returns only pivots with two confirming candles on each side', () => {
    const swings = findConfirmedIct3Swings(barsWithTwoRisingLowsAndFallingHighs());

    expect(swings).toEqual([
      { index: 2, time: 2_000, kind: 'high', price: 110 },
      { index: 2, time: 2_000, kind: 'low', price: 90 },
      { index: 7, time: 7_000, kind: 'high', price: 105 },
      { index: 7, time: 7_000, kind: 'low', price: 95 },
    ]);
  });

  it('builds support and resistance trendlines from ascending lows and descending highs', () => {
    const analysis = analyzeIct3(barsWithTwoRisingLowsAndFallingHighs());

    expect(analysis.support).toMatchObject({
      kind: 'support',
      first: { index: 2, price: 90 },
      second: { index: 7, price: 95 },
      slope: 1,
      startIndex: 2,
      endIndex: 9,
    });
    expect(analysis.resistance).toMatchObject({
      kind: 'resistance',
      first: { index: 2, price: 110 },
      second: { index: 7, price: 105 },
      slope: -1,
      startIndex: 2,
      endIndex: 9,
    });
  });

  it('uses the default 0.1% tolerance for wick touches and accepts an explicit zero tolerance', () => {
    const bars = barsWithTwoRisingLowsAndFallingHighs();
    bars[4] = candle(4, { open: 93, high: 94, low: 92.08, close: 93 });

    expect(analyzeIct3(bars).support?.touches).toEqual([2, 4, 7]);
    expect(analyzeIct3(bars, { touchTolerancePct: 0 }).support?.touches).toEqual([2, 7]);
  });

  it('rejects a candidate trendline when a candle body pierces between its pivots', () => {
    const bars = barsWithTwoRisingLowsAndFallingHighs();
    bars[4] = candle(4, { open: 91.5, high: 93, low: 90.8, close: 91.8 });

    expect(analyzeIct3(bars).support).toBeUndefined();
  });

  it('emits break, retest, structure-valid, and exit events in order', () => {
    const bars = barsWithTwoRisingLowsAndFallingHighs(13);
    bars[10] = candle(10, { open: 101, high: 104, low: 100, close: 103 });
    bars[11] = candle(11, { open: 101, high: 103, low: 100.9, close: 102 });
    bars[12] = candle(12, { open: 98.5, high: 110, low: 98, close: 99 });

    const analysis = analyzeIct3(bars);
    const bullishEvents = analysis.events.filter((event) => event.direction === 'bullish');

    expect(bullishEvents.map(({ event, barIndex }) => [event, barIndex])).toEqual([
      ['break', 10],
      ['retest', 11],
      ['structure-valid', 11],
      ['exit', 12],
    ]);
    expect(analysis.structures).toHaveLength(1);
    expect(analysis.structures[0]).toMatchObject({
      direction: 'bullish',
      phase: 'exited',
      breakIndex: 10,
      retestIndex: 11,
      exitIndex: 12,
    });
  });
});
