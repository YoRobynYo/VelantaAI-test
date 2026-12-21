/*
 * ICT 5 is an independent TypeScript implementation of selected Smart Money Concepts
 * inspired by the LuxAlgo Smart Money Concepts indicator.
 *
 * Original work: © LuxAlgo
 * Original license: CC BY-NC-SA 4.0
 * https://creativecommons.org/licenses/by-nc-sa/4.0/
 *
 * This file does not copy the original Pine Script source. See ICT5-ATTRIBUTION.md.
 */

export type Ict5Timeframe = "5m" | "15m" | "30m" | "1h" | "2h" | "4h";
export type Ict5StructureKind = "BOS" | "CHoCH";
export type Ict5Direction = "bullish" | "bearish";

export interface Ict5Bar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface Ict5StructureEvent {
  index: number;
  sourceIndex: number;
  timeframe: Ict5Timeframe;
  kind: Ict5StructureKind;
  direction: Ict5Direction;
  level: number;
}

export interface Ict5Zone {
  startIndex: number;
  endIndex: number;
  timeframe: Ict5Timeframe;
  direction: Ict5Direction;
  high: number;
  low: number;
  createdBy: Ict5StructureKind;
}

export interface Ict5Settings {
  showBOS: boolean;
  showCHoCH: boolean;
  showSupply: boolean;
  showDemand: boolean;
  showZoneLabels: boolean;
  showHistory: boolean;
  pivotLength: number;
  maxZonesPerSide: number;
}

export const DEFAULT_ICT5_SETTINGS: Readonly<Ict5Settings> = {
  showBOS: false,
  showCHoCH: false,
  showSupply: true,
  showDemand: true,
  showZoneLabels: false,
  showHistory: true,
  pivotLength: 2,
  maxZonesPerSide: 1,
};

export interface Ict5Analysis {
  timeframe: Ict5Timeframe;
  sourceBarMs: number;
  events: Ict5StructureEvent[];
  zones: Ict5Zone[];
}

interface AggregatedBar extends Ict5Bar {
  sourceStartIndex: number;
  sourceEndIndex: number;
}

const TIMEFRAMES: readonly { name: Ict5Timeframe; ms: number }[] = [
  { name: "5m", ms: 5 * 60_000 },
  { name: "15m", ms: 15 * 60_000 },
  { name: "30m", ms: 30 * 60_000 },
  { name: "1h", ms: 60 * 60_000 },
  { name: "2h", ms: 2 * 60 * 60_000 },
  { name: "4h", ms: 4 * 60 * 60_000 },
];
const TIMEFRAME_PRIORITY: Record<Ict5Timeframe, number> = {
  "5m": 0,
  "15m": 1,
  "30m": 2,
  "1h": 3,
  "2h": 4,
  "4h": 5,
};
const SESSION_TIME_ZONE = "Europe/London";
const SESSION_START_MINUTE = 7 * 60;
const SESSION_END_MINUTE = 22 * 60;

function finite(value: number): boolean {
  return Number.isFinite(value);
}

function barMsOf(bars: readonly Ict5Bar[]): number {
  const differences: number[] = [];
  for (let index = 1; index < bars.length; index += 1) {
    const previous = bars[index - 1];
    const current = bars[index];
    if (!previous || !current) continue;
    const difference = current.time - previous.time;
    if (difference > 0 && difference < 24 * 60 * 60_000) differences.push(difference);
  }
  if (differences.length === 0) return 0;
  differences.sort((a, b) => a - b);
  return differences[Math.floor(differences.length / 2)] ?? 0;
}

function londonMinute(timestamp: number): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: SESSION_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(timestamp));
  const value = (type: Intl.DateTimeFormatPartTypes): number => Number(parts.find((part) => part.type === type)?.value ?? 0);
  return value("hour") * 60 + value("minute");
}

function inTradingWindow(timestamp: number): boolean {
  const minute = londonMinute(timestamp);
  return minute >= SESSION_START_MINUTE && minute < SESSION_END_MINUTE;
}

function validBar(bar: Ict5Bar | undefined): bar is Ict5Bar {
  return bar !== undefined && finite(bar.time) && finite(bar.open) && finite(bar.high) && finite(bar.low) && finite(bar.close);
}

