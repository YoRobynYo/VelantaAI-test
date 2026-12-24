const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_BAR_INTERVAL_MS = 60 * 60 * 1000;
const ICT2_SIGNAL_INTERVALS = new Set([15 * 60 * 1000, 30 * 60 * 1000]);
const LONDON_TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export interface Ict2Bar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export type Ict2LevelKind = 'PDH' | 'PDL';
export type Ict2Direction = 'bullish' | 'bearish';
export type Ict2EventKind = 'level-broken' | 'retest' | 'breakout' | 'failed';
export type Ict2SequencePhase = 'waiting-break' | 'waiting-retest' | 'waiting-breakout' | 'completed' | 'failed';

export interface Ict2LevelSegment {
  /** UTC date whose Previous Day High/Low is being used, YYYY-MM-DD. */
  activeDate: string;
  kind: Ict2LevelKind;
  phase: Ict2SequencePhase;
  price: number;
  startIndex: number;
  endIndex: number;
}

export interface Ict2Event {
  activeDate: string;
  kind: Ict2LevelKind;
  direction: Ict2Direction;
  event: Ict2EventKind;
  levelPrice: number;
  barIndex: number;
  barTime: number;
  /** The bar's close for break/failure, or its high/low for retest/breakout. */
  markerPrice: number;
}

export interface Ict2Analysis {
  levels: Ict2LevelSegment[];
  events: Ict2Event[];
}

export interface Ict2AnalysisOptions {
  /** Retest tolerance as a percentage of the level. Defaults to exact line contact. */
  retestTolerancePct?: number;
  /** Candle interval in milliseconds; used to check prior-day data coverage. */
  barIntervalMs?: number;
  /** Override the minimum number of bars required in a prior UTC day. */
  minimumPriorDayBars?: number;
}

interface IndexedBar {
  bar: Ict2Bar;
  index: number;
}

interface UtcDayGroup {
  startTime: number;
  date: string;
  bars: IndexedBar[];
}

interface TraceOptions {
  activeDate: string;
  kind: Ict2LevelKind;
  direction: Ict2Direction;
  levelPrice: number;
  previousClose: number;
  bars: IndexedBar[];
  tolerance: number;
}

interface TraceResult {
  events: Ict2Event[];
  phase: Ict2SequencePhase;
}

