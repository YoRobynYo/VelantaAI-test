export interface Ict2Bar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export type Ict2EventKind = "B" | "R" | "C" | "F";
export type Ict2Side = "bullish" | "bearish";

export interface Ict2Event {
  index: number;
  kind: Ict2EventKind;
  side: Ict2Side;
  price: number;
}

export interface Ict2Settings {
  showHistory: boolean;
  showSignals: boolean;
  showPreviousDayLevels: boolean;
  rangeMinutes: number;
}

export const DEFAULT_ICT2_SETTINGS: Readonly<Ict2Settings> = {
  showHistory: true,
  showSignals: true,
  showPreviousDayLevels: true,
  rangeMinutes: 15,
};

export interface Ict2Range {
  date: string;
  startTime: number;
  rangeEndTime: number;
  startIndex: number;
  rangeEndIndex: number;
  endIndex: number;
  high: number;
  low: number;
  previousDayHigh?: number;
  previousDayLow?: number;
  events: Ict2Event[];
}

interface LondonParts {
  date: string;
  minute: number;
  weekday: number;
}

interface SessionAccumulator {
  date: string;
  startTime: number;
  rangeEndTime: number;
  startIndex: number;
  rangeEndIndex: number;
  endIndex: number;
  high: number;
  low: number;
  dayHigh: number;
  dayLow: number;
  indexes: number[];
}

const LONDON_TIME_ZONE = "Europe/London";
const SESSION_START_MINUTE = 7 * 60;
const SESSION_END_MINUTE = 22 * 60;
const SIGNAL_START_MINUTE = 13 * 60 + 20;
const SIGNAL_END_MINUTE = 13 * 60 + 50;

function makeLondonFormatter(): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: LONDON_TIME_ZONE,
    weekday: "short",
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
  const value = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? "";
  const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const year = value("year");
  const month = value("month");
  const day = value("day");
  return {
    date: `${year}-${month}-${day}`,
    minute: Number(value("hour")) * 60 + Number(value("minute")),
    weekday: weekdays.indexOf(value("weekday")),
  };
}

function isWeekday(weekday: number): boolean {
  return weekday >= 1 && weekday <= 5;
}

function finiteBar(bar: Ict2Bar | undefined): bar is Ict2Bar {
  return bar !== undefined && Number.isFinite(bar.time) && Number.isFinite(bar.high) &&
    Number.isFinite(bar.low) && Number.isFinite(bar.close);
}

function isInSession(minute: number): boolean {
  return minute >= SESSION_START_MINUTE && minute < SESSION_END_MINUTE;
}

function makeSignals(bars: readonly Ict2Bar[], session: SessionAccumulator): Ict2Event[] {
  const events: Ict2Event[] = [];
  const formatter = makeLondonFormatter();
  const trackingIndexes = session.indexes.filter((index) => {
    const minute = londonParts(bars[index]!.time, formatter).minute;
    return minute >= SIGNAL_START_MINUTE && minute < SIGNAL_END_MINUTE &&
      bars[index]!.time >= session.rangeEndTime;
  });

  let side: Ict2Side | undefined;
  let breakIndex = -1;
  let retestIndex = -1;
  let complete = false;

  for (const index of trackingIndexes) {
    const bar = bars[index];
    if (!bar || complete) continue;

    if (!side) {
      if (bar.close > session.high) {
        side = "bullish";
        breakIndex = index;
        events.push({ index, kind: "B", side, price: bar.close });
      } else if (bar.close < session.low) {
        side = "bearish";
        breakIndex = index;
        events.push({ index, kind: "B", side, price: bar.close });
      }
      continue;
    }

    const level = side === "bullish" ? session.high : session.low;
    if (retestIndex < 0) {
      const touched = bar.low <= level && bar.high >= level;
      const held = side === "bullish" ? bar.close >= level : bar.close <= level;
      if (index > breakIndex && touched && held) {
        retestIndex = index;
        events.push({ index, kind: "R", side, price: level });
      } else if ((side === "bullish" && bar.close < level) ||
        (side === "bearish" && bar.close > level)) {
        events.push({ index, kind: "F", side, price: level });
        // A close back inside the range invalidates this attempt; wait for a
        // fresh breakout rather than accepting a late retest of a failed one.
        side = undefined;
        breakIndex = -1;
        retestIndex = -1;
      }
      continue;
    }

    const confirmed = side === "bullish" ? bar.close > level : bar.close < level;
    if (index > retestIndex && confirmed) {
      events.push({ index, kind: "C", side, price: bar.close });
      complete = true;
    } else if ((side === "bullish" && bar.close < level) ||
      (side === "bearish" && bar.close > level)) {
      events.push({ index, kind: "F", side, price: level });
      // The retest failed to hold the broken level; wait for a fresh breakout.
      side = undefined;
      breakIndex = -1;
      retestIndex = -1;
    }
  }

  return events;
}

