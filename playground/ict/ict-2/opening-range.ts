export interface Ict2Bar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export type Ict2EventKind = "P" | "B" | "R" | "C";
export type Ict2Side = "bullish" | "bearish" | "neutral";

export interface Ict2Event {
  index: number;
  kind: Ict2EventKind;
  side: Ict2Side;
  price: number;
}

export interface Ict2Range {
  date: string;
  preparationIndex: number;
  startIndex: number;
  endIndex: number;
  high: number;
  low: number;
  events: Ict2Event[];
}

const NEW_YORK = "America/New_York";
const PREPARE_START = 13 * 60 + 10;
const RANGE_START = 13 * 60 + 20;
const RANGE_END = 13 * 60 + 30;
const SESSION_END = 13 * 60 + 50;

function newYorkParts(time: number): { date: string; weekday: number; minute: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: NEW_YORK,
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(time));
  const value = (type: string): string => parts.find((part) => part.type === type)?.value ?? "";
  const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const weekday = weekdays.indexOf(value("weekday"));
  return {
    date: `${value("year")}-${value("month")}-${value("day")}`,
    weekday,
    minute: Number(value("hour")) * 60 + Number(value("minute")),
  };
}

function isWeekday(weekday: number): boolean {
  return weekday >= 1 && weekday <= 5;
}

/**
 * Builds one simple trial setup per weekday: prepare, 10-minute range, then
 * break → retest → confirmation through the end of the 13:20–13:50 NY window.
 */
export function calculateIct2(bars: readonly Ict2Bar[]): Ict2Range[] {
  const byDate = new Map<string, number[]>();
  bars.forEach((bar, index) => {
    const parts = newYorkParts(bar.time);
    if (!isWeekday(parts.weekday)) return;
    if (parts.minute < PREPARE_START || parts.minute >= SESSION_END) return;
    const indexes = byDate.get(parts.date) ?? [];
    indexes.push(index);
    byDate.set(parts.date, indexes);
  });

  const ranges: Ict2Range[] = [];
  for (const [date, indexes] of byDate) {
    const preparationIndex = indexes.find((index) => {
      const minute = newYorkParts(bars[index].time).minute;
      return minute >= PREPARE_START && minute < RANGE_START;
    });
    const rangeIndexes = indexes.filter((index) => {
      const minute = newYorkParts(bars[index].time).minute;
      return minute >= RANGE_START && minute < RANGE_END;
    });
    if (preparationIndex === undefined || rangeIndexes.length === 0) continue;

    const high = Math.max(...rangeIndexes.map((index) => bars[index].high));
    const low = Math.min(...rangeIndexes.map((index) => bars[index].low));
    const events: Ict2Event[] = [{
      index: preparationIndex,
      kind: "P",
      side: "neutral",
      price: bars[preparationIndex].high,
    }];
    const trackingIndexes = indexes.filter((index) => {
      const minute = newYorkParts(bars[index].time).minute;
      return minute >= RANGE_END && minute < SESSION_END;
    });

    let breakSide: Ict2Side | undefined;
    let breakIndex = -1;
    let level = 0;
    let retestIndex = -1;
    for (const index of trackingIndexes) {
      const bar = bars[index];
      if (!breakSide) {
        if (bar.close > high) {
          breakSide = "bullish";
          level = high;
          breakIndex = index;
          events.push({ index, kind: "B", side: breakSide, price: bar.close });
        } else if (bar.close < low) {
          breakSide = "bearish";
          level = low;
          breakIndex = index;
          events.push({ index, kind: "B", side: breakSide, price: bar.close });
        }
        continue;
      }
      if (retestIndex < 0) {
        const touched = bar.low <= level && bar.high >= level;
        if (index > breakIndex && touched) {
          retestIndex = index;
          events.push({ index, kind: "R", side: breakSide, price: level });
        }
        continue;
      }
      const confirmed = breakSide === "bullish" ? bar.close > level : bar.close < level;
      if (index > retestIndex && confirmed) {
        events.push({ index, kind: "C", side: breakSide, price: bar.close });
        break;
      }
    }

    ranges.push({
      date,
      preparationIndex,
      startIndex: rangeIndexes[0],
      endIndex: rangeIndexes[rangeIndexes.length - 1],
      high,
      low,
      events,
    });
  }
  return ranges;
}
