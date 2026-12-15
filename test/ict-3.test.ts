import { describe, expect, it } from "vitest";
import {
  buildOrbSessions,
  reachedTargetCount,
  type OrbCandle,
} from "../playground/ict/ict-3/orb";

const bar = (time: number, high: number, low: number, close = (high + low) / 2): OrbCandle => ({
  time,
  open: close,
  high,
  low,
  close,
  volume: 1,
});

const start = Date.parse("2026-12-14T14:30:00.000Z");

describe("ICT 3 ORB & Targets", () => {
  it("freezes the range and signals only when a close crosses ORH or ORL", () => {
    const sessions = buildOrbSessions([
      bar(start, 105, 100, 102),
      bar(start + 15 * 60_000, 106, 99, 103),
      bar(start + 30 * 60_000, 108, 98, 105),
      bar(start + 45 * 60_000, 109, 97, 107),
    ]);

    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.high).toBe(106);
    expect(sessions[0]?.low).toBe(99);
    expect(sessions[0]?.midpoint).toBe(102.5);
    expect(sessions[0]?.bullishBreakIndex).toBe(3);
    expect(sessions[0]?.bearishBreakIndex).toBeUndefined();
  });

  it("creates numbered target levels from range width and reveals progress", () => {
    const candles = [
      bar(start, 105, 100, 102),
      bar(start + 15 * 60_000, 106, 99, 103),
      bar(start + 30 * 60_000, 108, 98, 107),
      bar(start + 45 * 60_000, 110, 99, 109),
      bar(start + 60 * 60_000, 114, 101, 113),
    ];
    const session = buildOrbSessions(candles)[0];

    expect(session?.bullishTargets).toEqual([109.5, 113, 116.5, 120]);
    expect(session ? reachedTargetCount(candles, session, true, "close") : 0).toBe(2);
  });

  it("handles a zero-width range without producing targets", () => {
    const sessions = buildOrbSessions([
      bar(start, 100, 100, 100),
      bar(start + 15 * 60_000, 100, 100, 100),
      bar(start + 30 * 60_000, 101, 99, 100),
    ]);
    expect(sessions).toEqual([]);
  });
});