/**
 * Build ICT 2 sessions on the same 07:00–22:00 London clock as ICT 3.
 * The opening range defaults to the first 15 minutes. Break/retest/confirmation
 * events are evaluated only from 13:20 through 13:50 London time.
 */
export function calculateIct2(
  bars: readonly Ict2Bar[],
  partialSettings: Partial<Ict2Settings> = {},
): Ict2Range[] {
  const settings = { ...DEFAULT_ICT2_SETTINGS, ...partialSettings };
  const rangeMinutes = Math.max(1, Math.floor(settings.rangeMinutes));
  const formatter = makeLondonFormatter();
  const sessionsByDate = new Map<string, SessionAccumulator>();

  bars.forEach((bar, index) => {
    if (!finiteBar(bar)) return;
    const local = londonParts(bar.time, formatter);
    if (!isWeekday(local.weekday) || !isInSession(local.minute)) return;

    let session = sessionsByDate.get(local.date);
    if (!session) {
      const rangeEndTime = bar.time + (rangeMinutes - (local.minute - SESSION_START_MINUTE)) * 60_000;
      session = {
        date: local.date,
        startTime: bar.time - (local.minute - SESSION_START_MINUTE) * 60_000,
        rangeEndTime,
        startIndex: index,
        rangeEndIndex: index - 1,
        endIndex: index,
        high: -Infinity,
        low: Infinity,
        dayHigh: bar.high,
        dayLow: bar.low,
        indexes: [],
      };
      sessionsByDate.set(local.date, session);
    }

    session.endIndex = index;
    session.dayHigh = Math.max(session.dayHigh, bar.high);
    session.dayLow = Math.min(session.dayLow, bar.low);
    session.indexes.push(index);

    if (local.minute < SESSION_START_MINUTE + rangeMinutes) {
      session.rangeEndIndex = index;
      session.high = Math.max(session.high, bar.high);
      session.low = Math.min(session.low, bar.low);
    }
  });

  const ordered = [...sessionsByDate.values()].sort((a, b) => a.startTime - b.startTime);
  const output: Ict2Range[] = [];
  for (let sessionIndex = 0; sessionIndex < ordered.length; sessionIndex += 1) {
    const session = ordered[sessionIndex];
    const previous = ordered[sessionIndex - 1];
    if (!session || !Number.isFinite(session.high) || !Number.isFinite(session.low) ||
      session.rangeEndIndex < session.startIndex) continue;

    const events = makeSignals(bars, session);
    output.push({
      date: session.date,
      startTime: session.startTime,
      rangeEndTime: session.rangeEndTime,
      startIndex: session.startIndex,
      rangeEndIndex: session.rangeEndIndex,
      endIndex: session.endIndex,
      high: session.high,
      low: session.low,
      previousDayHigh: previous?.dayHigh,
      previousDayLow: previous?.dayLow,
      events,
    });
  }
  return output;
}
