/** Minimal OHLC candle shape used by ICT4 analysis. */
export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

export type CandlePattern =
  | 'hammer'
  | 'inverted-hammer'
  | 'shooting-star'
  | 'hanging-man'
  | 'bullish-engulfing'
  | 'bearish-engulfing'
  | 'morning-star'
  | 'evening-star'
  | 'bullish-marubozu'
  | 'bearish-marubozu'
  | 'doji'
  | 'spinning-top'
  | 'none';

export interface CandleAnatomy {
  body: number;
  range: number;
  upperWick: number;
  lowerWick: number;
  bodyRatio: number;
  closePosition: number;
  bullish: boolean;
  bearish: boolean;
}

export interface CandlePatternResult {
  pattern: CandlePattern;
  anatomy: CandleAnatomy;
}

const EPSILON = 1e-12;
const MARUBOZU_MAX_WICK_RATIO = 0.1;
const DOJI_MAX_BODY_RATIO = 0.1;
const SPINNING_TOP_MAX_BODY_RATIO = 0.35;
const STAR_MAX_MIDDLE_BODY_RATIO = 0.35;
const STAR_MIN_OUTER_BODY_RATIO = 0.5;
const STAR_MAX_MIDDLE_VS_FIRST_BODY = 0.5;
const ENGULFING_MIN_BODY_RATIO = 0.5;
const SIGNIFICANCE_LOOKBACK = 14;
const MIN_RANGE_VS_AVERAGE = 0.8;

export function getCandleAnatomy(candle: Candle): CandleAnatomy {
  const body = Math.abs(candle.close - candle.open);
  const range = Math.max(candle.high - candle.low, EPSILON);
  const upperWick = Math.max(0, candle.high - Math.max(candle.open, candle.close));
  const lowerWick = Math.max(0, Math.min(candle.open, candle.close) - candle.low);
  return {
    body,
    range,
    upperWick,
    lowerWick,
    bodyRatio: body / range,
    closePosition: (candle.close - candle.low) / range,
    bullish: candle.close > candle.open,
    bearish: candle.close < candle.open,
  };
}

function detectSingleCandle(candle: Candle): CandlePatternResult {
  const anatomy = getCandleAnatomy(candle);
  const marubozu = anatomy.bodyRatio >= 0.8 &&
    anatomy.upperWick / anatomy.range <= MARUBOZU_MAX_WICK_RATIO &&
    anatomy.lowerWick / anatomy.range <= MARUBOZU_MAX_WICK_RATIO;
  if (marubozu && anatomy.bullish) return { pattern: 'bullish-marubozu', anatomy };
  if (marubozu && anatomy.bearish) return { pattern: 'bearish-marubozu', anatomy };
  if (anatomy.bodyRatio <= DOJI_MAX_BODY_RATIO) return { pattern: 'doji', anatomy };

  const lowerWickShape = anatomy.lowerWick >= Math.max(anatomy.body * 2, EPSILON) &&
    anatomy.upperWick <= Math.max(anatomy.body, EPSILON) && anatomy.closePosition >= 0.65;
  if (lowerWickShape) {
    return { pattern: anatomy.bearish ? 'hanging-man' : 'hammer', anatomy };
  }
  const upperWickShape = anatomy.upperWick >= Math.max(anatomy.body * 2, EPSILON) &&
    anatomy.lowerWick <= Math.max(anatomy.body, EPSILON);
  if (upperWickShape && anatomy.closePosition <= 0.35) return { pattern: 'shooting-star', anatomy };
  if (upperWickShape && anatomy.closePosition >= 0.35) return { pattern: 'inverted-hammer', anatomy };
  const spinningTop = anatomy.bodyRatio <= SPINNING_TOP_MAX_BODY_RATIO &&
    anatomy.upperWick >= anatomy.body && anatomy.lowerWick >= anatomy.body;
  if (spinningTop) return { pattern: 'spinning-top', anatomy };
  return { pattern: 'none', anatomy };
}

function detectEngulfing(previous: Candle, current: Candle): CandlePatternResult {
  const anatomy = getCandleAnatomy(current);
  const previousAnatomy = getCandleAnatomy(previous);
  const decisive = anatomy.bodyRatio >= ENGULFING_MIN_BODY_RATIO;
  if (decisive && previousAnatomy.bearish && anatomy.bullish &&
      current.open <= previous.close && current.close >= previous.open) {
    return { pattern: 'bullish-engulfing', anatomy };
  }
  if (decisive && previousAnatomy.bullish && anatomy.bearish &&
      current.open >= previous.close && current.close <= previous.open) {
    return { pattern: 'bearish-engulfing', anatomy };
  }
  return { pattern: 'none', anatomy };
}

