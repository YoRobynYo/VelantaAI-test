export interface Ict3Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

/** The first implementation uses two candles on either side of a pivot. */
export const ICT3_PIVOT_WIDTH = 2;
const DEFAULT_TOUCH_TOLERANCE_PCT = 0.1;

export type Ict3LineKind = 'support' | 'resistance';
export type Ict3SwingKind = 'high' | 'low';
export type Ict3Direction = 'bullish' | 'bearish';
export type Ict3EventKind = 'break' | 'retest' | 'structure-valid' | 'exit';
export type Ict3SequencePhase = 'waiting-break' | 'waiting-retest' | 'valid' | 'exited';

export interface Ict3SwingPoint {
  index: number;
  time: number;
  kind: Ict3SwingKind;
  price: number;
}

export interface Ict3Trendline {
  kind: Ict3LineKind;
  first: Ict3SwingPoint;
  second: Ict3SwingPoint;
  touches: number[];
  slope: number;
  intercept: number;
  startIndex: number;
  endIndex: number;
}

export interface Ict3Event {
  event: Ict3EventKind;
  direction: Ict3Direction;
  lineKind: Ict3LineKind;
  barIndex: number;
  barTime: number;
  linePrice: number;
  markerPrice: number;
}

export interface Ict3Structure {
  direction: Ict3Direction;
  phase: Ict3SequencePhase;
  brokenLine: Ict3Trendline;
  exitGuide?: Ict3Trendline;
  breakIndex?: number;
  retestIndex?: number;
  exitIndex?: number;
}

export interface Ict3Analysis {
  swings: Ict3SwingPoint[];
  support?: Ict3Trendline;
  resistance?: Ict3Trendline;
  events: Ict3Event[];
  structures: Ict3Structure[];
}

export interface Ict3AnalysisOptions {
  /** Percentage of price used for wick-to-line touch and body-clearance checks. */
  touchTolerancePct?: number;
  /** Pivot width is named and configurable for future three-candle testing. */
  pivotWidth?: number;
}

interface LineCandidate {
  kind: Ict3LineKind;
  first: Ict3SwingPoint;
  second: Ict3SwingPoint;
  touches: number[];
  slope: number;
  intercept: number;
}

function finiteBar(bar: Ict3Candle | undefined): bar is Ict3Candle {
  if (!bar) return false;
  return [bar.time, bar.open, bar.high, bar.low, bar.close].every(Number.isFinite);
}

function linePrice(line: Pick<Ict3Trendline, 'slope' | 'intercept'>, index: number): number {
  return line.slope * index + line.intercept;
}

function absoluteTolerance(price: number, tolerancePct: number): number {
  return Math.abs(price) * Math.max(0, tolerancePct) / 100;
}

/** Return pivots that have both left and right confirmation candles. */
export function findConfirmedIct3Swings(
  bars: readonly Ict3Candle[],
  pivotWidth = ICT3_PIVOT_WIDTH,
): Ict3SwingPoint[] {
  const width = Math.max(1, Math.floor(pivotWidth));
  const swings: Ict3SwingPoint[] = [];

  for (let index = width; index < bars.length - width; index += 1) {
    const centre = bars[index];
    if (!finiteBar(centre)) continue;
    let isHigh = true;
    let isLow = true;
    for (let offset = 1; offset <= width; offset += 1) {
      const left = bars[index - offset];
      const right = bars[index + offset];
      if (!finiteBar(left) || !finiteBar(right)) {
        isHigh = false;
        isLow = false;
        break;
      }
      if (centre.high <= left.high || centre.high <= right.high) isHigh = false;
      if (centre.low >= left.low || centre.low >= right.low) isLow = false;
    }
    if (isHigh) swings.push({ index, time: centre.time, kind: 'high', price: centre.high });
    if (isLow) swings.push({ index, time: centre.time, kind: 'low', price: centre.low });
  }

  return swings.sort((a, b) => a.index - b.index || a.kind.localeCompare(b.kind));
}

function bodyPiercesBetween(
  bars: readonly Ict3Candle[],
  candidate: LineCandidate,
  tolerancePct: number,
): boolean {
  for (let index = candidate.first.index + 1; index < candidate.second.index; index += 1) {
    const bar = bars[index];
    if (!finiteBar(bar)) continue;
    const price = linePrice(candidate, index);
    const tolerance = absoluteTolerance(price, tolerancePct);
    if (candidate.kind === 'support' && Math.min(bar.open, bar.close) < price - tolerance) return true;
    if (candidate.kind === 'resistance' && Math.max(bar.open, bar.close) > price + tolerance) return true;
  }
  return false;
}

function touchIndices(
  bars: readonly Ict3Candle[],
  candidate: LineCandidate,
  tolerancePct: number,
): number[] {
  const touches: number[] = [];
  for (let index = candidate.first.index; index < bars.length; index += 1) {
    const bar = bars[index];
    if (!finiteBar(bar)) continue;
    const price = linePrice(candidate, index);
    const tolerance = absoluteTolerance(price, tolerancePct);
    const touchesLine = bar.low <= price + tolerance && bar.high >= price - tolerance;
    if (touchesLine) touches.push(index);
  }
  return touches;
}

