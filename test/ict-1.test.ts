import { describe, expect, it } from "vitest";
import { findConfirmedSwings } from "../playground/ict/ict-1/swings";

const bar = (time: number, high: number, low: number) => ({
  time, open: (high + low) / 2, high, low, close: (high + low) / 2, volume: 1,
});

describe("ICT 1 swing confirmation", () => {
  it("emits confirmed alternating pivots and classifies later highs and lows", () => {
    const swings = findConfirmedSwings([
      bar(0, 10, 5), bar(1, 11, 6), bar(2, 15, 8), bar(3, 12, 7),
      bar(4, 9, 4),  bar(5, 13, 6), bar(6, 14, 7), bar(7, 10, 5), bar(8, 11, 6), bar(9, 12, 7),
    ]);

    expect(swings.map((point) => point.label)).toEqual(["SH", "SL", "LH", "HL"]);
  });
});
