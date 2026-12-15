export interface OrbCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export type OrbTargetSource = "close" | "highLow";

export interface OrbSettings {
  showHistory: boolean;
  rangeMinutes: number;
  sessionStartHour: number;
  sessionStartMinute: number;
  timezoneOffsetMinutes: number;
  targetPercent: number;
  maxTargets: number;
  targetSource: OrbTargetSource;
}

export const DEFAULT_ORB_SETTINGS: Readonly<OrbSettings> = {
  showHistory: true,
  rangeMinutes: 30,
  sessionStartHour: 9,
  sessionStartMinute: 30,
  timezoneOffsetMinutes: -5 * 60,
  targetPercent: 50,
  maxTargets: 4,
  targetSource: "close",
};

export interface OrbSession {
  key: string;
  startTime: number;
  rangeEndTime: number;
  startIndex: number;
  endIndex: number;
  high: number;
  low: number;
  midpoint: number;
  width: number;
  bullishBreakIndex?: number;
  bearishBreakIndex?: number;
  bullishTargets: number[];
  bearishTargets: number[];
}

function localDateKey(timestamp: number, offsetMinutes: number): string {
  return new Date(timestamp + offsetMinutes * 60_000).toISOString().slice(0, 10);
}

function sessionStart(timestamp: number, settings: OrbSettings): number {
  const date = localDateKey(timestamp, settings.timezoneOffsetMinutes);
  const utcMidnight = Date.parse(`${date}T00:00:00.000Z`);
  return utcMidnight - settings.timezoneOffsetMinutes * 60_000 +
    (settings.sessionStartHour * 60 + settings.sessionStartMinute) * 60_000;
}

function finite(value: number): boolean {
  return Number.isFinite(value);
}

function addTargets(session: OrbSession, settings: OrbSettings): void {
  session.midpoint = (session.high + session.low) / 2;
  session.width = Math.max(0, session.high - session.low);
  if (session.width === 0) return;
  const spacing = session.width * Math.max(0, settings.targetPercent) / 100;
  const count = Math.max(0, Math.floor(settings.maxTargets));
  session.bullishTargets = Array.from({ length: count }, (_, index) =>
    session.high + spacing * (index + 1));
  session.bearishTargets = Array.from({ length: count }, (_, index) =>
    session.low - spacing * (index + 1));
}

/**
 * Build one frozen opening range per local session. A close must cross the
 * frozen ORH/ORL; a wick alone never creates a breakout signal.
 */
export function buildOrbSessions(
  candles: readonly OrbCandle[],
  partialSettings: Partial<OrbSettings> = {},
): OrbSession[] {
  const settings = { ...DEFAULT_ORB_SETTINGS, ...partialSettings };
  const rangeMs = Math.max(1, settings.rangeMinutes) * 60_000;
  const byKey = new Map<string, OrbSession>();

  for (let index = 0; index < candles.length; index += 1) {
    const candle = candles[index];
    if (!candle || !finite(candle.time) || !finite(candle.high) || !finite(candle.low)) continue;
    const startTime = sessionStart(candle.time, settings);
    const key = localDateKey(startTime, settings.timezoneOffsetMinutes);
    let current = byKey.get(key);
    if (!current) {
      current = {
        key,
        startTime,
        rangeEndTime: startTime + rangeMs,
        startIndex: index,
        endIndex: index,
        high: -Infinity,
        low: Infinity,
        midpoint: 0,
        width: 0,
        bullishTargets: [],
        bearishTargets: [],
      };
      byKey.set(key, current);
    }
    if (candle.time < startTime) continue;
    current.endIndex = index;

    if (candle.time < current.rangeEndTime) {
      current.high = Math.max(current.high, candle.high);
      current.low = Math.min(current.low, candle.low);
      continue;
    }
    if (!finite(current.high) || !finite(current.low)) continue;
    addTargets(current, settings);
    if (current.width === 0) continue;

    const previous = candles[index - 1];
    if (current.bullishBreakIndex === undefined && candle.close > current.high &&
        (!previous || previous.close <= current.high)) {
      current.bullishBreakIndex = index;
    }
    if (current.bearishBreakIndex === undefined && candle.close < current.low &&
        (!previous || previous.close >= current.low)) {
      current.bearishBreakIndex = index;
    }
  }

  return [...byKey.values()].filter((session) => session.width > 0);
}

export function targetWasReached(
  candle: OrbCandle,
  level: number,
  bullish: boolean,
  source: OrbTargetSource,
): boolean {
  const value = source === "close" ? candle.close : bullish ? candle.high : candle.low;
  return bullish ? value >= level : value <= level;
}

export function reachedTargetCount(
  candles: readonly OrbCandle[],
  session: OrbSession,
  bullish: boolean,
  source: OrbTargetSource,
  throughIndex = candles.length - 1,
): number {
  const breakIndex = bullish ? session.bullishBreakIndex : session.bearishBreakIndex;
  const targets = bullish ? session.bullishTargets : session.bearishTargets;
  if (breakIndex === undefined) return 0;
  let reached = 0;
  for (let index = breakIndex; index <= throughIndex; index += 1) {
    const candle = candles[index];
    if (!candle) continue;
    while (reached < targets.length) {
      const target = targets[reached];
      if (target === undefined || !targetWasReached(candle, target, bullish, source)) break;
      reached += 1;
    }
    if (reached === targets.length) break;
  }
  return reached;
}
