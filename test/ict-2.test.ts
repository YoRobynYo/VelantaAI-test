import { describe, expect, it } from "vitest";
import {
  calculateIct2,
  DEFAULT_ICT2_SETTINGS,
  type Ict2Bar,
} from "../playground/ict/ict-2/opening-range";

const londonTime = (date: string, hour: number, minute: number): number =>
  Date.parse(`${date}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00.000Z`);

const bar = (date: string, hour: number, minute: number, high: number, low: number, close: number): Ict2Bar => ({
  time: londonTime(date, hour, minute),
  open: (high + low) / 2,
  high,
  low,
  close,
  volume: 1,
});

describe("ICT 2 independent ORB", () => {
  it("uses the first 15 London minutes, carries prior-session levels, and confirms break-retest-continuation", () => {
    const ranges = calculateIct2([
      bar("2026-01-02", 7, 0, 110, 90, 100),
      bar("2026-01-02", 13, 0, 115, 88, 101),
      bar("2026-01-05", 7, 0, 100, 95, 98),
      bar("2026-01-05", 7, 5, 101, 94, 97),
      bar("2026-01-05", 7, 10, 102, 96, 100),
      bar("2026-01-05", 7, 15, 120, 80, 110), // Outside the first 15 minutes.
      bar("2026-01-05", 13, 20, 104, 101, 103), // Break above ORH.
      bar("2026-01-05", 13, 25, 104, 101.5, 102.2), // Retest and hold ORH.
      bar("2026-01-05", 13, 30, 105, 102.1, 104), // Continuation confirmation.
    ]);

    expect(DEFAULT_ICT2_SETTINGS.rangeMinutes).toBe(15);
    expect(ranges).toHaveLength(2);
    expect(ranges[1]).toMatchObject({
      date: "2026-01-05",
      high: 102,
      low: 94,
      previousDayHigh: 115,
      previousDayLow: 88,
    });
    expect(ranges[1]?.events.map((event) => event.kind)).toEqual(["B", "R", "C"]);
    expect(ranges[1]?.events.map((event) => event.side)).toEqual([
      "bullish", "bullish", "bullish",
    ]);
  });

  it("does not create signals before 13:20 or at/after 13:50 London time", () => {
    const ranges = calculateIct2([
      bar("2026-01-05", 7, 0, 100, 95, 98),
      bar("2026-01-05", 7, 10, 102, 96, 100),
      bar("2026-01-05", 13, 19, 104, 101, 103),
      bar("2026-01-05", 13, 20, 104, 101, 103),
      bar("2026-01-05", 13, 49, 104, 101, 103),
      bar("2026-01-05", 13, 50, 105, 102, 104),
      bar("2026-01-05", 13, 55, 104, 101, 103),
    ]);

    expect(ranges[0]?.events.map((event) => event.kind)).toEqual(["B", "R"]);
    expect(ranges[0]?.events.map((event) => event.index)).toEqual([3, 4]);
  });

  it("rejects a failed break that closes back inside before a fresh valid setup", () => {
    const ranges = calculateIct2([
      bar("2026-01-05", 7, 0, 100, 95, 98),
      bar("2026-01-05", 7, 10, 102, 96, 100),
      bar("2026-01-05", 13, 20, 104, 101, 103),
      bar("2026-01-05", 13, 21, 103, 101, 101.5), // Failed breakout.
      bar("2026-01-05", 13, 22, 104, 102.5, 103), // Fresh break.
      bar("2026-01-05", 13, 23, 104, 101.5, 102.5), // Retest holds.
      bar("2026-01-05", 13, 24, 105, 102.5, 104), // Confirmation.
    ]);

    expect(ranges[0]?.events.map((event) => event.kind)).toEqual(["B", "F", "B", "R", "C"]);
    expect(ranges[0]?.events.map((event) => event.index)).toEqual([2, 3, 4, 5, 6]);
  });

  it("ignores weekends and bars outside the 07:00–22:00 London session", () => {
    const ranges = calculateIct2([
      bar("2026-01-04", 7, 0, 100, 95, 98), // Sunday.
      bar("2026-01-05", 6, 55, 130, 70, 100),
      bar("2026-01-05", 7, 0, 100, 95, 98),
      bar("2026-01-05", 7, 10, 102, 96, 100),
      bar("2026-01-05", 22, 0, 140, 60, 100),
    ]);

    expect(ranges).toHaveLength(1);
    expect(ranges[0]?.high).toBe(102);
    expect(ranges[0]?.low).toBe(95);
  });

  it("keeps the London anchor correct across daylight-saving time", () => {
    const winter = calculateIct2([
      bar("2026-01-05", 7, 0, 100, 95, 98),
      bar("2026-01-05", 7, 10, 102, 96, 100),
    ])[0];
    const summer = calculateIct2([
      {
        ...bar("2026-07-06", 7, 0, 100, 95, 98),
        time: Date.parse("2026-07-06T06:00:00.000Z"),
      },
      {
        ...bar("2026-07-06", 7, 10, 102, 96, 100),
        time: Date.parse("2026-07-06T06:10:00.000Z"),
      },
    ])[0];

    expect(winter?.startTime).toBe(Date.parse("2026-01-05T07:00:00.000Z"));
    expect(summer?.startTime).toBe(Date.parse("2026-07-06T06:00:00.000Z"));
  });
});