function utcDayStart(time: number): number {
  const date = new Date(time);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

function utcDateLabel(startTime: number): string {
  return new Date(startTime).toISOString().slice(0, 10);
}

function groupByUtcDay(bars: readonly Ict2Bar[]): UtcDayGroup[] {
  const groups = new Map<number, UtcDayGroup>();
  bars.forEach((bar, index) => {
    if (!Number.isFinite(bar.time) || !Number.isFinite(bar.high) || !Number.isFinite(bar.low)) return;
    const startTime = utcDayStart(bar.time);
    let group = groups.get(startTime);
    if (!group) {
      group = { startTime, date: utcDateLabel(startTime), bars: [] };
      groups.set(startTime, group);
    }
    group.bars.push({ bar, index });
  });

  return [...groups.values()]
    .map((group) => ({ ...group, bars: group.bars.sort((a, b) => a.bar.time - b.bar.time) }))
    .sort((a, b) => a.startTime - b.startTime);
}

function expectedBarsPerDay(intervalMs: number): number {
  return Math.max(1, Math.floor(DAY_MS / intervalMs));
}

function hasFullPriorUtcDay(group: UtcDayGroup, minimumBars: number, intervalMs: number): boolean {
  if (group.bars.length < minimumBars) return false;
  const firstTime = group.bars[0]?.bar.time;
  const lastTime = group.bars[group.bars.length - 1]?.bar.time;
  if (firstTime === undefined || lastTime === undefined) return false;

  // Coinbase crypto is 24/7. Check both day edges and most of the expected
  // bars, using the selected 1h, 30m, 15m, or 5m interval as the coverage standard.
  const edgeAllowance = Math.max(1, intervalMs);
  const beginsNearUtcOpen = firstTime <= group.startTime + edgeAllowance;
  const reachesNearUtcClose = lastTime >= group.startTime + DAY_MS - edgeAllowance;
  return beginsNearUtcOpen && reachesNearUtcClose;
}

function traceLevel(options: TraceOptions): TraceResult {
  const { activeDate, kind, direction, levelPrice, bars, tolerance } = options;
  const events: Ict2Event[] = [];
  let previousClose = options.previousClose;
  let phase: Ict2SequencePhase = 'waiting-break';
  let breakIndex = -1;
  let retestHigh = Number.NEGATIVE_INFINITY;
  let retestLow = Number.POSITIVE_INFINITY;
  let lastRetestIndex = -1;

  const isBullish = direction === 'bullish';
  const touchesLevel = (bar: Ict2Bar) => bar.low <= levelPrice + tolerance && bar.high >= levelPrice - tolerance;
  const isInvalidClose = (bar: Ict2Bar) => isBullish
    ? bar.close < levelPrice - tolerance
    : bar.close > levelPrice + tolerance;
  const isBreak = (bar: Ict2Bar) => isBullish
    ? previousClose <= levelPrice && bar.close > levelPrice
    : previousClose >= levelPrice && bar.close < levelPrice;
  const push = (item: IndexedBar, event: Ict2EventKind, markerPrice: number) => {
    events.push({
      activeDate,
      kind,
      direction,
      event,
      levelPrice,
      barIndex: item.index,
      barTime: item.bar.time,
      markerPrice,
    });
  };

  for (const item of bars) {
    const { bar } = item;

    if (phase === 'waiting-break') {
      if (isBreak(bar)) {
        phase = 'waiting-retest';
        breakIndex = item.index;
        push(item, 'level-broken', bar.close);
      }
    } else if (phase === 'waiting-retest' && item.index > breakIndex) {
      if (isInvalidClose(bar)) {
        push(item, 'failed', bar.close);
        // Start again: the next close beyond the line is a new break.
        phase = 'waiting-break';
      } else if (touchesLevel(bar)) {
        phase = 'waiting-breakout';
        retestHigh = bar.high;
        retestLow = bar.low;
        lastRetestIndex = item.index;
        push(item, 'retest', levelPrice);
      }
    } else if (phase === 'waiting-breakout' && item.index > lastRetestIndex) {
      if (isInvalidClose(bar)) {
        push(item, 'failed', bar.close);
        // Start again: the next close beyond the line is a new break.
        phase = 'waiting-break';
      } else if (touchesLevel(bar)) {
        // Repeated candles testing the same named line form one retest cluster.
        // Follow-through must close beyond that cluster's extreme.
        retestHigh = Math.max(retestHigh, bar.high);
        retestLow = Math.min(retestLow, bar.low);
        lastRetestIndex = item.index;
      } else if (isBullish ? bar.close > retestHigh : bar.close < retestLow) {
        phase = 'completed';
        push(item, 'breakout', isBullish ? bar.high : bar.low);
      }
    }

    previousClose = bar.close;
  }

  return { events, phase };
}

/**
 * Build the line-anchored sequence for 1h, 30m, 15m, or 5m crypto charts. Reference
 * levels come from the previous complete UTC day. Pass closed candles only and
 * supply the selected bar interval.
 */
export function analyzeIct2(
  bars: readonly Ict2Bar[],
  options: Ict2AnalysisOptions = {},
): Ict2Analysis {
  const barIntervalMs = Math.max(1, options.barIntervalMs ?? DEFAULT_BAR_INTERVAL_MS);
  const defaultMinimumBars = Math.ceil(expectedBarsPerDay(barIntervalMs) * 0.8);
  const minimumPriorDayBars = Math.max(2, options.minimumPriorDayBars ?? defaultMinimumBars);
  const tolerancePct = Math.max(0, options.retestTolerancePct ?? 0);
  const days = groupByUtcDay(bars);
  const byStart = new Map(days.map((day) => [day.startTime, day]));
  const levels: Ict2LevelSegment[] = [];
  const events: Ict2Event[] = [];

  for (const activeDay of days) {
    const priorDay = byStart.get(activeDay.startTime - DAY_MS);
    if (!priorDay || !hasFullPriorUtcDay(priorDay, minimumPriorDayBars, barIntervalMs) || activeDay.bars.length === 0) continue;

    const previousHigh = Math.max(...priorDay.bars.map(({ bar }) => bar.high));
    const previousLow = Math.min(...priorDay.bars.map(({ bar }) => bar.low));
    const first = activeDay.bars[0]!;
    const last = activeDay.bars[activeDay.bars.length - 1]!;
    const priorClose = priorDay.bars[priorDay.bars.length - 1]!.bar.close;

    const pdhTrace = traceLevel({
      activeDate: activeDay.date,
      kind: 'PDH',
      direction: 'bullish',
      levelPrice: previousHigh,
      previousClose: priorClose,
      bars: activeDay.bars,
      tolerance: previousHigh * tolerancePct / 100,
    });
    const pdlTrace = traceLevel({
      activeDate: activeDay.date,
      kind: 'PDL',
      direction: 'bearish',
      levelPrice: previousLow,
      previousClose: priorClose,
      bars: activeDay.bars,
      tolerance: previousLow * tolerancePct / 100,
    });

    levels.push(
      {
        activeDate: activeDay.date,
        kind: 'PDH',
        phase: pdhTrace.phase,
        price: previousHigh,
        startIndex: first.index,
        endIndex: last.index,
      },
      {
        activeDate: activeDay.date,
        kind: 'PDL',
        phase: pdlTrace.phase,
        price: previousLow,
        startIndex: first.index,
        endIndex: last.index,
      },
    );

    events.push(...pdhTrace.events, ...pdlTrace.events);
  }

  return { levels, events: events.sort((a, b) => a.barIndex - b.barIndex) };
}

/** Mark every 15m candle that starts at 13:30 Europe/London, regardless of weekday or breakout. */
export function ict2London1330MarkerIndices(
  bars: readonly Ict2Bar[],
  barIntervalMs: number,
): number[] {
  if (barIntervalMs !== 15 * 60 * 1000) return [];
  const indices: number[] = [];
  bars.forEach((bar, index) => {
    if (!Number.isFinite(bar.time)) return;
    const parts = Object.fromEntries(LONDON_TIME.formatToParts(bar.time).map(({ type, value }) => [type, value]));
    if (parts.hour === '13' && parts.minute === '30') indices.push(index);
  });
  return indices;
}

/** Closed breakout bars that begin at 13:30 London time on a weekday. This is a
 *  visual heads-up only, not a trade signal; 1h and 5m charts are deliberately excluded. */
export function ict2LondonOpenSignalIndices(
  bars: readonly Ict2Bar[],
  analysis: Ict2Analysis,
  barIntervalMs: number,
): number[] {
  if (!ICT2_SIGNAL_INTERVALS.has(barIntervalMs)) return [];
  const breakIndices = new Set(analysis.events
    .filter((event) => event.event === 'level-broken')
    .map((event) => event.barIndex));
  return [...breakIndices].filter((index) => {
    const bar = bars[index];
    if (!bar) return false;
    const parts = Object.fromEntries(LONDON_TIME.formatToParts(bar.time).map(({ type, value }) => [type, value]));
    return parts.weekday !== 'Sat' && parts.weekday !== 'Sun' && parts.hour === '13' && parts.minute === '30';
  }).sort((a, b) => a - b);
}
