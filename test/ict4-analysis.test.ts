import { describe, expect, it } from 'vitest';
import {
  analyzeReferenceOrderBlocks,
  DEFAULT_REFERENCE_ORDER_BLOCK_SETTINGS,
  detectCandlePatternAt,
  detectStructureBreaks,
  PATTERN_COLOR,
  PATTERN_LABEL,
  type Candle,
} from '../playground/ict/ict4-analysis';

const DAY = 86_400_000;
const candle = (index: number, open: number, high: number, low: number, close: number): Candle => ({
  time: index * DAY,
  open,
  high,
  low,
  close,
});

describe('ICT4 candle pattern analysis', () => {
  it('recognizes a hammer and exposes its display label and color', () => {
    const result = detectCandlePatternAt([candle(0, 10, 11.2, 7, 11)], 0);

    expect(result.pattern).toBe('hammer');
    expect(PATTERN_LABEL[result.pattern]).toBe('Hammer');
    expect(PATTERN_COLOR[result.pattern]).toBe('#22d3ee');
  });

  it('recognizes a small-body Doji and exposes its neutral label and color', () => {
    const result = detectCandlePatternAt([candle(0, 10, 11, 9, 10.1)], 0);

    expect(result.pattern).toBe('doji');
    expect(PATTERN_LABEL[result.pattern]).toBe('Doji');
    expect(PATTERN_COLOR[result.pattern]).toBe('#e2e8f0');
  });

  it('recognizes a Spinning Top with a small body and upper and lower shadows', () => {
    const result = detectCandlePatternAt([candle(0, 10.5, 13, 9.5, 11.5)], 0);

    expect(result.pattern).toBe('spinning-top');
    expect(PATTERN_LABEL[result.pattern]).toBe('Spinning Top');
    expect(PATTERN_COLOR[result.pattern]).toBe('#94a3b8');
  });

  it('recognizes a decisive bullish engulfing candle', () => {
    const bars = [
      candle(0, 12, 12.5, 9.5, 10),
      candle(1, 9, 13.5, 8.5, 13),
    ];

    expect(detectCandlePatternAt(bars, 1).pattern).toBe('bullish-engulfing');
    expect(PATTERN_LABEL['bullish-engulfing']).toBe('Engulfing');
    expect(PATTERN_COLOR['bullish-engulfing']).toBe('#39ff14');
  });
});

describe('ICT5 structure break analysis', () => {
  it('classifies the first swing break as BOS and the opposite break as CHoCH', () => {
    const bars = [
      candle(0, 10, 11, 9, 10),
      candle(1, 10, 13, 10, 12),
      candle(2, 11, 11, 5, 7),
      candle(3, 10, 12, 8, 10),
      candle(4, 10, 12, 9, 10),
      candle(5, 12, 15, 9, 12),
      candle(6, 12, 14, 10, 12),
      candle(7, 12, 13, 11, 12),
      candle(8, 15, 16, 12, 16),
      candle(9, 13, 14, 8, 12),
      candle(10, 12, 13, 9, 11),
      candle(11, 11, 12, 10, 11),
      candle(12, 11, 11, 6, 7),
    ];

    expect(detectStructureBreaks(bars, 2)).toEqual([
      { index: 8, pivotIndex: 5, price: 15, direction: 'bullish', label: 'BOS', kind: 'internal' },
      { index: 12, pivotIndex: 9, price: 8, direction: 'bearish', label: 'CHoCH', kind: 'internal' },
    ]);
  });
});

describe('ICT5 reference order-block analysis', () => {
  it('uses reference internal order-block defaults', () => {
    expect(DEFAULT_REFERENCE_ORDER_BLOCK_SETTINGS).toEqual({
      internalLength: 5,
      swingLength: 50,
      maxOrderBlocks: 8,
      volatilityFilter: 'atr',
      mitigationSource: 'high-low',
      fillOpacityPercent: 17,
      colorStyle: 'colored',
      lookbackDays: 7,
      showInternal: true,
      showSwing: false,
    });
  });

  it('returns no blocks when both analysis scopes are disabled', () => {
    const bars = Array.from({ length: 12 }, (_, i) => candle(i, 10, 12, 8, i % 2 ? 11 : 9));
    expect(analyzeReferenceOrderBlocks(bars, { showInternal: false, showSwing: false })).toEqual([]);
  });
});
