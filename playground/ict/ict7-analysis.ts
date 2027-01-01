import { findConfirmedSwings, type SwingPoint } from './ict1-analysis';
import { analyzeStructure } from './ict4-analysis';
import { analyzeFairValueGaps, type FairValueGap } from './ict6-analysis';

export interface Ict7Bar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export type Ict7Direction = 'bullish' | 'bearish';

export interface Ict7TimeframeDirections {
  fourHour: Ict7Direction | null;
  oneHour: Ict7Direction | null;
  /** Informational only; it does not participate in route agreement. */
  daily: Ict7Direction | null;
}

export type Ict7TimeframeAgreement = 'agree' | 'disagree' | 'insufficient-data';

export interface Ict7TimeframeCheck extends Ict7TimeframeDirections {
  route: Ict7Direction;
  agreement: Ict7TimeframeAgreement;
}

/** Direction of the latest closed-candle BOS or CHoCH in a timeframe. */
export function latestIct7StructureDirection(
  bars: readonly Ict7Bar[],
): Ict7Direction | null {
  if (bars.length === 0) return null;
  const breaks = analyzeStructure(bars).breaks;
  const latest = breaks.reduce<typeof breaks[number] | null>(
    (selected, event) => !selected || event.index > selected.index ? event : selected,
    null,
  );
  return latest?.direction ?? null;
}

/**
 * Combine independently computed structure directions for the ICT7 filter.
 * A missing 4h/1h direction is insufficient data. Daily is explicitly
 * informational: only 4h, 1h and the current route must agree.
 */
export function evaluateIct7TimeframeCheck(
  route: Ict7Direction,
  directions: Ict7TimeframeDirections,
): Ict7TimeframeCheck {
  const agreement: Ict7TimeframeAgreement = directions.fourHour === null || directions.oneHour === null
    ? 'insufficient-data'
    : directions.fourHour === route && directions.oneHour === route
      ? 'agree'
      : 'disagree';
  return { route, ...directions, agreement };
}

/** Explain a known disagreement in terms of the setup and both higher timeframes. */
export function explainIct7TimeframeDisagreement(
  route: Ict7Direction,
  directions: Ict7TimeframeDirections,
): string | null {
  const { fourHour, oneHour } = directions;
  if (fourHour === null || oneHour === null) return null;
  const setup = route === 'bullish' ? 'UP' : 'DOWN';
  const fourHourText = fourHour === 'bullish' ? 'UP' : 'DOWN';
  const oneHourText = oneHour === 'bullish' ? 'UP' : 'DOWN';
  if (fourHour === oneHour && fourHour !== route) {
    return `SIT OUT: setup is ${setup} but 4h and 1h are ${fourHourText}`;
  }
  return `SIT OUT: setup is ${setup}; 4h is ${fourHourText} and 1h is ${oneHourText}`;
}

/** Explain why the higher-timeframe direction check cannot yet be evaluated. */
export function explainIct7TimeframeUnavailable(input: {
  supported: boolean;
  loading: boolean;
  directions: Ict7TimeframeDirections;
}): string | null {
  if (!input.supported) return 'Switch to 5m, 15m or 30m for the 4h/1h check';
  if (input.loading) return 'Loading higher-timeframe data…';
  if (input.directions.fourHour === null || input.directions.oneHour === null) {
    return '4h/1h direction not available yet';
  }
  return null;
}

/** Compute latest BOS/CHoCH direction for 4h, 1h and daily closed-bar series. */
export function analyzeIct7TimeframeCheck(
  route: Ict7Direction,
  fourHourBars: readonly Ict7Bar[],
  oneHourBars: readonly Ict7Bar[],
  dailyBars: readonly Ict7Bar[],
): Ict7TimeframeCheck {
  return evaluateIct7TimeframeCheck(route, {
    fourHour: latestIct7StructureDirection(fourHourBars),
    oneHour: latestIct7StructureDirection(oneHourBars),
    daily: latestIct7StructureDirection(dailyBars),
  });
}

/** Which side of the range the liquidity sweep took. Sweeping a swing high
 *  (wick above it, close back inside) leads to a bearish route down; sweeping
 *  a swing low leads to a bullish route up. */
export type Ict7SweepSide = 'high' | 'low';