function detectStar(first: Candle, middle: Candle, third: Candle): CandlePatternResult {
  const firstA = getCandleAnatomy(first);
  const middleA = getCandleAnatomy(middle);
  const thirdA = getCandleAnatomy(third);
  const middleSmall = middleA.bodyRatio <= STAR_MAX_MIDDLE_BODY_RATIO &&
    middleA.body <= firstA.body * STAR_MAX_MIDDLE_VS_FIRST_BODY;
  const outerSolid = firstA.bodyRatio >= STAR_MIN_OUTER_BODY_RATIO &&
    thirdA.bodyRatio >= STAR_MIN_OUTER_BODY_RATIO;
  const midpoint = (first.open + first.close) / 2;
  if (outerSolid && firstA.bearish && middleSmall && thirdA.bullish && third.close > midpoint) {
    return { pattern: 'morning-star', anatomy: thirdA };
  }
  if (outerSolid && firstA.bullish && middleSmall && thirdA.bearish && third.close < midpoint) {
    return { pattern: 'evening-star', anatomy: thirdA };
  }
  return { pattern: 'none', anatomy: thirdA };
}

function significant(candles: readonly Candle[], index: number): boolean {
  const start = Math.max(0, index - SIGNIFICANCE_LOOKBACK);
  const count = index - start;
  if (count < 3) return true;
  let total = 0;
  for (let i = start; i < index; i += 1) total += candles[i]!.high - candles[i]!.low;
  const current = candles[index]!;
  return current.high - current.low >= total / count * MIN_RANGE_VS_AVERAGE;
}

/** Classify a completed candle at an index, including the reference's significance filter. */
export function detectCandlePatternAt(candles: readonly Candle[], index: number): CandlePatternResult {
  const current = candles[index];
  if (!current) return { pattern: 'none', anatomy: getCandleAnatomy({
    time: 0, open: 0, high: 0, low: 0, close: 0,
  }) };
  if (!significant(candles, index)) return { pattern: 'none', anatomy: getCandleAnatomy(current) };
  if (index >= 2) {
    const star = detectStar(candles[index - 2]!, candles[index - 1]!, current);
    if (star.pattern !== 'none') return star;
  }
  if (index > 0) {
    const engulfing = detectEngulfing(candles[index - 1]!, current);
    if (engulfing.pattern !== 'none') return engulfing;
  }
  return detectSingleCandle(current);
}

export const PATTERN_LABEL: Partial<Record<CandlePattern, string>> = {
  hammer: 'Hammer',
  'inverted-hammer': 'Inverted Hammer',
  'shooting-star': 'Shooting Star',
  'hanging-man': 'Hanging Man',
  'bullish-engulfing': 'Engulfing',
  'bearish-engulfing': 'Engulfing',
  'morning-star': 'Morning Star',
  'evening-star': 'Evening Star',
  'bullish-marubozu': 'Marubozu',
  'bearish-marubozu': 'Marubozu',
  doji: 'Doji',
  'spinning-top': 'Spinning Top',
};

export const PATTERN_COLOR: Partial<Record<CandlePattern, string>> = {
  hammer: '#22d3ee',
  'inverted-hammer': '#67e8f9',
  'shooting-star': '#f59e0b',
  'hanging-man': '#fbbf24',
  'bullish-engulfing': '#39ff14',
  'bearish-engulfing': '#ff3b5c',
  'morning-star': '#4ade80',
  'evening-star': '#fb7185',
  'bullish-marubozu': '#16a34a',
  'bearish-marubozu': '#dc2626',
  doji: '#e2e8f0',
  'spinning-top': '#94a3b8',
};

export type ReferenceStructureKind = 'internal' | 'swing';
export type ReferenceDirection = 'bullish' | 'bearish';
export type ReferenceVolatilityFilter = 'atr' | 'mean-range';
export type ReferenceMitigationSource = 'high-low' | 'close';
export type ReferenceColorStyle = 'colored' | 'monochrome';

