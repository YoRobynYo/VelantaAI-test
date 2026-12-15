export type OrbSignalBias = "No Bias" | "Daily Bias";
export type OrbTargetSource = "Close" | "Highs/Lows";
export type OrbTargetDisplay = "Adaptive" | "Extended";
export type OrbMovingAverageType = "SMA" | "EMA" | "RMA" | "WMA" | "VWMA";

export interface OrbCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface OrbSettings {
  showHistory: boolean;
  showSignals: boolean;
  showTargets: boolean;
  signalBias: OrbSignalBias;
  rangeMinutes: number;
  targetPercent: number;
  targetSource: OrbTargetSource;
  targetDisplay: OrbTargetDisplay;
  showMovingAverage: boolean;
  movingAverageLength: number;
  movingAverageType: OrbMovingAverageType;
  movingAverageColor: string;
}

export const DEFAULT_ORB_SETTINGS: Readonly<OrbSettings> = {
  showHistory: true,
  showSignals: true,
  showTargets: true,
  signalBias: "No Bias",
  rangeMinutes: 30,
  targetPercent: 50,
  targetSource: "Close",
  targetDisplay: "Adaptive",
  showMovingAverage: false,
  movingAverageLength: 20,
  movingAverageType: "EMA",
  movingAverageColor: "#f59e0b",
};

export interface OrbTarget {
  level: number;
  generatedIndex: number;
  lastAdaptiveIndex: number;
}

export interface OrbMovingAverageValue {
  index: number;
  value: number;
}

export interface OrbSession {
  key: string;
  startTime: number;
  rangeEndTime: number;
  sessionEndTime: number;
  startIndex: number;
  rangeEndIndex: number;
  endIndex: number;
  high: number;
  low: number;
  midpoint: number;
  width: number;
  previousMidpoint?: number;
  dailyBias: -1 | 0 | 1;
  bullishThreshold: number;
  bearishThreshold: number;
  bullishSignalIndices: number[];
  bearishSignalIndices: number[];
  bullishTargets: OrbTarget[];
  bearishTargets: OrbTarget[];
  movingAverage: OrbMovingAverageValue[];
}

interface LondonParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

interface SessionBounds {
  key: string;
  startTime: number;
  rangeEndTime: number;
  endTime: number;
}

const SESSION_TIME_ZONE = "Europe/London";
const SESSION_START_HOUR = 7;
const SESSION_START_MINUTE = 0;
const SESSION_END_HOUR = 22;
const SESSION_END_MINUTE = 0;
const MAX_TARGETS_PER_SIDE = 100;

function makeLondonFormatter(): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: SESSION_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
}

function londonParts(timestamp: number, formatter: Intl.DateTimeFormat): LondonParts {
  const parts = formatter.formatToParts(new Date(timestamp));
  const value = (type: Intl.DateTimeFormatPartTypes): number => {
    const part = parts.find((item) => item.type === type)?.value;
    return part === undefined ? 0 : Number(part);
  };
  return {
    year: value("year"),
    month: value("month"),
    day: value("day"),
    hour: value("hour"),
    minute: value("minute"),
  };
}

/** Convert a London wall-clock time to UTC without assuming a fixed offset. */
function londonWallTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  formatter: Intl.DateTimeFormat,
): number {
  const wanted = Date.UTC(year, month - 1, day, hour, minute);
  let guess = wanted;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const actual = londonParts(guess, formatter);
    const actualAsUtc = Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute);
    const correction = wanted - actualAsUtc;
    if (correction === 0) break;
    guess += correction;
  }
  return guess;
}