export interface Ict7Route {
  direction: Ict7Direction;
  sweepSide: Ict7SweepSide;
  /** Candle whose wick swept the swing and closed back inside. */
  sweepIndex: number;
  /** The confirmed swing that was swept. */
  swingIndex: number;
  swingPrice: number;
  /** Extreme wick of the sweep candle; a later close beyond it invalidates. */
  sweepWickPrice: number;
  /** Internal CHoCH candle that followed the sweep. */
  chochIndex: number;
  chochPrice: number;
  /** FVG created by the post-CHoCH move, if price has returned to it. */
  fvg?: FairValueGap;
  /** First candle after both the CHoCH and FVG confirmation whose range returns to the FVG, if any. */
  fvgReturnIndex?: number;
  /** 2 = sweep + CHoCH done, awaiting the FVG return. 3 = price has returned. */
  stage: 2 | 3;
  /** Nearest unreached swing low (bearish route) or swing high (bullish route) beyond the CHoCH. */
  targetPrice: number;
  targetSwingIndex: number;
  /** Sweep wick extreme; a candle close beyond it removes the route. */
  invalidationPrice: number;
  /** Index of the target swing candle, for drawing the route endpoint. */
  targetIndex: number;
}

export interface Ict7AnalysisOptions {
  swings?: readonly SwingPoint[];
  chochEvents?: readonly ReturnType<typeof analyzeStructure>['breaks'][number][];
  gaps?: readonly FairValueGap[];
  /** How many recent FVGs to consider. Defaults to the ICT6 window of 60. */
  maxGaps?: number;
  /** Ignore sweeps older than this many candles before the last bar. Default 30. */
  maxSweepAgeCandles?: number;
}

export const ICT7_DEFAULT_MAX_SWEEP_AGE_CANDLES = 30;

export interface Ict7PendingSweep {
  direction: Ict7Direction;
  sweepIndex: number;
  sweepPrice: number;
  swingIndex: number;
  swingPrice: number;
  closeLevel: number;
  /** Confirmed swing candle that supplies the pending CHoCH close level. */
  closeLevelIndex: number;
}

export interface Ict7HistoricalSweep {
  /** Closed candle that swept a confirmed swing. */
  sweepIndex: number;
  side: Ict7SweepSide;
  swingIndex: number;
  swingPrice: number;
}

/** Return every sweep in the supplied closed-bar history, independent of the
 * active route's age window. The same confirmed-swing and sweep rule used by
 * route analysis is shared here. */
export function findIct7HistoricalSweeps(bars: readonly Ict7Bar[]): Ict7HistoricalSweep[] {
  if (bars.length === 0) return [];
  return findSweeps(bars, findConfirmedSwings(bars)).map(({ index, side, swing }) => ({
    sweepIndex: index,
    side,
    swingIndex: swing.index,
    swingPrice: swing.price,
  }));
}

export type Ict7SignalStatus = 'READY' | 'WAIT' | 'SIT OUT' | 'CANCELLED';

export interface Ict7Readiness {
  status: Ict7SignalStatus;
  rewardRiskRatio: number | null;
}

/**
 * Measure a route's remaining reward against risk from the latest closed close.
 * This is a visual readiness check only; it does not create or place an order.
 */
export function calculateIct7RewardRiskRatio(route: Ict7Route, referencePrice: number): number | null {
  if (!Number.isFinite(referencePrice)) return null;
  const risk = Math.abs(referencePrice - route.invalidationPrice);
  const reward = route.direction === 'bullish'
    ? route.targetPrice - referencePrice
    : referencePrice - route.targetPrice;
  if (risk <= 0 || reward <= 0) return null;
  return reward / risk;
}

/** Green is reserved for a completed return, aligned 4h/1h structure, and at least 2R. */
export function evaluateIct7Readiness(input: {
  route: Ict7Route | null;
  pendingSweep: Ict7PendingSweep | null;
  directions: Ict7TimeframeDirections;
  referencePrice: number | null;
  cancelled?: boolean;
  loading?: boolean;
}): Ict7Readiness {
  const rewardRiskRatio = input.route && input.referencePrice !== null
    ? calculateIct7RewardRiskRatio(input.route, input.referencePrice)
    : null;
  if (input.cancelled) return { status: 'CANCELLED', rewardRiskRatio };

  const routeDirection = input.route?.direction ?? input.pendingSweep?.direction ?? null;
  const { fourHour, oneHour } = input.directions;
  if (routeDirection && fourHour && oneHour
    && (fourHour !== oneHour || fourHour !== routeDirection)) {
    return { status: 'SIT OUT', rewardRiskRatio };
  }
  if (input.loading) return { status: 'WAIT', rewardRiskRatio };

  const timeframesAgree = routeDirection !== null
    && fourHour === routeDirection
    && oneHour === routeDirection;
  const ready = input.route?.stage === 3
    && timeframesAgree
    && rewardRiskRatio !== null
    && rewardRiskRatio >= 2;
  return { status: ready ? 'READY' : 'WAIT', rewardRiskRatio };
}

