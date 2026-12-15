import { describe, expect, it } from "vitest";
import { calculateIct2 } from "../playground/ict/ict-2/opening-range";

const ny = (hour: number, minute: number): number => {
  // 2026-01-05 is a Monday; UTC-5 is New York standard time here.
  return Date.UTC(2026, 0, 5, hour + 5, minute);
};

const bar = (hour: number, minute: number, high: number, low: number, close: number) => ({
  time: ny(hour, minute),
  open: (high + low) / 2,
  high,
  low,
  close,
  volume: 1,
});

describe("ICT 2 opening-range trial", () => {
  it("builds the range and detects break, retest, and confirmation", () => {
    const ranges = calculateIct2([
      bar(13, 10, 100, 99, 99.5),
      bar(13, 20, 101, 99, 100),
      bar(13, 25, 103, 100, 102),
      bar(13, 30, 103, 101, 102),
      bar(13, 35, 105, 102, 104),
      bar(13, 40, 103, 101, 102.5),
      bar(13, 45, 104, 102, 103.5),
    ]);

    expect(ranges).toHaveLength(1);
    expect(ranges[0].high).toBe(103);
    expect(ranges[0].low).toBe(99);
    expect(ranges[0].events.map((event) => event.kind)).toEqual(["P", "B", "R", "C"]);
    expect(ranges[0].events.map((event) => event.side)).toEqual([
      "neutral", "bullish", "bullish", "bullish",
    ]);
  });

  it("ignores weekend bars", () => {
    const sunday = Date.UTC(2026, 0, 4, 18, 20);
    expect(calculateIct2([{ time: sunday, open: 1, high: 2, low: 0, close: 1 }])).toEqual([]);
  });
});