function chooseTrendline(
  bars: readonly Ict3Candle[],
  swings: readonly Ict3SwingPoint[],
  kind: Ict3LineKind,
  tolerancePct: number,
): Ict3Trendline | undefined {
  const swingKind: Ict3SwingKind = kind === 'support' ? 'low' : 'high';
  const points = swings.filter((swing) => swing.kind === swingKind);
  const candidates: LineCandidate[] = [];

  for (let firstIndex = 0; firstIndex < points.length - 1; firstIndex += 1) {
    for (let secondIndex = firstIndex + 1; secondIndex < points.length; secondIndex += 1) {
      const first = points[firstIndex]!;
      const second = points[secondIndex]!;
      const slope = (second.price - first.price) / (second.index - first.index);
      if (kind === 'support' ? slope <= 0 : slope >= 0) continue;
      const candidate: LineCandidate = {
        kind,
        first,
        second,
        slope,
        intercept: first.price - slope * first.index,
        touches: [],
      };
      if (bodyPiercesBetween(bars, candidate, tolerancePct)) continue;
      candidate.touches = touchIndices(bars, candidate, tolerancePct);
      candidates.push(candidate);
    }
  }

  candidates.sort((left, right) => {
    // Touch count is the strongest quality signal; recency breaks ties.
    const touchDifference = right.touches.length - left.touches.length;
    if (touchDifference !== 0) return touchDifference;
    const secondDifference = right.second.index - left.second.index;
    if (secondDifference !== 0) return secondDifference;
    return right.first.index - left.first.index;
  });
  const selected = candidates[0];
  if (!selected) return undefined;

  return {
    kind,
    first: selected.first,
    second: selected.second,
    touches: selected.touches,
    slope: selected.slope,
    intercept: selected.intercept,
    startIndex: selected.first.index,
    endIndex: bars.length - 1,
  };
}

function traceStructure(
  bars: readonly Ict3Candle[],
  line: Ict3Trendline,
  exitGuide: Ict3Trendline | undefined,
  direction: Ict3Direction,
  tolerancePct: number,
): { events: Ict3Event[]; structure: Ict3Structure | undefined } {
  const events: Ict3Event[] = [];
  const isBullish = direction === 'bullish';
  let phase: Ict3SequencePhase = 'waiting-break';
  let breakIndex = -1;
  let retestIndex = -1;

  const addEvent = (event: Ict3EventKind, index: number, markerPrice: number, eventLine: Ict3Trendline = line): void => {
    const bar = bars[index];
    if (!bar) return;
    events.push({
      event,
      direction,
      lineKind: eventLine.kind,
      barIndex: index,
      barTime: bar.time,
      linePrice: linePrice(eventLine, index),
      markerPrice,
    });
  };

  for (let index = Math.max(line.second.index + 1, 1); index < bars.length; index += 1) {
    const bar = bars[index];
    const previous = bars[index - 1];
    if (!finiteBar(bar) || !finiteBar(previous)) continue;
    const price = linePrice(line, index);
    const previousPrice = linePrice(line, index - 1);
    const tolerance = absoluteTolerance(price, tolerancePct);
    const crossed = isBullish
      ? previous.close <= previousPrice && bar.close > price
      : previous.close >= previousPrice && bar.close < price;
    const touched = bar.low <= price + tolerance && bar.high >= price - tolerance;
    const respected = isBullish ? bar.close > price : bar.close < price;

    if (phase === 'waiting-break' && crossed) {
      phase = 'waiting-retest';
      breakIndex = index;
      addEvent('break', index, bar.close);
    } else if (phase === 'waiting-retest' && index > breakIndex) {
      if (touched && respected) {
        phase = 'valid';
        retestIndex = index;
        addEvent('retest', index, bar.close);
        addEvent('structure-valid', index, bar.close);
        break;
      }
      // A close back through the broken line invalidates this attempt. A later
      // closed candle may create a fresh break of the same selected line.
      if (isBullish ? bar.close < price - tolerance : bar.close > price + tolerance) {
        phase = 'waiting-break';
      }
    }
  }

  if (phase !== 'valid') return { events, structure: undefined };
  let exitIndex: number | undefined;
  if (exitGuide) {
    for (let index = retestIndex + 1; index < bars.length; index += 1) {
      const bar = bars[index];
      if (!finiteBar(bar)) continue;
      const guidePrice = linePrice(exitGuide, index);
      const violates = isBullish ? bar.close < guidePrice : bar.close > guidePrice;
      if (violates) {
        exitIndex = index;
        addEvent('exit', index, bar.close, exitGuide);
        break;
      }
    }
  }

  return {
    events,
    structure: {
      direction,
      phase: exitIndex === undefined ? 'valid' : 'exited',
      brokenLine: line,
      exitGuide,
      breakIndex,
      retestIndex,
      exitIndex,
    },
  };
}

/** Analyze closed candles for automatic ICT-3 trendline break/retest structures. */
export function analyzeIct3(
  bars: readonly Ict3Candle[],
  options: Ict3AnalysisOptions = {},
): Ict3Analysis {
  const tolerancePct = Math.max(0, options.touchTolerancePct ?? DEFAULT_TOUCH_TOLERANCE_PCT);
  const swings = findConfirmedIct3Swings(bars, options.pivotWidth ?? ICT3_PIVOT_WIDTH);
  const support = chooseTrendline(bars, swings, 'support', tolerancePct);
  const resistance = chooseTrendline(bars, swings, 'resistance', tolerancePct);
  const bullish = resistance
    ? traceStructure(bars, resistance, support, 'bullish', tolerancePct)
    : { events: [], structure: undefined };
  const bearish = support
    ? traceStructure(bars, support, resistance, 'bearish', tolerancePct)
    : { events: [], structure: undefined };

  return {
    swings,
    support,
    resistance,
    events: [...bullish.events, ...bearish.events].sort((left, right) => left.barIndex - right.barIndex),
    structures: [bullish.structure, bearish.structure].filter(
      (structure): structure is Ict3Structure => structure !== undefined,
    ),
  };
}

export function trendlinePrice(line: Ict3Trendline, index: number): number {
  return linePrice(line, index);
}