interface SweepCandidate {
  index: number;
  side: Ict7SweepSide;
  swing: SwingPoint;
  wickPrice: number;
}

function findSweeps(
  bars: readonly Ict7Bar[],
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

function sweepWasInvalidated(sweep: SweepCandidate, bars: readonly Ict7Bar[]): boolean {
  for (let index = sweep.index + 1; index < bars.length; index += 1) {
    const close = bars[index]!.close;
    if (sweep.side === 'high' ? close > sweep.wickPrice : close < sweep.wickPrice) return true;
  }
  return false;
}

/**
 * The route target: the nearest confirmed swing in the route direction beyond
 * the CHoCH level that price has not reached since the CHoCH. Swings price has
 * already traded through are spent, so they are skipped.
 */
function nextTargetSwing(
  bars: readonly Ict7Bar[],
  swings: readonly SwingPoint[],
  direction: Ict7Direction,
  choch: { index: number; price: number },
): SwingPoint | undefined {
  const kind = direction === 'bullish' ? 'high' : 'low';
  const beyond = direction === 'bullish'
    ? (price: number) => price > choch.price
    : (price: number) => price < choch.price;
  const reached = (price: number): boolean => {
    for (let index = choch.index + 1; index < bars.length; index += 1) {
      const bar = bars[index]!;
      if (direction === 'bullish' ? bar.high >= price : bar.low <= price) return true;
    }
    return false;
  };
  return swings
    .filter((swing) => swing.kind === kind && swing.index < choch.index && beyond(swing.price))
    .sort((a, b) => Math.abs(a.price - choch.price) - Math.abs(b.price - choch.price))
    .find((swing) => !reached(swing.price));
}

/**
 * Find the most recent "possible route" (test scenario only):
 *
 * 1. Liquidity sweep — a wick beyond a confirmed swing high/low that closes
 *    back inside the swing level.
 * 2. An internal CHoCH in the opposite direction after the sweep.
 * 3. Price returns to an FVG created by that post-CHoCH move.
 *
 * A route exists from step 2 (`stage: 2`), becomes `stage: 3` once price
 * returns to the FVG, and is removed when a candle closes beyond the sweep
 * wick (invalidation) or when price reaches the target swing. Only the most
 * recent live route is returned. This is a drawing aid, not a prediction:
 * no orders, no probabilities.
 */
export function analyzeIct7(
  bars: readonly Ict7Bar[],
  options: Ict7AnalysisOptions = {},
): Ict7Route | null {
  if (bars.length === 0) return null;
  const swings = options.swings ?? findConfirmedSwings(bars);
  const chochs = (options.chochEvents ?? analyzeStructure(bars).breaks).filter(
    (event) => event.label === 'CHoCH' && event.kind === 'internal',
  );
  const gaps = options.gaps ?? analyzeFairValueGaps(bars, options.maxGaps ?? 60);
  const maxSweepAge = Math.max(
    0,
    Math.floor(options.maxSweepAgeCandles ?? ICT7_DEFAULT_MAX_SWEEP_AGE_CANDLES),
  );
  const lastIndex = bars.length - 1;
  const sweeps = findSweeps(bars, swings).filter(
    (sweep) => lastIndex - sweep.index <= maxSweepAge,
  );
  if (sweeps.length === 0 || chochs.length === 0) return null;

  // Most recent sweep first: a route must survive to the last closed candle.
  for (let sweepPos = sweeps.length - 1; sweepPos >= 0; sweepPos -= 1) {
    const sweep = sweeps[sweepPos]!;
    if (sweepWasInvalidated(sweep, bars)) continue;
    const direction: Ict7Direction = sweep.side === 'high' ? 'bearish' : 'bullish';
    const choch = chochs.find(
      (event) => event.index > sweep.index && event.direction === direction,
    );
    if (!choch) continue;
    const target = nextTargetSwing(bars, swings, direction, choch);
    if (!target) continue;

    const invalidationPrice = sweep.wickPrice;

    // FVG created by the move that produced the CHoCH (confirmed no later than
    // the next candle, in the route direction), then the first candle after
    // both events whose range returns into it.
    const gap = gaps.find(
      (candidate) =>
        candidate.direction === direction
        && candidate.confirmedIndex >= sweep.index
        && candidate.confirmedIndex <= choch.index + 1,
    );
    let fvgReturnIndex: number | undefined;
    if (gap) {
      for (let index = Math.max(choch.index, gap.confirmedIndex) + 1; index < bars.length; index += 1) {
        const bar = bars[index]!;
        if (bar.low <= gap.high && bar.high >= gap.low) {
          fvgReturnIndex = index;
          break;
        }
      }
    }

    return {
      direction,
      sweepSide: sweep.side,
      sweepIndex: sweep.index,
      swingIndex: sweep.swing.index,
      swingPrice: sweep.swing.price,
      sweepWickPrice: sweep.wickPrice,
      chochIndex: choch.index,
      chochPrice: choch.price,
      ...(gap ? { fvg: gap } : {}),
      ...(fvgReturnIndex !== undefined ? { fvgReturnIndex } : {}),
      stage: fvgReturnIndex !== undefined ? 3 : 2,
      targetPrice: target.price,
      targetSwingIndex: target.index,
      invalidationPrice,
      targetIndex: target.index,
    };
  }
  return null;
}

/** Explain why ICT7 has no live route, for the always-visible status panel. */
export function explainIct7NoRoute(
  bars: readonly Ict7Bar[],
  options: Ict7AnalysisOptions = {},
): string | null {
  if (analyzeIct7(bars, options)) return null;
  if (bars.length === 0) return 'No recent sweep';

  const swings = options.swings ?? findConfirmedSwings(bars);
  const breaks = (options.chochEvents ?? analyzeStructure(bars).breaks).filter(
    (event) => event.label === 'CHoCH' && event.kind === 'internal',
  );
  const maxSweepAge = Math.max(0, Math.floor(options.maxSweepAgeCandles ?? ICT7_DEFAULT_MAX_SWEEP_AGE_CANDLES));
  const lastIndex = bars.length - 1;
  const sweeps = findSweeps(bars, swings).filter((sweep) => lastIndex - sweep.index <= maxSweepAge);
  if (sweeps.length === 0) return 'No recent sweep';

  // Explain the newest sweep first, matching the “most recent route” rule.
  const sweep = sweeps[sweeps.length - 1]!;
  if (sweepWasInvalidated(sweep, bars)) return 'Cancelled';
  const direction: Ict7Direction = sweep.side === 'high' ? 'bearish' : 'bullish';
  const choch = breaks.find((event) => event.index > sweep.index && event.direction === direction);
  if (!choch) {
    const precedingSwing = swings
      .filter((point) => point.index < sweep.index && point.kind === (sweep.side === 'high' ? 'low' : 'high'))
      .sort((a, b) => b.index - a.index)[0];
    const threshold = precedingSwing
      ? `: close ${direction === 'bearish' ? 'below' : 'above'} ${Number(precedingSwing.price.toFixed(8))}`
      : '';
    return `Sweep found, waiting for CHoCH${threshold}`;
  }

  for (let index = sweep.index + 1; index < bars.length; index += 1) {
    const close = bars[index]!.close;
    if (sweep.side === 'high' ? close > sweep.wickPrice : close < sweep.wickPrice) return 'Cancelled';
  }

  return 'No target left';
}

/** Return the latest valid sweep that is still waiting for its opposite internal CHoCH. */
export function findIct7PendingSweep(
  bars: readonly Ict7Bar[],
  options: Ict7AnalysisOptions = {},
): Ict7PendingSweep | null {
  const swings = options.swings ?? findConfirmedSwings(bars);
  const breaks = (options.chochEvents ?? analyzeStructure(bars).breaks).filter(
    (event) => event.label === 'CHoCH' && event.kind === 'internal',
  );
  const maxAge = Math.max(0, Math.floor(options.maxSweepAgeCandles ?? ICT7_DEFAULT_MAX_SWEEP_AGE_CANDLES));
  const lastIndex = bars.length - 1;
  const sweeps = findSweeps(bars, swings).filter((sweep) => lastIndex - sweep.index <= maxAge);
  for (let i = sweeps.length - 1; i >= 0; i -= 1) {
    const sweep = sweeps[i]!;
    if (sweepWasInvalidated(sweep, bars)) continue;
    const direction: Ict7Direction = sweep.side === 'high' ? 'bearish' : 'bullish';
    if (breaks.some((event) => event.index > sweep.index && event.direction === direction)) continue;
    const swingKind = sweep.side === 'high' ? 'low' : 'high';
    const precedingSwing = swings.filter((point) => point.index < sweep.index && point.kind === swingKind)
      .sort((a, b) => b.index - a.index)[0];
    if (!precedingSwing) continue;
    return {
      direction,
      sweepIndex: sweep.index,
      sweepPrice: sweep.wickPrice,
      swingIndex: sweep.swing.index,
      swingPrice: sweep.swing.price,
      closeLevel: precedingSwing.price,
      closeLevelIndex: precedingSwing.index,
    };
  }
  return null;
}