export interface ReferenceOrderBlockSettings {
  internalLength: number;
  swingLength: number;
  maxOrderBlocks: number;
  volatilityFilter: ReferenceVolatilityFilter;
  mitigationSource: ReferenceMitigationSource;
  fillOpacityPercent: number;
  colorStyle: ReferenceColorStyle;
  lookbackDays: number;
  showInternal: boolean;
  showSwing: boolean;
}

/** Shared reference-style defaults used by the ICT-5 order-block layer. */
export const DEFAULT_REFERENCE_ORDER_BLOCK_SETTINGS: ReferenceOrderBlockSettings = {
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
};

export interface ReferenceOrderBlock {
  kind: ReferenceStructureKind;
  direction: ReferenceDirection;
  sourceIndex: number;
  pivotIndex: number;
  breakIndex: number;
  high: number;
  low: number;
}

interface Pivot {
  index: number;
  price: number;
  crossed: boolean;
}

interface StructureState {
  leg: ReferenceDirection;
  high?: Pivot;
  low?: Pivot;
}

interface ScopeState {
  kind: ReferenceStructureKind;
  length: number;
  structure: StructureState;
  blocks: ReferenceOrderBlock[];
}

const ATR_PERIOD = 200;
const HIGH_VOLATILITY_MULTIPLE = 2;
const MAX_STORED_BLOCKS_PER_SCOPE = 100;

function trueRange(candle: Candle, previousClose?: number): number {
  if (previousClose === undefined) return candle.high - candle.low;
  return Math.max(
    candle.high - candle.low,
    Math.abs(candle.high - previousClose),
    Math.abs(candle.low - previousClose),
  );
}

function parsedExtremes(
  bars: readonly Candle[],
  filter: ReferenceVolatilityFilter,
): { highs: number[]; lows: number[] } {
  const ranges = bars.map((bar, index) => trueRange(bar, index > 0 ? bars[index - 1]!.close : undefined));
  const prefix: number[] = [];
  let cumulative = 0;
  for (const range of ranges) {
    cumulative += range;
    prefix.push(cumulative);
  }

  const highs: number[] = [];
  const lows: number[] = [];
  let atr: number | undefined;
  for (let index = 0; index < bars.length; index += 1) {
    let volatility: number | undefined;
    if (filter === 'atr') {
      if (index === ATR_PERIOD - 1) {
        atr = ranges.slice(0, ATR_PERIOD).reduce((sum, value) => sum + value, 0) / ATR_PERIOD;
      } else if (index >= ATR_PERIOD && atr !== undefined) {
        atr += (ranges[index]! - atr) / ATR_PERIOD;
      }
      volatility = atr;
    } else if (index > 0) {
      volatility = prefix[index]! / index;
    }

    const candle = bars[index]!;
    const isHighVolatility = volatility !== undefined &&
      candle.high - candle.low >= HIGH_VOLATILITY_MULTIPLE * volatility;
    highs.push(isHighVolatility ? candle.low : candle.high);
    lows.push(isHighVolatility ? candle.high : candle.low);
  }
  return { highs, lows };
}

function updateStructure(state: StructureState, bars: readonly Candle[], index: number, length: number): void {
  const candidateIndex = index - length;
  if (candidateIndex < 0) return;

  const candidate = bars[candidateIndex]!;
  let highestFollowing = Number.NEGATIVE_INFINITY;
  let lowestFollowing = Number.POSITIVE_INFINITY;
  for (let following = candidateIndex + 1; following <= index; following += 1) {
    highestFollowing = Math.max(highestFollowing, bars[following]!.high);
    lowestFollowing = Math.min(lowestFollowing, bars[following]!.low);
  }

  const newLegHigh = candidate.high > highestFollowing;
  const newLegLow = candidate.low < lowestFollowing;
  if (newLegHigh) {
    if (state.leg !== 'bearish') {
      state.leg = 'bearish';
      state.high = { index: candidateIndex, price: candidate.high, crossed: false };
    }
  } else if (newLegLow && state.leg !== 'bullish') {
    state.leg = 'bullish';
    state.low = { index: candidateIndex, price: candidate.low, crossed: false };
  }
}

