export interface FvgBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

export type FvgDirection = 'bullish' | 'bearish';

export interface FairValueGap {
  direction: FvgDirection;
  /** Lower edge of the gap. */
  low: number;
  /** Upper edge of the gap. */
  high: number;
  /** Index of the first candle in the three-candle pattern. */
  startIndex: number;
  /** Index of the third candle, when the gap is confirmed. */
  confirmedIndex: number;
  /** First later candle whose range touches the zone, if any. */
  retestIndex?: number;
  /** First candle after the retest that reaches the far edge and fills the zone. */
  completedIndex?: number;
  /** First candle after the retest that closes back out in the gap's direction. */
  reactionIndex?: number;
}

/**
 * Detect classic three-candle fair value gaps from closed OHLC bars.
 * A bullish gap exists when candle 3's low is above candle 1's high; a
 * bearish gap exists when candle 3's high is below candle 1's low. A later
 * overlap marks the retest; a subsequent close beyond the zone edge in the
 * gap's direction marks a reaction. Reaching the far edge completes the FVG.
 * These are chart annotations, not signals.
 * This identifies chart areas only; it does not create trade entries or bias.
 */
export function analyzeFairValueGaps(bars: readonly FvgBar[], maxZones = 60): FairValueGap[] {
  const zones: FairValueGap[] = [];
  for (let thirdIndex = 2; thirdIndex < bars.length; thirdIndex += 1) {
    const first = bars[thirdIndex - 2];
    const third = bars[thirdIndex];
    if (!first || !third || ![first.high, first.low, third.high, third.low].every(Number.isFinite)) continue;

    let candidate: FairValueGap | undefined;
    if (third.low > first.high) {
      candidate = {
        direction: 'bullish',
        low: first.high,
        high: third.low,
        startIndex: thirdIndex - 2,
        confirmedIndex: thirdIndex,
      };
    } else if (third.high < first.low) {
      candidate = {
        direction: 'bearish',
        low: third.high,
        high: first.low,
        startIndex: thirdIndex - 2,
        confirmedIndex: thirdIndex,
      };
    }
    if (!candidate) continue;

    zones.push(candidate);
  }

  const zoneLimit = Math.max(0, Math.floor(maxZones));
  const recentZones = zoneLimit === 0 ? [] : zones.slice(-zoneLimit);
  for (const candidate of recentZones) {
    for (let laterIndex = candidate.confirmedIndex + 1; laterIndex < bars.length; laterIndex += 1) {
      const later = bars[laterIndex];
      if (!later || !Number.isFinite(later.high) || !Number.isFinite(later.low)) continue;
      if (later.low <= candidate.high && later.high >= candidate.low) {
        candidate.retestIndex = laterIndex;
        break;
      }
    }
    if (candidate.retestIndex === undefined) continue;
    for (let laterIndex = candidate.retestIndex; laterIndex < bars.length; laterIndex += 1) {
      const later = bars[laterIndex];
      if (!later || !Number.isFinite(later.high) || !Number.isFinite(later.low)) continue;
      const filled = candidate.direction === 'bullish'
        ? later.low <= candidate.low
        : later.high >= candidate.high;
      if (filled) {
        candidate.completedIndex = laterIndex;
        break;
      }
    }
    for (let laterIndex = candidate.retestIndex + 1; laterIndex < bars.length; laterIndex += 1) {
      const later = bars[laterIndex];
      if (!later || !Number.isFinite(later.close)) continue;
      const reacted = candidate.direction === 'bullish'
        ? later.close > candidate.high
        : later.close < candidate.low;
      if (reacted) {
        candidate.reactionIndex = laterIndex;
        break;
      }
    }
  }
  return recentZones;
}
