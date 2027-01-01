export interface Ict1Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export type SwingKind = 'high' | 'low';
export type SwingLabel = 'SH' | 'SL' | 'HH' | 'LH' | 'HL' | 'LL';

export interface SwingPoint {
  /** Index in the candle array. */
  index: number;
  time: number;
  price: number;
  kind: SwingKind;
  /** The first pivot of each kind is SH or SL; later pivots are classified by comparison. */
  label: SwingLabel;
}

export interface SwingSettings {
  /** Bars required on each side of a pivot. Right-side bars confirm it. */
  leftBars: number;
  rightBars: number;
}

export const DEFAULT_SWING_SETTINGS: Readonly<SwingSettings> = {
  leftBars: 2,
  rightBars: 2,
};

/**
 * Finds confirmed local swing highs and lows. A pivot is emitted only after
 * `rightBars` later candles exist, so the still-forming tail cannot be used to
 * claim a confirmed swing. Consecutive pivots of the same type are reduced to
 * the more extreme one, yielding an alternating zigzag.
 */
export function findConfirmedSwings(
  candles: readonly Ict1Candle[],
  partialSettings: Partial<SwingSettings> = {},
): SwingPoint[] {
  const settings = {
    leftBars: Math.max(1, Math.floor(partialSettings.leftBars ?? DEFAULT_SWING_SETTINGS.leftBars)),
    rightBars: Math.max(1, Math.floor(partialSettings.rightBars ?? DEFAULT_SWING_SETTINGS.rightBars)),
  };
  if (candles.length < settings.leftBars + settings.rightBars + 1) return [];

  const candidates: Array<Omit<SwingPoint, 'label'>> = [];
  const lastConfirmableIndex = candles.length - settings.rightBars - 1;
  for (let index = settings.leftBars; index <= lastConfirmableIndex; index += 1) {
    const candle = candles[index]!;
    let isHigh = true;
    let isLow = true;

    for (let offset = 1; offset <= settings.leftBars; offset += 1) {
      if (candle.high <= candles[index - offset]!.high) isHigh = false;
      if (candle.low >= candles[index - offset]!.low) isLow = false;
    }
    for (let offset = 1; offset <= settings.rightBars; offset += 1) {
      // Non-strict comparison on the right gives equal-price plateaus one
      // deterministic pivot at their first bar rather than duplicate labels.
      if (candle.high < candles[index + offset]!.high) isHigh = false;
      if (candle.low > candles[index + offset]!.low) isLow = false;
    }

    if (isHigh) candidates.push({ index, time: candle.time, price: candle.high, kind: 'high' });
    if (isLow) candidates.push({ index, time: candle.time, price: candle.low, kind: 'low' });
  }

  const alternating: Array<Omit<SwingPoint, 'label'>> = [];
  for (const point of candidates) {
    const previous = alternating[alternating.length - 1];
    if (!previous || previous.kind !== point.kind) {
      alternating.push(point);
      continue;
    }
    const isMoreExtreme = point.kind === 'high'
      ? point.price > previous.price
      : point.price < previous.price;
    if (isMoreExtreme) alternating[alternating.length - 1] = point;
  }

  let previousHigh: number | undefined;
  let previousLow: number | undefined;
  return alternating.map((point) => {
    if (point.kind === 'high') {
      const label: SwingLabel = previousHigh === undefined
        ? 'SH'
        : point.price > previousHigh ? 'HH' : 'LH';
      previousHigh = point.price;
      return { ...point, label };
    }
    const label: SwingLabel = previousLow === undefined
      ? 'SL'
      : point.price > previousLow ? 'HL' : 'LL';
    previousLow = point.price;
    return { ...point, label };
  });
}
