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
      candle(1, 10, 12, 9, 11),
      candle(2, 12, 15, 11, 14),
      candle(3, 13, 13, 10, 11),
      candle(4, 11, 12, 8, 10),
      candle(5, 10, 16, 9, 16),
      candle(6, 16, 17, 4, 14),
      candle(7, 14, 15, 7, 13),
      candle(8, 13, 14, 8, 12),
      candle(9, 12, 13, 3, 3),
    ];

    expect(detectStructureBreaks(bars)).toEqual([
      { index: 5, pivotIndex: 2, price: 15, direction: 'bullish', label: 'BOS' },
      { index: 9, pivotIndex: 6, price: 4, direction: 'bearish', label: 'CHoCH' },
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
