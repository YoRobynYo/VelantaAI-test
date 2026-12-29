import { findConfirmedSwings, type SwingPoint } from './ict1-analysis';
import { analyzeFairValueGaps, type FairValueGap } from './ict6-analysis';

export interface Ict8Bar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export type Ict8Direction = 'bullish' | 'bearish';

/** Which side of the range the liquidity sweep took. Sweeping a swing high
 *  (wick above it, close back inside) leads to a bearish setup down; sweeping
 *  a swing low leads to a bullish setup up. The two cases are exact mirrors. */
export type Ict8SweepSide = 'high' | 'low';

export interface Ict8Zone {
  /** Lower edge of the zone. */
  low: number;
  /** Upper edge of the zone. */
  high: number;
}

export interface Ict8Setup {
  direction: Ict8Direction;
  sweepSide: Ict8SweepSide;
  /** Candle whose wick swept the swing and closed back inside (step 1). */
  sweepIndex: number;
  /** The confirmed swing that was swept. */
  swingIndex: number;
  swingPrice: number;
  /** Extreme wick of the sweep candle. */
  sweepWickPrice: number;
  /**
   * The swing that led to the swept swing: the higher low before a swept
   * swing high (bearish), or the lower high before a swept swing low
   * (bullish). A close through this level confirms the CHoCH (step 2).
   */
  leadIndex: number;
  leadPrice: number;
  /** First smaller break after the sweep that did not reach the lead level. */
  noConfirmationIndex?: number;
  /** The smaller swing level that was closed through without confirmation. */
  noConfirmationPrice?: number;
  /** First candle after the sweep closing through the lead level (step 2). */
  chochIndex?: number;
  /** The lead level that was closed through. */
  chochPrice?: number;
  /** Last up candle before the breaking drop (bearish) or last down candle
   *  before the breaking rally (bullish): the candle the drop/rally started from. */
  originIndex?: number;
  /** Conservative zone (step 3): the imbalance left by the breaking move,
   *  or the origin candle's range when the move left no imbalance. */
  conservativeZone?: Ict8Zone;
  conservativeZoneSource?: 'fvg' | 'origin';
  fvg?: FairValueGap;
  /** Higher "risky" zone near the top (bearish): swept swing price to the
   *  sweep wick. Mirrored near the bottom for bullish. */
  riskyZone: Ict8Zone;
  /** 1 = sweep only. 2 = CHoCH confirmed, awaiting the return to the zone.
   *  3 = price has returned to the conservative zone. */
  stage: 1 | 2 | 3;
  /** Entry reference: the zone edge price reaches first on the way back in. */
  entryPrice?: number;
  /** Just beyond the far edge of the conservative zone. */
  stopPrice?: number;
  /** Extreme low (bearish) / high (bullish) made after the CHoCH close and
   *  before the return to the zone. */
  partialPrice?: number;
  partialIndex?: number;
  /** Next swing beyond the partial, only when its reward is at least 2x risk. */
  finalTargetPrice?: number;
  finalTargetSwingIndex?: number;
  /** First candle after the CHoCH whose range returns to the conservative zone. */
  returnIndex?: number;
}

export interface Ict8AnalysisOptions {
  swings?: readonly SwingPoint[];
  gaps?: readonly FairValueGap[];
  /** How many recent FVGs to consider. Defaults to the ICT6 window of 60. */
  maxGaps?: number;
}

interface SweepCandidate {
  index: number;
  side: Ict8SweepSide;
  swing: SwingPoint;
  wickPrice: number;
}

function findSweeps(
  bars: readonly Ict8Bar[],
  swings: readonly SwingPoint[],
): SweepCandidate[] {
  const sweeps: SweepCandidate[] = [];
  for (const swing of swings) {
    for (let index = swing.index + 1; index < bars.length; index += 1) {
      const bar = bars[index]!;
      if (swing.kind === 'high') {
        if (bar.high > swing.price && bar.close <= swing.price) {
          sweeps.push({ index, side: 'high', swing, wickPrice: bar.high });
          break;
        }
        // Price travelled on through the swing without closing back inside:
        // this swing can no longer be swept by a later candle.
        if (bar.close > swing.price) break;
      } else {
        if (bar.low < swing.price && bar.close >= swing.price) {
          sweeps.push({ index, side: 'low', swing, wickPrice: bar.low });
          break;
        }
        if (bar.close < swing.price) break;
      }
    }
  }
  return sweeps.sort((a, b) => a.index - b.index || a.swing.index - b.swing.index);
}

