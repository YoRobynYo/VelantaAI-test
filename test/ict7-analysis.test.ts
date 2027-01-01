import { describe, expect, it } from 'vitest';
import {
  analyzeIct7,
  calculateIct7RewardRiskRatio,
  evaluateIct7Readiness,
  evaluateIct7TimeframeCheck,
  explainIct7NoRoute,
  explainIct7TimeframeDisagreement,
  explainIct7TimeframeUnavailable,
  findIct7HistoricalSweeps,
  findIct7PendingSweep,
  type Ict7Bar,
} from '../playground/ict/ict7-analysis';
import { findConfirmedSwings } from '../playground/ict/ict1-analysis';

/** Bars from a close path; high/low default to close ±1 unless overridden. */
function path(closes: number[], overrides: Record<number, Partial<Ict7Bar>> = {}): Ict7Bar[] {
  return closes.map((close, i) => ({
    time: i * 60_000,
    open: close,
    high: close + 1,
    low: close - 1,
    close,
    ...overrides[i],
  }));
}

function run(start: number, steps: Array<[number, number]>): number[] {
  const closes = [start];
  let value = start;
  for (const [step, count] of steps) {
    for (let i = 0; i < count; i += 1) { value += step; closes.push(value); }
  }
  return closes;
}

/**
 * Bearish route fixture: down-leg, two pushes up (swing high 124 at index 27),
 * dip, bounce bar 34 wicks to 127 and closes back inside (the sweep), then a
 * down move with an internal bearish CHoCH at index 39 (breaking 106), a
 * bearish FVG (115–120) formed by that move, and a tail that stops above the
 * swing low at 83 (index 8).
 */
function bearishRoute(): Ict7Bar[] {
  return path(run(100, [[-2, 8], [3, 8], [-3, 3], [3, 8], [-4, 4], [5, 3], [-4, 8], [6, 1], [-3, 2]]), {
    34: { high: 127, low: 120, close: 122, open: 122 },
    35: { high: 125, low: 112, close: 114, open: 114 },
  });
}

/** Mirror image: swing low 76 at index 27, sweep wick to 73 at index 34,
 *  internal bullish CHoCH at 39 (breaking 94), bullish FVG 80–85, target 117. */
function bullishRoute(): Ict7Bar[] {
  return path(run(100, [[2, 8], [-3, 8], [3, 3], [-3, 8], [4, 4], [-5, 3], [4, 8], [-6, 1], [3, 2]]), {
    34: { high: 80, low: 73, close: 78, open: 78 },
    35: { high: 88, low: 75, close: 86, open: 86 },
  });
}