function selectOrderBlockSource(
  parsedHighs: readonly number[],
  parsedLows: readonly number[],
  pivotIndex: number,
  breakIndex: number,
  direction: ReferenceDirection,
): number | undefined {
  let selectedIndex: number | undefined;
  let selectedExtreme = direction === 'bullish'
    ? Number.POSITIVE_INFINITY
    : Number.NEGATIVE_INFINITY;

  for (let index = pivotIndex; index < breakIndex; index += 1) {
    const value = direction === 'bullish' ? parsedLows[index]! : parsedHighs[index]!;
    const isMoreExtreme = direction === 'bullish'
      ? value < selectedExtreme
      : value > selectedExtreme;
    if (isMoreExtreme) {
      selectedExtreme = value;
      selectedIndex = index;
    }
  }
  return selectedIndex;
}

function isMitigated(
  block: ReferenceOrderBlock,
  candle: Candle,
  source: ReferenceMitigationSource,
): boolean {
  if (block.direction === 'bearish') {
    return (source === 'close' ? candle.close : candle.high) > block.high;
  }
  return (source === 'close' ? candle.close : candle.low) < block.low;
}

function createScope(kind: ReferenceStructureKind, length: number): ScopeState {
  return {
    kind,
    length: Math.max(1, Math.floor(length)),
    structure: { leg: 'bearish' },
    blocks: [],
  };
}

/** Calculate independent reference-style order blocks; callers can limit visible results via maxOrderBlocks. */
export function analyzeReferenceOrderBlocks(
  bars: readonly Candle[],
  partialSettings: Partial<ReferenceOrderBlockSettings> = {},
): ReferenceOrderBlock[] {
  const settings = { ...DEFAULT_REFERENCE_ORDER_BLOCK_SETTINGS, ...partialSettings };
  const scopes: ScopeState[] = [];
  if (settings.showInternal) scopes.push(createScope('internal', settings.internalLength));
  if (settings.showSwing) scopes.push(createScope('swing', settings.swingLength));
  if (scopes.length === 0 || bars.length < 2) return [];

  const { highs: parsedHighs, lows: parsedLows } = parsedExtremes(bars, settings.volatilityFilter);
  for (let index = 0; index < bars.length; index += 1) {
    const candle = bars[index]!;
    const previousClose = index > 0 ? bars[index - 1]!.close : undefined;

    for (const scope of scopes) {
      scope.blocks = scope.blocks.filter((block) =>
        index <= block.breakIndex || !isMitigated(block, candle, settings.mitigationSource));
      const previousHighLevel = scope.structure.high?.price;
      const previousLowLevel = scope.structure.low?.price;
      updateStructure(scope.structure, bars, index, scope.length);

      const highPivot = scope.structure.high;
      if (highPivot && !highPivot.crossed && previousClose !== undefined &&
          previousHighLevel !== undefined && previousClose <= previousHighLevel &&
          candle.close > highPivot.price) {
        highPivot.crossed = true;
        const sourceIndex = selectOrderBlockSource(
          parsedHighs, parsedLows, highPivot.index, index, 'bullish',
        );
        if (sourceIndex !== undefined) {
          scope.blocks.push({
            kind: scope.kind,
            direction: 'bullish',
            sourceIndex,
            pivotIndex: highPivot.index,
            breakIndex: index,
            high: parsedHighs[sourceIndex]!,
            low: parsedLows[sourceIndex]!,
          });
        }
      }

      const lowPivot = scope.structure.low;
      if (lowPivot && !lowPivot.crossed && previousClose !== undefined &&
          previousLowLevel !== undefined && previousClose >= previousLowLevel &&
          candle.close < lowPivot.price) {
        lowPivot.crossed = true;
        const sourceIndex = selectOrderBlockSource(
          parsedHighs, parsedLows, lowPivot.index, index, 'bearish',
        );
        if (sourceIndex !== undefined) {
          scope.blocks.push({
            kind: scope.kind,
            direction: 'bearish',
            sourceIndex,
            pivotIndex: lowPivot.index,
            breakIndex: index,
            high: parsedHighs[sourceIndex]!,
            low: parsedLows[sourceIndex]!,
          });
        }
      }

      if (scope.blocks.length > MAX_STORED_BLOCKS_PER_SCOPE) scope.blocks.shift();
    }
  }

  const latestTime = bars[bars.length - 1]?.time ?? 0;
  const cutoff = latestTime - settings.lookbackDays * 24 * 60 * 60 * 1000;
  return scopes
    .flatMap((scope) => scope.blocks)
    .filter((block) => bars[block.sourceIndex]!.time >= cutoff && bars[block.breakIndex]!.time >= cutoff)
    .sort((left, right) => left.breakIndex - right.breakIndex || left.sourceIndex - right.sourceIndex);
}

