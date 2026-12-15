import { describe, expect, it } from "vitest";
import {
  buildOrbSessions,
  DEFAULT_ORB_SETTINGS,
  settingsFromInputs,
  targetWasReached,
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

const londonWinterStart = Date.parse("2026-12-14T07:00:00.000Z");
const londonSummerStart = Date.parse("2026-03-30T06:00:00.000Z");
const londonWinterAfterDst = Date.parse("2026-10-26T07:00:00.000Z");

const at = (start: number, minutes: number): number => start + minutes * 60_000;

describe("ICT 3 ORB & Targets", () => {
  it("uses the first 30 London minutes and ignores bars outside 07:00–22:00", () => {
    const sessions = buildOrbSessions([
      bar(at(londonWinterStart, -15), 200, 1, 100),
      bar(londonWinterStart, 105, 100, 102),
      bar(at(londonWinterStart, 15), 106, 99, 103),
      bar(at(londonWinterStart, 30), 107, 101, 104),
      bar(at(londonWinterStart, 885), 108, 98, 104),
      bar(at(londonWinterStart, 900), 500, 90, 400),
    ]);

    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.key).toBe("2026-12-14");
    expect(sessions[0]?.startTime).toBe(londonWinterStart);
    expect(sessions[0]?.rangeEndTime).toBe(at(londonWinterStart, 30));
    expect(sessions[0]?.startIndex).toBe(1);
    expect(sessions[0]?.rangeEndIndex).toBe(2);
    expect(sessions[0]?.endIndex).toBe(4);
    expect(sessions[0]?.high).toBe(106);
    expect(sessions[0]?.low).toBe(99);
  });

  it("moves the London session boundary with daylight-saving time", () => {
    const summer = buildOrbSessions([
      bar(londonSummerStart, 105, 100, 102),
      bar(at(londonSummerStart, 15), 106, 99, 103),
      bar(at(londonSummerStart, 30), 107, 101, 104),
    ])[0];
    const winter = buildOrbSessions([
      bar(londonWinterAfterDst, 105, 100, 102),
      bar(at(londonWinterAfterDst, 15), 106, 99, 103),
      bar(at(londonWinterAfterDst, 30), 107, 101, 104),
    ])[0];

    expect(summer?.startTime).toBe(londonSummerStart);
    expect(winter?.startTime).toBe(londonWinterAfterDst);
    expect(summer?.rangeEndTime).toBe(at(londonSummerStart, 30));
    expect(winter?.rangeEndTime).toBe(at(londonWinterAfterDst, 30));
  });

  it("uses close crossings, ignores wick-only breaks, and rearms after midpoint returns", () => {
    const session = buildOrbSessions([
      bar(londonWinterStart, 105, 100, 102),
      bar(at(londonWinterStart, 15), 106, 99, 103),
      bar(at(londonWinterStart, 30), 110, 101, 107),
      bar(at(londonWinterStart, 45), 108, 100, 101),
      bar(at(londonWinterStart, 60), 110, 101, 107),
      bar(at(londonWinterStart, 75), 108, 97, 98),
      bar(at(londonWinterStart, 90), 106, 100, 103),
      bar(at(londonWinterStart, 105), 105, 96, 98),
    ])[0];

    expect(session?.bullishSignalIndices).toEqual([2, 4]);
    expect(session?.bearishSignalIndices).toEqual([5, 7]);
  });

  it("raises only against-bias thresholds when Daily Bias is enabled", () => {
    const candles = [
      bar(londonWinterStart, 106, 100, 103),
      bar(at(londonWinterStart, 15), 106, 100, 103),
      bar(at(londonWinterStart, 30), 107, 101, 104),
      bar(at(londonWinterStart, 1440), 109, 104, 106.5),
      bar(at(londonWinterStart, 1455), 110, 104, 107),
      bar(at(londonWinterStart, 1470), 108, 102, 102),
      bar(at(londonWinterStart, 1485), 105, 100, 100),
    ];
    const session = buildOrbSessions(candles, { signalBias: "Daily Bias" })[1];

    expect(session?.dailyBias).toBe(1);
    expect(session?.bearishThreshold).toBe(101);
    expect(session?.bearishSignalIndices).toEqual([6]);
    expect(session?.bullishThreshold).toBe(110);
  });

  it("defaults to No Bias and preserves the Pine target controls", () => {
    expect(DEFAULT_ORB_SETTINGS.signalBias).toBe("No Bias");
    expect(DEFAULT_ORB_SETTINGS.rangeMinutes).toBe(30);
    expect(DEFAULT_ORB_SETTINGS.targetPercent).toBe(50);
    expect(DEFAULT_ORB_SETTINGS.targetSource).toBe("Close");
    expect(DEFAULT_ORB_SETTINGS.targetDisplay).toBe("Adaptive");
    expect(settingsFromInputs({}).signalBias).toBe("No Bias");
    expect(settingsFromInputs({ targetSource: "Highs/Lows", targetDisplay: "Extended" })).toMatchObject({
      targetSource: "Highs/Lows",
      targetDisplay: "Extended",
    });
  });

  it("generates targets independently of breakout signals and honors the selected target source", () => {
    const candles = [
      bar(londonWinterStart, 105, 100, 102),
      bar(at(londonWinterStart, 15), 106, 99, 103),
      bar(at(londonWinterStart, 30), 114, 88.5, 106),
    ];
    const closeSession = buildOrbSessions(candles, { targetSource: "Close" })[0];
    const highLowSession = buildOrbSessions(candles, { targetSource: "Highs/Lows" })[0];

    expect(closeSession?.bullishSignalIndices).toEqual([]);
    expect(closeSession?.bullishTargets.map((target) => target.level)).toEqual([109.5]);
    expect(highLowSession?.bullishTargets.map((target) => target.level)).toEqual([109.5, 113, 116.5]);
    expect(highLowSession?.bearishTargets.map((target) => target.level)).toEqual([95.5, 92, 88.5]);
    expect(targetWasReached(candles[2]!, 109.5, true, "Close")).toBe(false);
    expect(targetWasReached(candles[2]!, 109.5, true, "Highs/Lows")).toBe(true);
  });

  it("does not create targets for a zero-width opening range", () => {
    const sessions = buildOrbSessions([
      bar(londonWinterStart, 100, 100, 100),
      bar(at(londonWinterStart, 15), 100, 100, 100),
      bar(at(londonWinterStart, 30), 101, 99, 100),
    ]);

    expect(sessions).toEqual([]);
  });
});