function aggregateBars(bars: readonly Ict5Bar[], targetMs: number): AggregatedBar[] {
  const output: AggregatedBar[] = [];
  let current: AggregatedBar | undefined;
  let bucket = -1;
  for (let index = 0; index < bars.length; index += 1) {
    const bar = bars[index];
    if (!validBar(bar) || !inTradingWindow(bar.time)) continue;
    const nextBucket = Math.floor(bar.time / targetMs);
    if (current === undefined || nextBucket !== bucket) {
      current = {
        ...bar,
        sourceStartIndex: index,
        sourceEndIndex: index,
      };
      output.push(current);
      bucket = nextBucket;
      continue;
    }
    current.high = Math.max(current.high, bar.high);
    current.low = Math.min(current.low, bar.low);
    current.close = bar.close;
    current.volume = (current.volume ?? 0) + (bar.volume ?? 0);
    current.sourceEndIndex = index;
  }
  return output;
}

function isPivotHigh(bars: readonly AggregatedBar[], index: number, length: number): boolean {
  const candidate = bars[index];
  if (!candidate || index < length || index + length >= bars.length) return false;
  for (let offset = 1; offset <= length; offset += 1) {
    const left = bars[index - offset];
    const right = bars[index + offset];
    if (!left || !right || candidate.high <= left.high || candidate.high < right.high) return false;
  }
  return true;
}

function isPivotLow(bars: readonly AggregatedBar[], index: number, length: number): boolean {
  const candidate = bars[index];
  if (!candidate || index < length || index + length >= bars.length) return false;
  for (let offset = 1; offset <= length; offset += 1) {
    const left = bars[index - offset];
    const right = bars[index + offset];
    if (!left || !right || candidate.low >= left.low || candidate.low > right.low) return false;
  }
  return true;
}

function lastOpposingBar(bars: readonly AggregatedBar[], fromIndex: number, direction: Ict5Direction): AggregatedBar | undefined {
  for (let index = fromIndex; index >= Math.max(0, fromIndex - 12); index -= 1) {
    const bar = bars[index];
    if (!bar) continue;
    if (direction === "bullish" && bar.close < bar.open) return bar;
    if (direction === "bearish" && bar.close > bar.open) return bar;
  }
  return bars[fromIndex];
}

function addZone(zones: Ict5Zone[], zone: Ict5Zone, maxZones: number): void {
  zones.unshift(zone);
  const sameDirection = zones.filter((item) => item.direction === zone.direction);
  if (sameDirection.length <= maxZones) return;
  const remove = sameDirection[sameDirection.length - 1];
  if (remove) zones.splice(zones.indexOf(remove), 1);
}

function analyzeTimeframe(
  sourceBars: readonly Ict5Bar[],
  timeframe: { name: Ict5Timeframe; ms: number },
  settings: Ict5Settings,
  sourceMs: number,
): Ict5Analysis | undefined {
  if (sourceMs <= 0 || timeframe.ms < sourceMs || timeframe.ms % sourceMs !== 0) return undefined;
  const bars = aggregateBars(sourceBars, timeframe.ms);
  if (bars.length < settings.pivotLength * 2 + 3) return undefined;

  const events: Ict5StructureEvent[] = [];
  const zones: Ict5Zone[] = [];
  let highLevel: { value: number; index: number; crossed: boolean } | undefined;
  let lowLevel: { value: number; index: number; crossed: boolean } | undefined;
  let bias: Ict5Direction | undefined;

  for (let index = settings.pivotLength; index < bars.length; index += 1) {
    const bar = bars[index];
    if (!bar) continue;
    const pivotIndex = index - settings.pivotLength;
    if (isPivotHigh(bars, pivotIndex, settings.pivotLength)) {
      const pivot = bars[pivotIndex];
      if (pivot) highLevel = { value: pivot.high, index: pivotIndex, crossed: false };
    }
    if (isPivotLow(bars, pivotIndex, settings.pivotLength)) {
      const pivot = bars[pivotIndex];
      if (pivot) lowLevel = { value: pivot.low, index: pivotIndex, crossed: false };
    }

    if (highLevel && !highLevel.crossed && bar.close > highLevel.value) {
      const direction: Ict5Direction = "bullish";
      const kind: Ict5StructureKind = bias === "bearish" ? "CHoCH" : "BOS";
      const event: Ict5StructureEvent = {
        index: bar.sourceEndIndex,
        sourceIndex: highLevel.index,
        timeframe: timeframe.name,
        kind,
        direction,
        level: highLevel.value,
      };
      events.push(event);
      const opposing = lastOpposingBar(bars, index - 1, direction);
      if (opposing) {
        addZone(zones, {
          startIndex: opposing.sourceStartIndex,
          endIndex: sourceBars.length - 1,
          timeframe: timeframe.name,
          direction,
          high: opposing.high,
          low: opposing.low,
          createdBy: kind,
        }, settings.maxZonesPerSide);
      }
      highLevel.crossed = true;
      bias = direction;
    }
    if (lowLevel && !lowLevel.crossed && bar.close < lowLevel.value) {
      const direction: Ict5Direction = "bearish";
      const kind: Ict5StructureKind = bias === "bullish" ? "CHoCH" : "BOS";
      const event: Ict5StructureEvent = {
        index: bar.sourceEndIndex,
        sourceIndex: lowLevel.index,
        timeframe: timeframe.name,
        kind,
        direction,
        level: lowLevel.value,
      };
      events.push(event);
      const opposing = lastOpposingBar(bars, index - 1, direction);
      if (opposing) {
        addZone(zones, {
          startIndex: opposing.sourceStartIndex,
          endIndex: sourceBars.length - 1,
          timeframe: timeframe.name,
          direction,
          high: opposing.high,
          low: opposing.low,
          createdBy: kind,
        }, settings.maxZonesPerSide);
      }
      lowLevel.crossed = true;
      bias = direction;
    }
  }

  return { timeframe: timeframe.name, sourceBarMs: sourceMs, events, zones };
}