export interface StructureBreakEvent {
  index: number;
  pivotIndex: number;
  price: number;
  direction: ReferenceDirection;
  label: 'BOS' | 'CHoCH';
  kind: 'internal' | 'swing';
}

export interface StructureLiquidityPoint {
  index: number;
  price: number;
  label: 'Weak High' | 'Strong High' | 'Weak Low' | 'Strong Low';
}

export interface EqualLiquidityLevel {
  fromIndex: number;
  toIndex: number;
  price: number;
  label: 'EQH' | 'EQL';
}

export interface StructureAnalysis {
  breaks: StructureBreakEvent[];
  liquidityPoints: StructureLiquidityPoint[];
  equalLevels: EqualLiquidityLevel[];
}

interface StructurePivot {
  index: number;
  price: number;
}

export const ICT5_STRUCTURE_STRENGTH = 5;
export const ICT5_SWING_STRUCTURE_STRENGTH = 50;
const ICT5_EQUAL_STRUCTURE_STRENGTH = 3;
const ICT5_EQUAL_THRESHOLD_ATR = 0.1;
const ICT5_ATR_PERIOD = 200;

interface StructureScopeAnalysis {
  breaks: StructureBreakEvent[];
  bias?: ReferenceDirection;
}

interface ConfirmedStructurePivot extends StructurePivot {
  kind: 'high' | 'low';
  confirmedIndex: number;
}

function analyzeStructureScope(
  candles: readonly Candle[],
  strength: number,
  kind: StructureBreakEvent['kind'],
): StructureScopeAnalysis {
  if (candles.length <= strength) return { breaks: [] };
  let leg: ReferenceDirection = 'bearish';
  let highPivot: StructurePivot | undefined;
  let lowPivot: StructurePivot | undefined;
  let bias: ReferenceDirection | undefined;
  let crossedHigh = -1;
  let crossedLow = -1;
  const breaks: StructureBreakEvent[] = [];

  for (let index = strength; index < candles.length; index += 1) {
    const pivotIndex = index - strength;
    const candidate = candles[pivotIndex]!;
    let highestFollowing = Number.NEGATIVE_INFINITY;
    let lowestFollowing = Number.POSITIVE_INFINITY;
    for (let following = pivotIndex + 1; following <= index; following += 1) {
      highestFollowing = Math.max(highestFollowing, candles[following]!.high);
      lowestFollowing = Math.min(lowestFollowing, candles[following]!.low);
    }
    const newHighLeg = candidate.high > highestFollowing;
    const newLowLeg = candidate.low < lowestFollowing;
    if (newHighLeg && leg !== 'bearish') {
      leg = 'bearish';
      highPivot = { index: pivotIndex, price: candidate.high };
    } else if (newLowLeg && leg !== 'bullish') {
      leg = 'bullish';
      lowPivot = { index: pivotIndex, price: candidate.low };
    }

    const previous = candles[index - 1]!;
    const current = candles[index]!;
    if (highPivot && highPivot.index !== crossedHigh && previous.close <= highPivot.price && current.close > highPivot.price) {
      breaks.push({
        index,
        pivotIndex: highPivot.index,
        price: highPivot.price,
        direction: 'bullish',
        label: bias === 'bearish' ? 'CHoCH' : 'BOS',
        kind,
      });
      bias = 'bullish';
      crossedHigh = highPivot.index;
    } else if (lowPivot && lowPivot.index !== crossedLow && previous.close >= lowPivot.price && current.close < lowPivot.price) {
      breaks.push({
        index,
        pivotIndex: lowPivot.index,
        price: lowPivot.price,
        direction: 'bearish',
        label: bias === 'bullish' ? 'CHoCH' : 'BOS',
        kind,
      });
      bias = 'bearish';
      crossedLow = lowPivot.index;
    }
  }
  return { breaks, ...(bias ? { bias } : {}) };
}