/**
 * Build the setup for one sweep. Bearish and bullish are exact mirrors: every
 * comparison below is written once, with the direction only flipping which
 * side counts as "through" a level.
 *
 * 1. Sweep: a wick beyond a confirmed swing that closes back inside.
 * 2. Confirmation: a candle closes through the higher low that led to the
 *    swept swing high (lower high, mirrored). A close through a smaller
 *    swing first is only a "no confirmation" break.
 * 3. Return: price comes back to the conservative zone — the imbalance the
 *    breaking move left, starting from the last opposite candle before it.
 *
 * The setup is cancelled (not returned) when a candle closes beyond the stop.
 * Drawing aid only: no orders.
 */
function buildSetup(
  bars: readonly Ict8Bar[],
  swings: readonly SwingPoint[],
  gaps: readonly FairValueGap[],
  sweep: SweepCandidate,
): Ict8Setup | null {
  const bearish = sweep.side === 'high';
  const direction: Ict8Direction = bearish ? 'bearish' : 'bullish';
  const lastIndex = bars.length - 1;
  const sortedSwings = [...swings].sort((a, b) => a.index - b.index);

  // The swing that led to the swept swing: most recent opposite swing before
  // it, and it must itself be a higher low (bearish) / lower high (bullish).
  const leadKind = bearish ? 'low' : 'high';
  const lead = [...sortedSwings]
    .reverse()
    .find((swing) => swing.kind === leadKind && swing.index < sweep.swing.index);
  if (!lead) return null;
  const priorLead = [...sortedSwings]
    .reverse()
    .find((swing) => swing.kind === leadKind && swing.index < lead.index);
  if (priorLead && (bearish ? lead.price <= priorLead.price : lead.price >= priorLead.price)) {
    return null;
  }

  const throughLead = (close: number): boolean =>
    bearish ? close < lead.price : close > lead.price;
  const beyondWick = (close: number): boolean =>
    bearish ? close > sweep.wickPrice : close < sweep.wickPrice;

  // Step 2: first close through the lead level after the sweep.
  let chochIndex: number | undefined;
  for (let index = sweep.index + 1; index < bars.length; index += 1) {
    if (throughLead(bars[index]!.close)) {
      chochIndex = index;
      break;
    }
  }

  // A close back beyond the sweep wick before confirmation kills the sweep.
  const scanEnd = chochIndex ?? lastIndex;
  for (let index = sweep.index + 1; index <= scanEnd; index += 1) {
    if (beyondWick(bars[index]!.close)) return null;
  }

  // Smaller break: a close through an intermediate swing on the near side of
  // the lead level, without reaching the lead level itself.
  let noConfirmationIndex: number | undefined;
  let noConfirmationPrice: number | undefined;
  for (const candidate of sortedSwings) {
    if (candidate.kind !== leadKind || candidate.index <= sweep.index) continue;
    if (chochIndex !== undefined && candidate.index >= chochIndex) continue;
    if (bearish ? candidate.price <= lead.price : candidate.price >= lead.price) continue;
    for (let index = candidate.index + 1; index < bars.length; index += 1) {
      if (chochIndex !== undefined && index >= chochIndex) break;
      const close = bars[index]!.close;
      const throughCandidate = bearish ? close < candidate.price : close > candidate.price;
      if (throughCandidate && !throughLead(close)) {
        noConfirmationIndex = index;
        noConfirmationPrice = candidate.price;
        break;
      }
    }
    if (noConfirmationIndex !== undefined) break;
  }

  const riskyZone: Ict8Zone = bearish
    ? { low: sweep.swing.price, high: sweep.wickPrice }
    : { low: sweep.wickPrice, high: sweep.swing.price };

  const base: Ict8Setup = {
    direction,
    sweepSide: sweep.side,
    sweepIndex: sweep.index,
    swingIndex: sweep.swing.index,
    swingPrice: sweep.swing.price,
    sweepWickPrice: sweep.wickPrice,
    leadIndex: lead.index,
    leadPrice: lead.price,
    ...(noConfirmationIndex !== undefined && noConfirmationPrice !== undefined
      ? { noConfirmationIndex, noConfirmationPrice }
      : {}),
    riskyZone,
    stage: 1,
  };
  if (chochIndex === undefined) return base;

  // Origin candle: last up candle before the breaking drop (bearish), or
  // last down candle before the breaking rally (bullish).
  const isOriginCandle = (bar: Ict8Bar): boolean =>
    bearish ? bar.close > bar.open : bar.close < bar.open;
  let originIndex: number | undefined;
  for (let index = chochIndex - 1; index >= sweep.index; index -= 1) {
    if (isOriginCandle(bars[index]!)) {
      originIndex = index;
      break;
    }
  }
  if (originIndex === undefined) {
    for (let index = chochIndex - 1; index >= 0; index -= 1) {
      if (isOriginCandle(bars[index]!)) {
        originIndex = index;
        break;
      }
    }
  }

  // Conservative zone: the imbalance left by the breaking move — the first
  // gap in the setup direction confirmed after the origin candle, up to and
  // including the CHoCH candle — falling back to the origin candle's range
  // when the move left no imbalance.
  const gapFrom = originIndex ?? sweep.index;
  const gap = gaps
    .filter(
      (candidate) =>
        candidate.direction === direction
        && candidate.confirmedIndex >= gapFrom
        && candidate.confirmedIndex <= chochIndex,
    )
    .sort((a, b) => a.confirmedIndex - b.confirmedIndex)[0];
  const originBar = originIndex !== undefined ? bars[originIndex] : undefined;
  const conservativeZone: Ict8Zone | undefined = gap
    ? { low: gap.low, high: gap.high }
    : originBar
      ? { low: originBar.low, high: originBar.high }
      : undefined;
  if (!conservativeZone) return null;

  const entryPrice = bearish ? conservativeZone.low : conservativeZone.high;
  const stopPrice = bearish ? conservativeZone.high : conservativeZone.low;
  const risk = Math.abs(stopPrice - entryPrice);
  if (!(risk > 0)) return null;

  // Cancel: a candle closing beyond the stop after the CHoCH.
  for (let index = chochIndex + 1; index < bars.length; index += 1) {
    const close = bars[index]!.close;
    if (bearish ? close > stopPrice : close < stopPrice) return null;
  }

  // Step 3: first later candle whose range returns into the zone.
  let returnIndex: number | undefined;
  for (let index = chochIndex + 1; index < bars.length; index += 1) {
    const bar = bars[index]!;
    if (bar.low <= conservativeZone.high && bar.high >= conservativeZone.low) {
      returnIndex = index;
      break;
    }
  }

  // Partial: the extreme made after the CHoCH close, before the return.
  const partialEnd = returnIndex !== undefined ? returnIndex - 1 : lastIndex;
  let partialPrice = bearish ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY;
  let partialIndex = chochIndex;
  for (let index = chochIndex; index <= partialEnd; index += 1) {
    const bar = bars[index]!;
    const extreme = bearish ? bar.low : bar.high;
    if (bearish ? extreme < partialPrice : extreme > partialPrice) {
      partialPrice = extreme;
      partialIndex = index;
    }
  }

  // Final target: the next swing beyond the partial, only at 2x risk or more.
  const targetKind = bearish ? 'low' : 'high';
  const finalSwing = sortedSwings
    .filter(
      (swing) =>
        swing.kind === targetKind
        && (bearish ? swing.price < partialPrice : swing.price > partialPrice),
    )
    .sort((a, b) => Math.abs(a.price - partialPrice) - Math.abs(b.price - partialPrice))[0];
  const meetsReward = finalSwing !== undefined
    && Math.abs(entryPrice - finalSwing.price) >= 2 * risk;

  return {
    ...base,
    chochIndex,
    chochPrice: lead.price,
    ...(originIndex !== undefined ? { originIndex } : {}),
    conservativeZone,
    conservativeZoneSource: gap ? 'fvg' : 'origin',
    ...(gap ? { fvg: gap } : {}),
    stage: returnIndex !== undefined ? 3 : 2,
    entryPrice,
    stopPrice,
    partialPrice,
    partialIndex,
    ...(meetsReward && finalSwing
      ? { finalTargetPrice: finalSwing.price, finalTargetSwingIndex: finalSwing.index }
      : {}),
    ...(returnIndex !== undefined ? { returnIndex } : {}),
  };
}

/**
 * Find the most recent "ICT 8 — CHoCH Confirmation" setup (test scenario
 * only), using closed candles. Only the most recent live setup is returned:
 * a setup cancelled by a close beyond its stop is skipped, and a sweep that
 * was closed back through its wick is dead. A sweep with only a smaller
 * break is returned at stage 1 so it can be labelled "No confirmation".
 */
export function analyzeIct8(
  bars: readonly Ict8Bar[],
  options: Ict8AnalysisOptions = {},
): Ict8Setup | null {
  if (bars.length === 0) return null;
  const swings = options.swings ?? findConfirmedSwings(bars);
  const gaps = options.gaps ?? analyzeFairValueGaps(bars, options.maxGaps ?? 60);
  const sweeps = findSweeps(bars, swings);

  // Most recent sweep first: the setup must survive to the last closed candle.
  for (let sweepPos = sweeps.length - 1; sweepPos >= 0; sweepPos -= 1) {
    const setup = buildSetup(bars, swings, gaps, sweeps[sweepPos]!);
    if (setup) return setup;
  }
  return null;
}