function sessionBounds(
  timestamp: number,
  rangeMinutes: number,
  formatter: Intl.DateTimeFormat,
  cache: Map<string, SessionBounds>,
): SessionBounds {
  const local = londonParts(timestamp, formatter);
  const key = `${local.year}-${String(local.month).padStart(2, "0")}-${String(local.day).padStart(2, "0")}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const startTime = londonWallTimeToUtc(
    local.year,
    local.month,
    local.day,
    SESSION_START_HOUR,
    SESSION_START_MINUTE,
    formatter,
  );
  const endTime = londonWallTimeToUtc(
    local.year,
    local.month,
    local.day,
    SESSION_END_HOUR,
    SESSION_END_MINUTE,
    formatter,
  );
  const bounds = { key, startTime, rangeEndTime: startTime + rangeMinutes * 60_000, endTime };
  cache.set(key, bounds);
  return bounds;
}

function finite(value: number): boolean {
  return Number.isFinite(value);
}

function clampTargetPercent(value: number): number {
  return Math.max(1, Number.isFinite(value) ? value : DEFAULT_ORB_SETTINGS.targetPercent);
}

function targetSourceValues(candle: OrbCandle, source: OrbTargetSource): { up: number; down: number } {
  return source === "Close"
    ? { up: candle.close, down: candle.close }
    : { up: candle.high, down: candle.low };
}

function addTargets(targets: OrbTarget[], count: number, generationIndex: number, reference: number, spacing: number, direction: 1 | -1): void {
  while (targets.length < count && targets.length < MAX_TARGETS_PER_SIDE) {
    const targetIndex = targets.length + 1;
    targets.push({
      level: reference + direction * spacing * targetIndex,
      generatedIndex: generationIndex,
      lastAdaptiveIndex: generationIndex,
    });
  }
}

function updateTargetProgress(
  candles: readonly OrbCandle[],
  session: OrbSession,
  settings: OrbSettings,
): void {
  if (session.width <= 0) return;
  const spacing = session.width * clampTargetPercent(settings.targetPercent) / 100;
  if (spacing <= 0 || !finite(spacing)) return;

  let highestSource = session.high + spacing;
  let lowestSource = session.low - spacing;
  const targetStart = session.rangeEndIndex + 1;
  for (let index = targetStart; index <= session.endIndex; index += 1) {
    const candle = candles[index];
    if (!candle || candle.time < session.rangeEndTime || candle.time >= session.sessionEndTime) continue;
    const source = targetSourceValues(candle, settings.targetSource);
    highestSource = Math.max(highestSource, source.up);
    lowestSource = Math.min(lowestSource, source.down);

    const upCount = Math.min(MAX_TARGETS_PER_SIDE, Math.max(1, Math.ceil((highestSource - session.high) / spacing)));
    const downCount = Math.min(MAX_TARGETS_PER_SIDE, Math.max(1, Math.ceil((session.low - lowestSource) / spacing)));
    addTargets(session.bullishTargets, upCount, index, session.high, spacing, 1);
    addTargets(session.bearishTargets, downCount, index, session.low, spacing, -1);

    const upCurrent = Math.max(0, Math.ceil((source.up - session.high) / spacing));
    const downCurrent = Math.max(0, Math.ceil((session.low - source.down) / spacing));
    for (let targetIndex = 0; targetIndex < session.bullishTargets.length; targetIndex += 1) {
      const target = session.bullishTargets[targetIndex];
      const oneBased = targetIndex + 1;
      if (target && oneBased <= upCurrent && oneBased >= upCurrent - 2) target.lastAdaptiveIndex = index;
    }
    for (let targetIndex = 0; targetIndex < session.bearishTargets.length; targetIndex += 1) {
      const target = session.bearishTargets[targetIndex];
      const oneBased = targetIndex + 1;
      if (target && oneBased <= downCurrent && oneBased >= downCurrent - 2) target.lastAdaptiveIndex = index;
    }
  }
}

function movingAverageValues(
  candles: readonly OrbCandle[],
  session: OrbSession,
  settings: OrbSettings,
): OrbMovingAverageValue[] {
  if (!settings.showMovingAverage) return [];
  const length = Math.max(1, Math.floor(settings.movingAverageLength));
  const values: OrbMovingAverageValue[] = [];
  let previous = 0;
  for (let index = session.startIndex; index <= session.endIndex; index += 1) {
    const candle = candles[index];
    if (!candle || candle.time < session.startTime || candle.time >= session.sessionEndTime) continue;
    const sampleCount = Math.min(length, values.length + 1);
    let value = candle.close;
    if (settings.movingAverageType === "EMA") {
      const alpha = 2 / (sampleCount + 1);
      value = candle.close * alpha + previous * (1 - alpha);
    } else if (settings.movingAverageType === "RMA") {
      const alpha = 1 / sampleCount;
      value = candle.close * alpha + previous * (1 - alpha);
    } else {
      const samples = candles.slice(Math.max(session.startIndex, index - length + 1), index + 1)
        .filter((item) => item && item.time >= session.startTime && item.time < session.sessionEndTime);
      if (settings.movingAverageType === "SMA") {
        value = samples.reduce((sum, item) => sum + item.close, 0) / Math.max(1, samples.length);
      } else if (settings.movingAverageType === "WMA") {
        const weightSum = samples.length * (samples.length + 1) / 2;
        value = samples.reduce((sum, item, sampleIndex) => sum + item.close * (sampleIndex + 1), 0) / Math.max(1, weightSum);
      } else {
        const volumeSum = samples.reduce((sum, item) => sum + (item.volume ?? 0), 0);
        value = volumeSum > 0
          ? samples.reduce((sum, item) => sum + item.close * (item.volume ?? 0), 0) / volumeSum
          : samples.reduce((sum, item) => sum + item.close, 0) / Math.max(1, samples.length);
      }
    }
    previous = value;
    values.push({ index, value });
  }
  return values;
}

function buildSignals(candles: readonly OrbCandle[], session: OrbSession): void {
  if (session.width <= 0) return;
  let bullishReady = true;
  let bearishReady = true;
  for (let index = session.rangeEndIndex + 1; index <= session.endIndex; index += 1) {
    const candle = candles[index];
    if (!candle || candle.time < session.rangeEndTime || candle.time >= session.sessionEndTime) continue;
    if (!bullishReady && candle.close < session.midpoint) bullishReady = true;
    if (!bearishReady && candle.close > session.midpoint) bearishReady = true;
    const previousClose = candles[index - 1]?.close;
    if (bullishReady && candle.close > session.bullishThreshold &&
        (previousClose === undefined || previousClose <= session.bullishThreshold)) {
      session.bullishSignalIndices.push(index);
      bullishReady = false;
    }
    if (bearishReady && candle.close < session.bearishThreshold &&
        (previousClose === undefined || previousClose >= session.bearishThreshold)) {
      session.bearishSignalIndices.push(index);
      bearishReady = false;
    }
  }
}

/** Build London-local ORB sessions and ignore bars outside the 07:00–22:00 window. */
export function buildOrbSessions(
  candles: readonly OrbCandle[],
  partialSettings: Partial<OrbSettings> = {},
): OrbSession[] {
  const settings = { ...DEFAULT_ORB_SETTINGS, ...partialSettings };
  const rangeMs = Math.max(1, settings.rangeMinutes) * 60_000;
  const formatter = makeLondonFormatter();
  const byKey = new Map<string, OrbSession>();
  const boundsByDate = new Map<string, SessionBounds>();

  for (let index = 0; index < candles.length; index += 1) {
    const candle = candles[index];
    if (!candle || !finite(candle.time) || !finite(candle.high) || !finite(candle.low) || !finite(candle.close)) continue;
    const bounds = sessionBounds(candle.time, settings.rangeMinutes, formatter, boundsByDate);
    if (candle.time < bounds.startTime || candle.time >= bounds.endTime) continue;

    let session = byKey.get(bounds.key);
    if (!session) {
      session = {
        key: bounds.key,
        startTime: bounds.startTime,
        rangeEndTime: bounds.startTime + rangeMs,
        sessionEndTime: bounds.endTime,
        startIndex: index,
        rangeEndIndex: index - 1,
        endIndex: index,
        high: -Infinity,
        low: Infinity,
        midpoint: 0,
        width: 0,
        dailyBias: 0,
        bullishThreshold: 0,
        bearishThreshold: 0,
        bullishSignalIndices: [],
        bearishSignalIndices: [],
        bullishTargets: [],
        bearishTargets: [],
        movingAverage: [],
      };
      byKey.set(bounds.key, session);
    }

    session.endIndex = index;
    if (candle.time < session.rangeEndTime) {
      session.rangeEndIndex = index;
      session.high = Math.max(session.high, candle.high);
      session.low = Math.min(session.low, candle.low);
    }
  }

  const sessions: OrbSession[] = [];
  let previousMidpoint: number | undefined;
  for (const session of byKey.values()) {
    if (!finite(session.high) || !finite(session.low) || session.rangeEndIndex < session.startIndex) continue;
    session.midpoint = (session.high + session.low) / 2;
    session.width = Math.max(0, session.high - session.low);
    if (session.width <= 0) continue;

    if (previousMidpoint !== undefined) {
      session.previousMidpoint = previousMidpoint;
      session.dailyBias = session.midpoint > previousMidpoint ? 1 : session.midpoint < previousMidpoint ? -1 : 0;
    }
    const againstBiasDistance = session.width * clampTargetPercent(settings.targetPercent) / 100;
    session.bullishThreshold = session.high + (
      settings.signalBias === "Daily Bias" && session.dailyBias === -1 ? againstBiasDistance : 0
    );
    session.bearishThreshold = session.low - (
      settings.signalBias === "Daily Bias" && session.dailyBias === 1 ? againstBiasDistance : 0
    );

    buildSignals(candles, session);
    updateTargetProgress(candles, session, settings);
    session.movingAverage = movingAverageValues(candles, session, settings);
    sessions.push(session);
    previousMidpoint = session.midpoint;
  }
  return sessions;
}

export function targetWasReached(
  candle: OrbCandle,
  level: number,
  bullish: boolean,
  source: OrbTargetSource,
): boolean {
  const value = source === "Close" ? candle.close : bullish ? candle.high : candle.low;
  return bullish ? value >= level : value <= level;
}

export function settingsFromInputs(inputs: Record<string, boolean | number | string>): OrbSettings {
  const get = (key: string, fallback: boolean | number | string): boolean | number | string => inputs[key] ?? fallback;
  const bias = get("signalBias", DEFAULT_ORB_SETTINGS.signalBias);
  const source = get("targetSource", DEFAULT_ORB_SETTINGS.targetSource);
  const display = get("targetDisplay", DEFAULT_ORB_SETTINGS.targetDisplay);
  const maType = get("movingAverageType", DEFAULT_ORB_SETTINGS.movingAverageType);
  const targetPercent = get("targetPercent", DEFAULT_ORB_SETTINGS.targetPercent);
  const rangeMinutes = get("rangeMinutes", DEFAULT_ORB_SETTINGS.rangeMinutes);
  const maLength = get("movingAverageLength", DEFAULT_ORB_SETTINGS.movingAverageLength);
  const maColor = get("movingAverageColor", DEFAULT_ORB_SETTINGS.movingAverageColor);
  return {
    ...DEFAULT_ORB_SETTINGS,
    showHistory: get("showHistory", DEFAULT_ORB_SETTINGS.showHistory) === true,
    showSignals: get("showSignals", DEFAULT_ORB_SETTINGS.showSignals) === true,
    showTargets: get("showTargets", DEFAULT_ORB_SETTINGS.showTargets) === true,
    signalBias: bias === "Daily Bias" ? "Daily Bias" : "No Bias",
    rangeMinutes: typeof rangeMinutes === "number" ? Math.max(1, Math.floor(rangeMinutes)) : DEFAULT_ORB_SETTINGS.rangeMinutes,
    targetPercent: typeof targetPercent === "number" ? clampTargetPercent(targetPercent) : DEFAULT_ORB_SETTINGS.targetPercent,
    targetSource: source === "Highs/Lows" ? "Highs/Lows" : "Close",
    targetDisplay: display === "Extended" ? "Extended" : "Adaptive",
    showMovingAverage: get("showMovingAverage", DEFAULT_ORB_SETTINGS.showMovingAverage) === true,
    movingAverageLength: typeof maLength === "number" ? Math.max(1, Math.floor(maLength)) : DEFAULT_ORB_SETTINGS.movingAverageLength,
    movingAverageType: maType === "SMA" || maType === "RMA" || maType === "WMA" || maType === "VWMA" ? maType : "EMA",
    movingAverageColor: typeof maColor === "string" ? maColor : DEFAULT_ORB_SETTINGS.movingAverageColor,
  };
}
