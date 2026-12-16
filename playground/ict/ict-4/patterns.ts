export interface Ict4Bar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export type Ict4PatternName =
  | "Bullish Engulfing"
  | "Bearish Engulfing"
  | "Morning Star"
  | "Evening Star"
  | "Marubozu"
  | "Hammer"
  | "Hanging Man"
  | "Shooting Star"
  | "Doji"
  | "Spinning Top";

export type Ict4Direction = "bullish" | "bearish" | "neutral";

export interface Ict4Pattern {
  index: number;
  name: Ict4PatternName;
  direction: Ict4Direction;
  high: number;
  low: number;
}

export interface Ict4Settings {
  showLabels: boolean;
  highlightCandles: boolean;
  dojiBodyPercent: number;
  spinningTopBodyPercent: number;
  useTrendFilter: boolean;
}

export const DEFAULT_ICT4_SETTINGS: Ict4Settings = {
  showLabels: true,
  highlightCandles: false,
  dojiBodyPercent: 10,
  spinningTopBodyPercent: 35,
  useTrendFilter: false,
};

function body(bar: Ict4Bar): number {
  return Math.abs(bar.close - bar.open);
}

function range(bar: Ict4Bar): number {
  return Math.max(0, bar.high - bar.low);
}

function upperWick(bar: Ict4Bar): number {
  return Math.max(0, bar.high - Math.max(bar.open, bar.close));
}

function lowerWick(bar: Ict4Bar): number {
  return Math.max(0, Math.min(bar.open, bar.close) - bar.low);
}

function bullish(bar: Ict4Bar): boolean {
  return bar.close > bar.open;
}

function bearish(bar: Ict4Bar): boolean {
  return bar.close < bar.open;
}

function smallBody(bar: Ict4Bar, maxPercent: number): boolean {
  const r = range(bar);
  return r > 0 && body(bar) / r <= maxPercent / 100;
}

function risingBefore(bars: readonly Ict4Bar[], index: number): boolean {
  const a = bars[index - 3];
  const b = bars[index - 2];
  const c = bars[index - 1];
  return index >= 3 && a !== undefined && b !== undefined && c !== undefined && a.close < b.close && b.close < c.close;
}

function fallingBefore(bars: readonly Ict4Bar[], index: number): boolean {
  const a = bars[index - 3];
  const b = bars[index - 2];
  const c = bars[index - 1];
  return index >= 3 && a !== undefined && b !== undefined && c !== undefined && a.close > b.close && b.close > c.close;
}

function directionColor(name: Ict4PatternName): Ict4Direction {
  if (name === "Bullish Engulfing" || name === "Morning Star" || name === "Hammer") return "bullish";
  if (name === "Bearish Engulfing" || name === "Evening Star" || name === "Hanging Man" || name === "Shooting Star") return "bearish";
  return "neutral";
}

function addPattern(
  out: Ict4Pattern[],
  bars: readonly Ict4Bar[],
  index: number,
  name: Ict4PatternName,
): void {
  const bar = bars[index];
  if (!bar) return;
  out.push({ index, name, direction: directionColor(name), high: bar.high, low: bar.low });
}

export function settingsFromInputs(inputs: Record<string, boolean | number | string>): Ict4Settings {
  return {
    showLabels: typeof inputs.showLabels === "boolean" ? inputs.showLabels : DEFAULT_ICT4_SETTINGS.showLabels,
    highlightCandles: typeof inputs.highlightCandles === "boolean" ? inputs.highlightCandles : DEFAULT_ICT4_SETTINGS.highlightCandles,
    dojiBodyPercent: typeof inputs.dojiBodyPercent === "number" ? inputs.dojiBodyPercent : DEFAULT_ICT4_SETTINGS.dojiBodyPercent,
    spinningTopBodyPercent: typeof inputs.spinningTopBodyPercent === "number" ? inputs.spinningTopBodyPercent : DEFAULT_ICT4_SETTINGS.spinningTopBodyPercent,
    useTrendFilter: typeof inputs.useTrendFilter === "boolean" ? inputs.useTrendFilter : DEFAULT_ICT4_SETTINGS.useTrendFilter,
  };
}

export function detectIct4Patterns(
  bars: readonly Ict4Bar[],
  settings: Ict4Settings = DEFAULT_ICT4_SETTINGS,
): Ict4Pattern[] {
  const patterns: Ict4Pattern[] = [];
  for (let i = 0; i < bars.length; i += 1) {
    const current = bars[i];
    if (!current) continue;
    const r = range(current);
    const b = body(current);
    if (r <= 0) continue;

    if (i >= 1) {
      const previous = bars[i - 1];
      if (!previous) continue;
      if (bearish(previous) && bullish(current) && current.open <= previous.close && current.close >= previous.open) {
        addPattern(patterns, bars, i, "Bullish Engulfing");
      } else if (bullish(previous) && bearish(current) && current.open >= previous.close && current.close <= previous.open) {
        addPattern(patterns, bars, i, "Bearish Engulfing");
      }
    }

    if (i >= 2) {
      const first = bars[i - 2];
      const middle = bars[i - 1];
      if (!first || !middle) continue;
      const firstRange = range(first);
      const firstBody = body(first);
      const middleRange = range(middle);
      const outerLong = firstRange > 0 && firstBody / firstRange >= 0.5;
      const middleSmall = middleRange > 0 && body(middle) / middleRange <= 0.35;
      const firstMidpoint = (first.open + first.close) / 2;
      const morningContext = !settings.useTrendFilter || fallingBefore(bars, i);
      const eveningContext = !settings.useTrendFilter || risingBefore(bars, i);
      if (outerLong && middleSmall && bearish(first) && bullish(current) && current.close > firstMidpoint && morningContext) {
        addPattern(patterns, bars, i, "Morning Star");
      } else if (outerLong && middleSmall && bullish(first) && bearish(current) && current.close < firstMidpoint && eveningContext) {
        addPattern(patterns, bars, i, "Evening Star");
      }
    }

    const upper = upperWick(current);
    const lower = lowerWick(current);
    const wickTolerance = r * 0.08;
    if (b / r >= 0.88 && upper <= wickTolerance && lower <= wickTolerance) {
      addPattern(patterns, bars, i, "Marubozu");
    }

    const compact = b > 0 && b / r <= 0.35;
    const hammerShape = compact && lower >= b * 2 && upper <= r * 0.15;
    const shootingShape = compact && upper >= b * 2 && lower <= r * 0.15;
    const downContext = !settings.useTrendFilter || fallingBefore(bars, i);
    const upContext = !settings.useTrendFilter || risingBefore(bars, i);
    if (hammerShape && downContext) addPattern(patterns, bars, i, "Hammer");
    else if (shootingShape && upContext) addPattern(patterns, bars, i, "Shooting Star");
    else if (hammerShape && upContext) addPattern(patterns, bars, i, "Hanging Man");

    const bodyPercent = (b / r) * 100;
    if (bodyPercent <= settings.dojiBodyPercent) {
      addPattern(patterns, bars, i, "Doji");
    } else if (bodyPercent <= settings.spinningTopBodyPercent && upper >= b * 0.5 && lower >= b * 0.5) {
      addPattern(patterns, bars, i, "Spinning Top");
    }
  }
  return patterns;
}