function confirmedLegPivots(candles: readonly Candle[], strength: number): ConfirmedStructurePivot[] {
  let leg: ReferenceDirection = 'bearish';
  const pivots: ConfirmedStructurePivot[] = [];
  for (let index = strength; index < candles.length; index += 1) {
    const pivotIndex = index - strength;
    const candidate = candles[pivotIndex]!;
    let highestFollowing = Number.NEGATIVE_INFINITY;
    let lowestFollowing = Number.POSITIVE_INFINITY;
    for (let following = pivotIndex + 1; following <= index; following += 1) {
      highestFollowing = Math.max(highestFollowing, candles[following]!.high);
      lowestFollowing = Math.min(lowestFollowing, candles[following]!.low);
    }
    if (candidate.high > highestFollowing && leg !== 'bearish') {
      leg = 'bearish';
      pivots.push({ index: pivotIndex, price: candidate.high, kind: 'high', confirmedIndex: index });
    } else if (candidate.low < lowestFollowing && leg !== 'bullish') {
      leg = 'bullish';
      pivots.push({ index: pivotIndex, price: candidate.low, kind: 'low', confirmedIndex: index });
    }
  }
  return pivots;
}

function atrSeries(candles: readonly Candle[]): number[] {
  const result = Array<number>(candles.length).fill(Number.NaN);
  let seed = 0;
  let atr: number | undefined;
  for (let index = 0; index < candles.length; index += 1) {
    const previousClose = index > 0 ? candles[index - 1]!.close : undefined;
    const range = trueRange(candles[index]!, previousClose);
    if (index < ICT5_ATR_PERIOD) {
      seed += range;
      if (index === ICT5_ATR_PERIOD - 1) {
        atr = seed / ICT5_ATR_PERIOD;
        result[index] = atr;
      }
    } else if (atr !== undefined) {
      atr += (range - atr) / ICT5_ATR_PERIOD;
      result[index] = atr;
    }
  }
  return result;
}

function findEqualLevels(candles: readonly Candle[]): EqualLiquidityLevel[] {
  const atr = atrSeries(candles);
  const previous: Partial<Record<ConfirmedStructurePivot['kind'], ConfirmedStructurePivot>> = {};
  const levels: Partial<Record<EqualLiquidityLevel['label'], EqualLiquidityLevel>> = {};
  for (const pivot of confirmedLegPivots(candles, ICT5_EQUAL_STRUCTURE_STRENGTH)) {
    const prior = previous[pivot.kind];
    const tolerance = atr[pivot.confirmedIndex]! * ICT5_EQUAL_THRESHOLD_ATR;
    if (prior && Number.isFinite(tolerance) && Math.abs(prior.price - pivot.price) < tolerance) {
      const label = pivot.kind === 'high' ? 'EQH' : 'EQL';
      levels[label] = {
        fromIndex: prior.index,
        toIndex: pivot.index,
        price: (prior.price + pivot.price) / 2,
        label,
      };
    }
    previous[pivot.kind] = pivot;
  }
  return [levels.EQH, levels.EQL].filter((level): level is EqualLiquidityLevel => level !== undefined);
}

/** Analyze internal/swing BOS and CHoCH plus the related liquidity references for ICT-5. */
export function analyzeStructure(candles: readonly Candle[]): StructureAnalysis {
  if (candles.length === 0) return { breaks: [], liquidityPoints: [], equalLevels: [] };
  const internal = analyzeStructureScope(candles, ICT5_STRUCTURE_STRENGTH, 'internal');
  const swing = analyzeStructureScope(candles, ICT5_SWING_STRUCTURE_STRENGTH, 'swing');
  const breaks = [...internal.breaks, ...swing.breaks]
    .sort((left, right) => left.index - right.index || (left.kind === 'swing' ? 1 : -1));

  let highIndex = 0;
  let lowIndex = 0;
  for (let index = 1; index < candles.length; index += 1) {
    if (candles[index]!.high > candles[highIndex]!.high) highIndex = index;
    if (candles[index]!.low < candles[lowIndex]!.low) lowIndex = index;
  }
  const liquidityPoints: StructureLiquidityPoint[] = [
    {
      index: highIndex,
      price: candles[highIndex]!.high,
      label: swing.bias === 'bearish' ? 'Strong High' : 'Weak High',
    },
    {
      index: lowIndex,
      price: candles[lowIndex]!.low,
      label: swing.bias === 'bullish' ? 'Strong Low' : 'Weak Low',
    },
  ];
  return { breaks, liquidityPoints, equalLevels: findEqualLevels(candles) };
}

/** Utility for tests and callers that need a single internal structure stream. */
export function detectStructureBreaks(
  candles: readonly Candle[],
  strength = ICT5_STRUCTURE_STRENGTH,
): StructureBreakEvent[] {
  return analyzeStructureScope(candles, strength, 'internal').breaks;
}
