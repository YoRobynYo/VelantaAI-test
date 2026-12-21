import { describe, expect, it } from "vitest";
import {
  buildIct5Analyses,
  DEFAULT_ICT5_SETTINGS,
  filterOverlappingLowerTimeframeDemandZones,
  settingsFromInputs,
  type Ict5Bar,
  type Ict5Zone,
} from "../playground/ict/ict-5/structure";

const start = Date.parse("2026-12-14T07:00:00.000Z");
const at = (minutes: number): number => start + minutes * 60_000;
const bar = (minutes: number, open: number, high: number, low: number, close: number): Ict5Bar => ({
  time: at(minutes),
  open,
  high,
  low,
  close,
});

describe("ICT 5 SMC structure", () => {
  it("ignores bars outside the 07:00–22:00 London session", () => {
    const analyses = buildIct5Analyses([
      { ...bar(-5, 100, 250, 50, 200), time: at(-5) },
      bar(0, 100, 105, 99, 104),
      bar(5, 104, 106, 100, 105),
      bar(10, 105, 107, 101, 106),
      { ...bar(901, 106, 400, 1, 300), time: at(901) },
    ]);
    expect(analyses.every((analysis) => analysis.events.every((event) => event.index > 0))).toBe(true);
  });

  it("classifies a continuation as BOS and a reversal as CHoCH", () => {
    const bars = [
      bar(0, 100, 102, 99, 101),
      bar(5, 101, 104, 100, 103),
      bar(10, 103, 105, 101, 102),
      bar(15, 102, 103, 98, 99),
      bar(20, 99, 101, 97, 100),
      bar(25, 100, 106, 99, 105),
      bar(30, 105, 107, 103, 106),
      bar(35, 106, 107, 95, 96),
      bar(40, 96, 98, 92, 93),
    ];
    const events = buildIct5Analyses(bars, { pivotLength: 1 }).flatMap((analysis) => analysis.events);
    expect(events.some((event) => event.kind === "BOS" && event.direction === "bullish")).toBe(true);
    expect(events.some((event) => event.kind === "CHoCH" && event.direction === "bearish")).toBe(true);
  });

  it("creates demand and supply zones from structure breaks", () => {
    const bars = [
      bar(0, 100, 102, 98, 99),
      bar(5, 99, 100, 95, 96),
      bar(10, 96, 101, 95, 100),
      bar(15, 100, 108, 99, 107),
      bar(20, 107, 110, 103, 109),
      bar(25, 109, 110, 100, 101),
      bar(30, 101, 112, 100, 111),
      bar(35, 111, 112, 94, 95),
      bar(40, 95, 96, 90, 91),
    ];
    const zones = buildIct5Analyses(bars, { pivotLength: 1 }).flatMap((analysis) => analysis.zones);
    expect(zones.some((zone) => zone.direction === "bullish")).toBe(true);
    expect(zones.some((zone) => zone.direction === "bearish")).toBe(true);
    expect(zones.every((zone) => zone.high >= zone.low)).toBe(true);
  });

  it("filters overlapping lower-timeframe demand zones but preserves supply and non-overlaps", () => {
    const zone = (overrides: Partial<Ict5Zone>): Ict5Zone => ({
      startIndex: 10,
      endIndex: 100,
      timeframe: "5m",
      direction: "bullish",
      high: 106,
      low: 100,
      createdBy: "BOS",
      ...overrides,
    });
    const lower = zone({});
    const higher = zone({ timeframe: "1h", startIndex: 30, endIndex: 90, high: 108, low: 104 });
    const disjointPrice = zone({ high: 95, low: 90 });
    const disjointTime = zone({ startIndex: 0, endIndex: 5 });
    const supply = zone({ direction: "bearish" });

    expect(filterOverlappingLowerTimeframeDemandZones([
      lower,
      higher,
      disjointPrice,
      disjointTime,
      supply,
    ])).toEqual([higher, disjointPrice, disjointTime, supply]);
  });

  it("derives supported higher timeframes from five-minute bars", () => {
    const bars = Array.from({ length: 600 }, (_, index) => {
      const base = 100 + Math.sin(index / 4) * 3;
      return bar(index * 5, base, base + 1, base - 1, base + (index % 3 === 0 ? 0.8 : -0.4));
    });
    const analyses = buildIct5Analyses(bars);
    expect(analyses.map((analysis) => analysis.timeframe)).toEqual(["5m", "15m", "30m", "1h", "2h", "4h"]);
  });

  it("keeps the focused defaults and parses input controls", () => {
    expect(DEFAULT_ICT5_SETTINGS).toMatchObject({
      showBOS: false,
      showCHoCH: false,
      showSupply: true,
      showDemand: true,
      showZoneLabels: false,
      maxZonesPerSide: 1,
    });
    expect(settingsFromInputs({ showBOS: true, showZoneLabels: true, showDemand: false, pivotLength: 4 })).toMatchObject({
      showBOS: true,
      showZoneLabels: true,
      showDemand: false,
      pivotLength: 4,
    });
  });
});