describe('ICT7 possible routes analysis', () => {
  it('finds historical low and high sweeps with their confirmed swing origins', () => {
    const lowSweeps = findIct7HistoricalSweeps(bullishRoute());
    const highSweeps = findIct7HistoricalSweeps(bearishRoute());

    expect(lowSweeps).toContainEqual({ sweepIndex: 34, side: 'low', swingIndex: 27, swingPrice: 76 });
    expect(highSweeps).toContainEqual({ sweepIndex: 34, side: 'high', swingIndex: 27, swingPrice: 124 });
  });

  it('keeps old qualifying sweeps in history independently of the active route age window', () => {
    const bars = bearishRoute();
    const padded = [...bars, ...Array.from({ length: 40 }, (_, i) => ({
      time: (bars.length + i) * 60_000,
      open: 90, high: 91, low: 89, close: 90,
    }))];

    expect(analyzeIct7(padded)).toBeNull();
    expect(findIct7HistoricalSweeps(padded)).toContainEqual({
      sweepIndex: 34, side: 'high', swingIndex: 27, swingPrice: 124,
    });
  });

  it('finds a bearish route at stage 2 after a high sweep and bearish CHoCH', () => {
    const route = analyzeIct7(bearishRoute());

    expect(route).toMatchObject({
      direction: 'bearish',
      sweepSide: 'high',
      sweepIndex: 34,
      swingIndex: 27,
      swingPrice: 124,
      sweepWickPrice: 127,
      chochIndex: 39,
      chochPrice: 106,
      stage: 2,
      targetPrice: 83,
      targetSwingIndex: 8,
      invalidationPrice: 127,
    });
    expect(route?.fvg).toMatchObject({ direction: 'bearish', low: 115, high: 120, confirmedIndex: 36 });
    expect(route?.fvgReturnIndex).toBeUndefined();
  });

  it('finds a bullish route at stage 2 after a low sweep and bullish CHoCH', () => {
    const route = analyzeIct7(bullishRoute());

    expect(route).toMatchObject({
      direction: 'bullish',
      sweepSide: 'low',
      sweepIndex: 34,
      swingIndex: 27,
      swingPrice: 76,
      sweepWickPrice: 73,
      chochIndex: 39,
      chochPrice: 94,
      stage: 2,
      targetPrice: 117,
      targetSwingIndex: 8,
      invalidationPrice: 73,
    });
    expect(route?.fvg).toMatchObject({ direction: 'bullish', low: 80, high: 85, confirmedIndex: 36 });
    expect(route?.fvgReturnIndex).toBeUndefined();
  });

  it('advances to stage 3 when price returns to the FVG after the CHoCH', () => {
    const bars = [
      ...bearishRoute(),
      { time: 46 * 60_000, open: 118, high: 121, low: 116, close: 118 },
    ];

    const route = analyzeIct7(bars);
    expect(route?.stage).toBe(3);
    expect(route?.fvgReturnIndex).toBe(46);
  });

  it('accepts an FVG confirmed one candle after CHoCH and waits for a later return candle', () => {
    const bars = [
      ...bearishRoute().slice(0, 40),
      { time: 40 * 60_000, open: 116, high: 119, low: 116, close: 118 },
      { time: 41 * 60_000, open: 112, high: 114, low: 109, close: 111 },
      { time: 42 * 60_000, open: 112, high: 118, low: 111, close: 116 },
    ];
    const gap = { direction: 'bearish' as const, low: 115, high: 120, startIndex: 37, confirmedIndex: 40 };

    const route = analyzeIct7(bars, { gaps: [gap] });
    expect(route).toMatchObject({ stage: 3, chochIndex: 39, fvgReturnIndex: 42 });
    expect(analyzeIct7(bars, { gaps: [{ ...gap, confirmedIndex: 41 }] })?.fvg).toBeUndefined();
  });

  it('removes the route when a candle closes beyond the sweep wick (invalidation)', () => {
    const bearishInvalidated = [
      ...bearishRoute(),
      { time: 46 * 60_000, open: 120, high: 130, low: 119, close: 129 },
    ];
    expect(analyzeIct7(bearishInvalidated)).toBeNull();

    const bullishInvalidated = [
      ...bullishRoute(),
      { time: 46 * 60_000, open: 80, high: 81, low: 70, close: 71 },
    ];
    expect(analyzeIct7(bullishInvalidated)).toBeNull();
  });

  it('cancels a pending sweep immediately when a close passes the wick, in both directions', () => {
    const bearishInvalidatedBeforeChoch = [
      ...bearishRoute().slice(0, 37),
      { time: 37 * 60_000, open: 128, high: 130, low: 126, close: 128 },
    ];
    const bullishInvalidatedBeforeChoch = [
      ...bullishRoute().slice(0, 37),
      { time: 37 * 60_000, open: 72, high: 74, low: 70, close: 72 },
    ];

    for (const bars of [bearishInvalidatedBeforeChoch, bullishInvalidatedBeforeChoch]) {
      expect(analyzeIct7(bars)).toBeNull();
      expect(findIct7PendingSweep(bars)).toBeNull();
      expect(explainIct7NoRoute(bars)).toBe('Cancelled');
    }
  });

  it('cancels a returned stage-3 route when a later close passes its wick, in both directions', () => {
    const bearishInvalidatedAfterReturn = [
      ...bearishRoute(),
      { time: 46 * 60_000, open: 118, high: 121, low: 116, close: 118 },
      { time: 47 * 60_000, open: 128, high: 130, low: 126, close: 128 },
    ];
    const bullishInvalidatedAfterReturn = [
      ...bullishRoute(),
      { time: 46 * 60_000, open: 84, high: 85, low: 82, close: 84 },
      { time: 47 * 60_000, open: 72, high: 74, low: 70, close: 72 },
    ];

    expect(analyzeIct7(bearishInvalidatedAfterReturn)).toBeNull();
    expect(analyzeIct7(bullishInvalidatedAfterReturn)).toBeNull();
    expect(explainIct7NoRoute(bearishInvalidatedAfterReturn)).toBe('Cancelled');
    expect(explainIct7NoRoute(bullishInvalidatedAfterReturn)).toBe('Cancelled');
  });

  it('removes the route once the target swing is hit', () => {
    const bars = [
      ...bearishRoute(),
      { time: 46 * 60_000, open: 90, high: 91, low: 84, close: 85 },
      { time: 47 * 60_000, open: 85, high: 86, low: 82, close: 83 },
    ];

    expect(analyzeIct7(bars)).toBeNull();
  });

  it('gives no route when the CHoCH happens without a preceding sweep', () => {
    // Same shape as the bearish route, but no candle wicks beyond the swing
    // high at 124: the internal bearish CHoCH still occurs, out of order.
    const bars = path(run(100, [[-2, 8], [3, 8], [-3, 3], [3, 8], [-4, 4], [5, 3], [-4, 8], [6, 1], [-3, 2]]));

    expect(analyzeIct7(bars)).toBeNull();
  });

  it('gives no route before the CHoCH, or with only a sweep', () => {
    expect(analyzeIct7(bearishRoute().slice(0, 34))).toBeNull(); // before the sweep bar
    expect(analyzeIct7(bearishRoute().slice(0, 37))).toBeNull(); // sweep done, no CHoCH yet
    expect(analyzeIct7([])).toBeNull();
  });

  it('ignores a sweep older than the max age setting (default 30 candles)', () => {
    const bars = bearishRoute(); // sweep at index 34, last index 45 → age 11
    expect(analyzeIct7(bars)?.sweepIndex).toBe(34);
    expect(analyzeIct7(bars, { maxSweepAgeCandles: 11 })?.sweepIndex).toBe(34); // boundary: kept
    expect(analyzeIct7(bars, { maxSweepAgeCandles: 10 })).toBeNull(); // too old: ignored
    expect(analyzeIct7(bars, { maxSweepAgeCandles: 0 })).toBeNull();
  });

  it('with the default age, a route whose sweep is 31+ candles back is not shown', () => {
    // Pad the tail with flat bars above the target low so the sweep ages out.
    const bars = bearishRoute();
    const pad = (count: number) => Array.from({ length: count }, (_, i) => ({
      time: (bars.length + i) * 60_000,
      open: 90, high: 91, low: 89, close: 90,
    }));
    // last index 45 + 20 pads = 65; sweep age = 65 − 34 = 31 > 30 → ignored by default.
    expect(analyzeIct7([...bars, ...pad(20)])).toBeNull();
    // Raising the setting brings the same route back.
    expect(analyzeIct7([...bars, ...pad(20)], { maxSweepAgeCandles: 31 })?.sweepIndex).toBe(34);
  });

  it('allows a route when 4h, 1h and route directions agree', () => {
    const check = evaluateIct7TimeframeCheck('bullish', {
      fourHour: 'bullish',
      oneHour: 'bullish',
      daily: 'bearish',
    });

    expect(check.agreement).toBe('agree');
    expect(check).toMatchObject({ route: 'bullish', fourHour: 'bullish', oneHour: 'bullish', daily: 'bearish' });
    // Daily direction is shown for information only; it does not veto the route.
  });

  it('marks the route to sit out when a higher timeframe disagrees', () => {
    const check = evaluateIct7TimeframeCheck('bullish', {
      fourHour: 'bullish',
      oneHour: 'bearish',
      daily: 'bullish',
    });

    expect(check.agreement).toBe('disagree');
  });

  it('explains SIT OUT with the setup direction and both disagreeing timeframe directions', () => {
    expect(explainIct7TimeframeDisagreement('bullish', {
      fourHour: 'bearish', oneHour: 'bearish', daily: null,
    })).toBe('SIT OUT: setup is UP but 4h and 1h are DOWN');
    expect(explainIct7TimeframeDisagreement('bearish', {
      fourHour: 'bearish', oneHour: 'bullish', daily: null,
    })).toBe('SIT OUT: setup is DOWN; 4h is DOWN and 1h is UP');
    expect(explainIct7TimeframeDisagreement('bullish', {
      fourHour: null, oneHour: 'bearish', daily: null,
    })).toBeNull();
  });

  it('reports insufficient data when either 4h or 1h has no confirmed BOS/CHoCH direction', () => {
    const check = evaluateIct7TimeframeCheck('bearish', {
      fourHour: null,
      oneHour: 'bearish',
      daily: null,
    });

    expect(check.agreement).toBe('insufficient-data');
  });

  it('explains loading, unavailable directions, and unsupported timeframes without implying low reward/risk', () => {
    const directions = { fourHour: null, oneHour: null, daily: null };
    expect(explainIct7TimeframeUnavailable({ supported: true, loading: true, directions }))
      .toBe('Loading higher-timeframe data…');
    expect(explainIct7TimeframeUnavailable({ supported: true, loading: false, directions }))
      .toBe('4h/1h direction not available yet');
    expect(explainIct7TimeframeUnavailable({
      supported: false,
      loading: false,
      directions: { fourHour: 'bullish', oneHour: 'bullish', daily: null },
    })).toBe('Switch to 5m, 15m or 30m for the 4h/1h check');
    expect(explainIct7TimeframeUnavailable({
      supported: true,
      loading: false,
      directions: { fourHour: 'bullish', oneHour: 'bullish', daily: null },
    })).toBeNull();
  });

  it('lights green only for a completed route when 4h and 1h agree and reward is at least 2x risk', () => {
    const bearishBars = [
      ...bearishRoute(),
      { time: 46 * 60_000, open: 118, high: 121, low: 116, close: 118 },
    ];
    const bullishBars = [
      ...bullishRoute(),
      { time: 46 * 60_000, open: 84, high: 85, low: 82, close: 84 },
    ];
    const bearish = analyzeIct7(bearishBars)!;
    const bullish = analyzeIct7(bullishBars)!;
    const bearishDirections = { fourHour: 'bearish' as const, oneHour: 'bearish' as const, daily: 'bullish' as const };
    const bullishDirections = { fourHour: 'bullish' as const, oneHour: 'bullish' as const, daily: 'bearish' as const };

    expect(bearish.stage).toBe(3);
    expect(calculateIct7RewardRiskRatio(bearish, 118)).toBeGreaterThanOrEqual(2);
    expect(evaluateIct7Readiness({ route: bearish, pendingSweep: null, directions: bearishDirections, referencePrice: 118 }).status).toBe('READY');
    expect(evaluateIct7Readiness({ route: bullish, pendingSweep: null, directions: bullishDirections, referencePrice: 84 }).status).toBe('READY');

    // Same bearish route but a hypothetical close at 110 leaves less than 2R.
    expect(calculateIct7RewardRiskRatio(bearish, 110)).toBeLessThan(2);
    expect(evaluateIct7Readiness({ route: bearish, pendingSweep: null, directions: bearishDirections, referencePrice: 110 }).status).toBe('WAIT');
    expect(evaluateIct7Readiness({ route: { ...bearish, stage: 2 }, pendingSweep: null, directions: bearishDirections, referencePrice: 118 }).status).toBe('WAIT');
  });

  it('shows sit out on 4h/1h disagreement and amber wait until higher-timeframe data is available', () => {
    const route = analyzeIct7([
      ...bearishRoute(),
      { time: 46 * 60_000, open: 118, high: 121, low: 116, close: 118 },
    ])!;
    expect(evaluateIct7Readiness({
      route, pendingSweep: null, referencePrice: 118,
      directions: { fourHour: 'bearish', oneHour: 'bullish', daily: null },
    }).status).toBe('SIT OUT');
    expect(evaluateIct7Readiness({
      route, pendingSweep: null, referencePrice: 118,
      directions: { fourHour: 'bearish', oneHour: null, daily: null },
    }).status).toBe('WAIT');
    expect(evaluateIct7Readiness({
      route: null, pendingSweep: null, referencePrice: null, cancelled: true,
      directions: { fourHour: null, oneHour: null, daily: null },
    }).status).toBe('CANCELLED');
  });

  it('explains when there is no recent sweep', () => {
    expect(explainIct7NoRoute([])).toBe('No recent sweep');
    const noSweep = path(Array.from({ length: 40 }, () => 100));
    expect(explainIct7NoRoute(noSweep)).toBe('No recent sweep');
  });

  it('explains that a sweep is waiting for a CHoCH and includes its close level', () => {
    expect(explainIct7NoRoute(bearishRoute().slice(0, 37))).toMatch(/^Sweep found, waiting for CHoCH: close below \d/);
    expect(findIct7PendingSweep(bearishRoute().slice(0, 37))).toMatchObject({
      direction: 'bearish', sweepIndex: 34, sweepPrice: 127, closeLevel: 106, closeLevelIndex: 31,
    });
  });

  it('explains an invalidated route as cancelled and a spent target as no target left', () => {
    const invalidated = [
      ...bearishRoute(),
      { time: 46 * 60_000, open: 120, high: 130, low: 119, close: 129 },
    ];
    const targetHit = [
      ...bearishRoute(),
      { time: 46 * 60_000, open: 90, high: 91, low: 84, close: 85 },
      { time: 47 * 60_000, open: 85, high: 86, low: 83, close: 83 },
    ];
    const routeSwings = findConfirmedSwings(bearishRoute()).filter((swing) => swing.index === 27 || swing.index === 8);

    expect(explainIct7NoRoute(invalidated)).toBe('Cancelled');
    expect(explainIct7NoRoute(targetHit, { swings: routeSwings })).toBe('No target left');
  });
});