export function settingsFromInputs(inputs: Record<string, boolean | number | string>): Ict5Settings {
  const numberInput = (key: string, fallback: number): number => {
    const value = inputs[key];
    return typeof value === "number" && Number.isFinite(value) ? value : fallback;
  };
  return {
    showBOS: inputs.showBOS !== false,
    showCHoCH: inputs.showCHoCH !== false,
    showSupply: inputs.showSupply !== false,
    showDemand: inputs.showDemand !== false,
    showZoneLabels: inputs.showZoneLabels === true,
    showHistory: inputs.showHistory !== false,
    pivotLength: Math.max(1, Math.min(8, Math.floor(numberInput("pivotLength", DEFAULT_ICT5_SETTINGS.pivotLength)))),
    maxZonesPerSide: Math.max(1, Math.min(10, Math.floor(numberInput("maxZonesPerSide", DEFAULT_ICT5_SETTINGS.maxZonesPerSide)))),
  };
}

export function buildIct5Analyses(
  sourceBars: readonly Ict5Bar[],
  partialSettings: Partial<Ict5Settings> = {},
): Ict5Analysis[] {
  const settings = { ...DEFAULT_ICT5_SETTINGS, ...partialSettings };
  const sourceMs = barMsOf(sourceBars);
  if (sourceMs <= 0) return [];
  return TIMEFRAMES
    .map((timeframe) => analyzeTimeframe(sourceBars, timeframe, settings, sourceMs))
    .filter((analysis): analysis is Ict5Analysis => analysis !== undefined);
}

export function flattenIct5Events(analyses: readonly Ict5Analysis[]): Ict5StructureEvent[] {
  return analyses.flatMap((analysis) => analysis.events);
}

export function flattenIct5Zones(analyses: readonly Ict5Analysis[]): Ict5Zone[] {
  return analyses.flatMap((analysis) => analysis.zones);
}

export function filterOverlappingLowerTimeframeDemandZones(
  zones: readonly Ict5Zone[],
): Ict5Zone[] {
  const demandZones = zones
    .filter((zone) => zone.direction === "bullish")
    .slice()
    .sort((a, b) => TIMEFRAME_PRIORITY[b.timeframe] - TIMEFRAME_PRIORITY[a.timeframe]);
  const retainedDemand: Ict5Zone[] = [];

  for (const zone of demandZones) {
    const coveredByHigherTimeframe = retainedDemand.some((higher) =>
      TIMEFRAME_PRIORITY[higher.timeframe] > TIMEFRAME_PRIORITY[zone.timeframe] &&
      Math.max(zone.startIndex, higher.startIndex) <= Math.min(zone.endIndex, higher.endIndex) &&
      Math.min(zone.high, higher.high) > Math.max(zone.low, higher.low)
    );
    if (!coveredByHigherTimeframe) retainedDemand.push(zone);
  }

  const retainedSet = new Set(retainedDemand);
  return zones.filter((zone) => zone.direction !== "bullish" || retainedSet.has(zone));
}
