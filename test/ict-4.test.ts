import { describe, expect, it } from "vitest";
import {
  DEFAULT_ICT4_SETTINGS,
  detectIct4Patterns,
  settingsFromInputs,
  type Ict4Bar,
} from "../playground/ict/ict-4/patterns";

const bar = (open: number, high: number, low: number, close: number): Ict4Bar => ({
  time: 1,
  open,
  high,
  low,
  close,
});

const names = (bars: readonly Ict4Bar[], settings = DEFAULT_ICT4_SETTINGS) =>
  detectIct4Patterns(bars, settings).map((pattern) => pattern.name);

describe("ICT 4 candle patterns", () => {
  it("detects bullish and bearish engulfing", () => {
    const bullishNames = names([
      bar(105, 106, 99, 100),
      bar(99, 108, 98, 107),
    ]);
    const bearishNames = names([
      bar(101, 108, 100, 107),
      bar(108, 109, 99, 100),
    ]);
    expect(bullishNames).toContain("Bullish Engulfing");
    expect(bearishNames).toContain("Bearish Engulfing");
  });

  it("detects morning and evening stars", () => {
    expect(names([
      bar(110, 111, 99, 100),
      bar(101, 103, 100, 102),
      bar(102, 108, 101, 107),
      bar(100, 111, 99, 110),
      bar(109, 110, 107, 108),
      bar(108, 109, 99, 100),
    ]).filter((name) => name === "Morning Star" || name === "Evening Star")).toEqual(["Morning Star", "Evening Star"]);
  });

  it("detects marubozu", () => {
    expect(names([bar(100, 110, 99.5, 109.5)])).toEqual(["Marubozu"]);
  });

  it("distinguishes hammer, hanging man, and shooting star with trend context", () => {
    const settings = { ...DEFAULT_ICT4_SETTINGS, useTrendFilter: true };
    expect(names([
      bar(110, 111, 109, 110),
      bar(108, 109, 107, 108),
      bar(106, 107, 105, 106),
      bar(100, 102, 90, 101),
      bar(106, 107, 105, 106),
      bar(108, 109, 107, 108),
      bar(110, 120, 109, 111),
      bar(112, 113, 102, 113),
    ], settings).filter((name) => name === "Hammer" || name === "Hanging Man" || name === "Shooting Star")).toEqual([
      "Hammer", "Shooting Star", "Hanging Man",
    ]);
  });

  it("detects doji and spinning top", () => {
    expect(names([
      bar(100, 105, 95, 100.5),
      bar(100, 106, 94, 102),
    ])).toEqual(["Doji", "Spinning Top"]);
  });

  it("preserves defaults and accepts input overrides", () => {
    expect(settingsFromInputs({})).toEqual(DEFAULT_ICT4_SETTINGS);
    expect(settingsFromInputs({ showLabels: false, dojiBodyPercent: 5 })).toMatchObject({
      showLabels: false,
      dojiBodyPercent: 5,
    });
  });
});
