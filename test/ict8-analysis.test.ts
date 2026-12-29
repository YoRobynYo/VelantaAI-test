import { describe, expect, it } from 'vitest';
import { analyzeIct8, type Ict8Bar } from '../playground/ict/ict8-analysis';
import type { FairValueGap } from '../playground/ict/ict6-analysis';

/** Bars from a close path; high/low default to close ±1 unless overridden. */
function path(closes: number[], overrides: Record<number, Partial<Ict8Bar>> = {}): Ict8Bar[] {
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

const tail = (bars: Ict8Bar[]): Ict8Bar[] => [
  { time: 35 * 60_000, open: 114, high: 125, low: 112, close: 114 },
  { time: 36 * 60_000, open: 114, high: 112, low: 110, close: 111 },
  { time: 37 * 60_000, open: 111, high: 115, low: 111, close: 114 },
  { time: 38 * 60_000, open: 114, high: 118, low: 113, close: 117 },
  { time: 39 * 60_000, open: 117, high: 114, low: 112, close: 113 },
  { time: 40 * 60_000, open: 113, high: 110, low: 108, close: 109 },
  { time: 41 * 60_000, open: 109, high: 106, low: 104, close: 105 },
  { time: 42 * 60_000, open: 105, high: 102, low: 100, close: 101 },
  { time: 43 * 60_000, open: 101, high: 98, low: 96, close: 97 },
  { time: 44 * 60_000, open: 97, high: 94, low: 92, close: 93 },
  { time: 45 * 60_000, open: 93, high: 90, low: 88, close: 89 },
  { time: 46 * 60_000, open: 89, high: 96, low: 94, close: 95 },
  { time: 47 * 60_000, open: 95, high: 104, low: 102, close: 103 },
  { time: 48 * 60_000, open: 103, high: 112, low: 110, close: 111 },
].map((bar) => ({ ...bar, time: (bars.length + bar.time / 60_000 - 35) * 60_000 }));

/**
 * Bearish fixture: swing low 83 (index 8), higher low 98 (index 19) leading
 * to swing high 124 (index 27), sweep wick to 127 at index 34 closing back
 * inside. After the sweep, price dips to an intermediate swing low 110
 * (index 36), bounces, then closes below 110 at index 40 without reaching
 * the higher low — a false first break. Index 43 closes below the higher
 * low 98 (the CHoCH confirmation). The drop left a bearish FVG 112–120
 * (confirmed at the CHoCH candle, injected via options so the fixture does not depend
 * on which of several gaps a steep drop happens to leave). Price bottoms
 * at 88 (index 45) and returns into the zone at index 48.
 */
function bearishSetup(): Ict8Bar[] {
  const bars = path(run(100, [[-2, 8], [3, 8], [-3, 3], [3, 8], [-4, 4], [5, 3]]), {
    34: { high: 127, low: 120, close: 122, open: 122 },
  });
  return [...bars, ...tail(bars)];
}

const bearishGaps: FairValueGap[] = [
  { direction: 'bearish', low: 112, high: 120, startIndex: 34, confirmedIndex: 43 },
];
const bullishGaps: FairValueGap[] = [
  { direction: 'bullish', low: 80, high: 88, startIndex: 34, confirmedIndex: 43 },
];

/** Exact mirror of the bearish fixture around 200. */
function bullishSetup(): Ict8Bar[] {
  return bearishSetup().map((bar) => ({
    time: bar.time,
    open: 200 - bar.open,
    high: 200 - bar.low,
    low: 200 - bar.high,
    close: 200 - bar.close,
  }));
}

describe('ICT8 CHoCH confirmation analysis', () => {
  it('finds the bearish setup: sweep, false first break, CHoCH close, return to zone', () => {
    const setup = analyzeIct8(bearishSetup(), { gaps: bearishGaps });

    expect(setup).toMatchObject({
      direction: 'bearish',
      sweepSide: 'high',
      sweepIndex: 34,
      swingIndex: 27,
      swingPrice: 124,
      sweepWickPrice: 127,
      leadIndex: 19,
      leadPrice: 98,
      noConfirmationIndex: 40,
      noConfirmationPrice: 110,
      chochIndex: 43,
      chochPrice: 98,
      originIndex: 38,
      conservativeZone: { low: 112, high: 120 },
      conservativeZoneSource: 'fvg',
      riskyZone: { low: 124, high: 127 },
      stage: 3,
      entryPrice: 112,
      stopPrice: 120,
      partialPrice: 88,
      partialIndex: 45,
      finalTargetPrice: 83,
      finalTargetSwingIndex: 8,
      returnIndex: 48,
    });
    expect(setup?.fvg).toMatchObject({ direction: 'bearish', low: 112, high: 120, confirmedIndex: 43 });
  });

  it('finds the bullish setup as the exact mirror of the bearish one', () => {
    const bear = analyzeIct8(bearishSetup(), { gaps: bearishGaps });
    const bull = analyzeIct8(bullishSetup(), { gaps: bullishGaps });

    expect(bull).toMatchObject({
      direction: 'bullish',
      sweepSide: 'low',
      sweepIndex: 34,
      swingIndex: 27,
      swingPrice: 76,
      sweepWickPrice: 73,
      leadIndex: 19,
      leadPrice: 102,
      noConfirmationIndex: 40,
      noConfirmationPrice: 90,
      chochIndex: 43,
      chochPrice: 102,
      originIndex: 38,
      conservativeZone: { low: 80, high: 88 },
      conservativeZoneSource: 'fvg',
      riskyZone: { low: 73, high: 76 },
      stage: 3,
      entryPrice: 88,
      stopPrice: 80,
      partialPrice: 112,
      partialIndex: 45,
      finalTargetPrice: 117,
      finalTargetSwingIndex: 8,
      returnIndex: 48,
    });

    // Mirror relationships between the two setups.
    expect(bear).not.toBeNull();
    expect(bull).not.toBeNull();
    if (!bear || !bull) return;
    expect(bull.swingPrice).toBe(200 - bear.swingPrice);
    expect(bull.leadPrice).toBe(200 - bear.leadPrice);
    expect(bull.entryPrice).toBe(200 - bear.entryPrice!);
    expect(bull.stopPrice).toBe(200 - bear.stopPrice!);
    expect(bull.partialPrice).toBe(200 - bear.partialPrice!);
    expect(bull.finalTargetPrice).toBe(200 - bear.finalTargetPrice!);
    expect(bull.conservativeZone).toEqual({
      low: 200 - bear.conservativeZone!.high,
      high: 200 - bear.conservativeZone!.low,
    });
    expect(bull.stage).toBe(bear.stage);
  });

  it('shows "No confirmation" and stage 1 after only a false first break', () => {
    // Truncate right after the false first break (index 40), before the
    // close through the higher low at index 43.
    const setup = analyzeIct8(bearishSetup().slice(0, 42), { gaps: bearishGaps });

    expect(setup).toMatchObject({
      direction: 'bearish',
      sweepIndex: 34,
      leadPrice: 98,
      noConfirmationIndex: 40,
      noConfirmationPrice: 110,
      stage: 1,
    });
    expect(setup?.chochIndex).toBeUndefined();
    expect(setup?.conservativeZone).toBeUndefined();
  });

  it('stays at stage 2 with the partial marked before price returns to the zone', () => {
    const setup = analyzeIct8(bearishSetup().slice(0, 47), { gaps: bearishGaps }); // through index 46

    expect(setup).toMatchObject({
      stage: 2,
      chochIndex: 43,
      partialPrice: 88,
      partialIndex: 45,
      stopPrice: 120,
    });
    expect(setup?.returnIndex).toBeUndefined();
  });

  it('cancels the setup when a candle closes above the stop', () => {
    const bars = [
      ...bearishSetup(),
      { time: 49 * 60_000, open: 111, high: 122, low: 120, close: 121 },
    ];

    expect(analyzeIct8(bars, { gaps: bearishGaps })).toBeNull();
  });

  it('omits the final target when its reward is less than 2x risk', () => {
    // A wide zone (100–120) makes the entry edge 100 with risk 20 to the
    // 120 stop, so the 83 swing low pays only 17 — under 2x, so no final
    // target is shown.
    const setup = analyzeIct8(bearishSetup(), {
      gaps: [{ direction: 'bearish', low: 100, high: 120, startIndex: 34, confirmedIndex: 43 }],
    });

    expect(setup).toMatchObject({
      stage: 3,
      conservativeZone: { low: 100, high: 120 },
      entryPrice: 100,
      stopPrice: 120,
      partialPrice: 88,
    });
    expect(setup?.finalTargetPrice).toBeUndefined();
  });

  it('gives no setup with no sweep, or on empty bars', () => {
    const noSweep = path(run(100, [[-2, 8], [3, 8], [-3, 3], [3, 8], [-4, 4], [5, 3], [-4, 8]]));
    expect(analyzeIct8(noSweep)?.sweepIndex).toBeUndefined();
    expect(analyzeIct8([])).toBeNull();
  });
});
