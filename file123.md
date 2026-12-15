robynmai@robynmais-MBP VelantaAI-test % npx vitest run test/ict-3.test.ts
npm run typecheck

 RUN  v4.1.10 /Users/robynmai/Live-Builds/VelantaAI-main/VelantaAI-test

 ✓ test/ict-3.test.ts (3 tests) 4ms
   ✓ ICT 3 ORB & Targets (3)
     ✓ freezes the range and signals only when a close crosses ORH or ORL 3ms
     ✓ creates numbered target levels from range width and reveals progress 0ms
     ✓ handles a zero-width range without producing targets 0ms

 Test Files  1 passed (1)
      Tests  3 passed (3)
   Start at  19:46:59
   Duration  163ms (transform 20ms, setup 0ms, import 27ms, tests 4ms, environment 0ms)


> @luxalgo/vela@0.11.2 typecheck
> tsc --noEmit

playground/ict/ict-1/swings.ts:53:11 - error TS18048: 'candle' is possibly 'undefined'.

53       if (candle.high <= candles[index - offset].high) isHigh = false;
             ~~~~~~

playground/ict/ict-1/swings.ts:53:26 - error TS2532: Object is possibly 'undefined'.

53       if (candle.high <= candles[index - offset].high) isHigh = false;
                            ~~~~~~~~~~~~~~~~~~~~~~~

playground/ict/ict-1/swings.ts:54:11 - error TS18048: 'candle' is possibly 'undefined'.

54       if (candle.low >= candles[index - offset].low) isLow = false;
             ~~~~~~

playground/ict/ict-1/swings.ts:54:25 - error TS2532: Object is possibly 'undefined'.

54       if (candle.low >= candles[index - offset].low) isLow = false;
                           ~~~~~~~~~~~~~~~~~~~~~~~

playground/ict/ict-1/swings.ts:57:11 - error TS18048: 'candle' is possibly 'undefined'.

57       if (candle.high < candles[index + offset].high) isHigh = false;
             ~~~~~~

playground/ict/ict-1/swings.ts:57:25 - error TS2532: Object is possibly 'undefined'.

57       if (candle.high < candles[index + offset].high) isHigh = false;
                           ~~~~~~~~~~~~~~~~~~~~~~~

playground/ict/ict-1/swings.ts:58:11 - error TS18048: 'candle' is possibly 'undefined'.

58       if (candle.low > candles[index + offset].low) isLow = false;
             ~~~~~~

playground/ict/ict-1/swings.ts:58:24 - error TS2532: Object is possibly 'undefined'.

58       if (candle.low > candles[index + offset].low) isLow = false;
                          ~~~~~~~~~~~~~~~~~~~~~~~

playground/ict/ict-1/swings.ts:61:48 - error TS18048: 'candle' is possibly 'undefined'.

61     if (isHigh) candidates.push({ index, time: candle.time, price: candle.high, kind: "high" });
                                                  ~~~~~~

playground/ict/ict-1/swings.ts:61:68 - error TS18048: 'candle' is possibly 'undefined'.

61     if (isHigh) candidates.push({ index, time: candle.time, price: candle.high, kind: "high" });
                                                                      ~~~~~~

playground/ict/ict-1/swings.ts:62:47 - error TS18048: 'candle' is possibly 'undefined'.

62     if (isLow) candidates.push({ index, time: candle.time, price: candle.low, kind: "low" });
                                                 ~~~~~~

playground/ict/ict-1/swings.ts:62:67 - error TS18048: 'candle' is possibly 'undefined'.

62     if (isLow) candidates.push({ index, time: candle.time, price: candle.low, kind: "low" });
                                                                     ~~~~~~

playground/ict/ict-1/swings.ts:67:34 - error TS2550: Property 'at' does not exist on type 'Omit<SwingPoint, "label">[]'. Do you need to change your target library? Try changing the 'lib' compiler option to 'es2022' or later.

67     const previous = alternating.at(-1);
                                    ~~

playground/ict/ict-2/opening-range.ts:79:35 - error TS2532: Object is possibly 'undefined'.

79       const minute = newYorkParts(bars[index].time).minute;
                                     ~~~~~~~~~~~

playground/ict/ict-2/opening-range.ts:83:35 - error TS2532: Object is possibly 'undefined'.

83       const minute = newYorkParts(bars[index].time).minute;
                                     ~~~~~~~~~~~

playground/ict/ict-2/opening-range.ts:88:58 - error TS2532: Object is possibly 'undefined'.

88     const high = Math.max(...rangeIndexes.map((index) => bars[index].high));
                                                            ~~~~~~~~~~~

playground/ict/ict-2/opening-range.ts:89:57 - error TS2532: Object is possibly 'undefined'.

89     const low = Math.min(...rangeIndexes.map((index) => bars[index].low));
                                                           ~~~~~~~~~~~

playground/ict/ict-2/opening-range.ts:94:14 - error TS2532: Object is possibly 'undefined'.

94       price: bars[preparationIndex].high,
                ~~~~~~~~~~~~~~~~~~~~~~

playground/ict/ict-2/opening-range.ts:97:35 - error TS2532: Object is possibly 'undefined'.

97       const minute = newYorkParts(bars[index].time).minute;
                                     ~~~~~~~~~~~

playground/ict/ict-2/opening-range.ts:108:13 - error TS18048: 'bar' is possibly 'undefined'.

108         if (bar.close > high) {
                ~~~

playground/ict/ict-2/opening-range.ts:112:67 - error TS18048: 'bar' is possibly 'undefined'.

112           events.push({ index, kind: "B", side: breakSide, price: bar.close });
                                                                      ~~~

playground/ict/ict-2/opening-range.ts:113:20 - error TS18048: 'bar' is possibly 'undefined'.

113         } else if (bar.close < low) {
                       ~~~

playground/ict/ict-2/opening-range.ts:117:67 - error TS18048: 'bar' is possibly 'undefined'.

117           events.push({ index, kind: "B", side: breakSide, price: bar.close });
                                                                      ~~~

playground/ict/ict-2/opening-range.ts:122:25 - error TS18048: 'bar' is possibly 'undefined'.

122         const touched = bar.low <= level && bar.high >= level;
                            ~~~

playground/ict/ict-2/opening-range.ts:122:45 - error TS18048: 'bar' is possibly 'undefined'.

122         const touched = bar.low <= level && bar.high >= level;
                                                ~~~

playground/ict/ict-2/opening-range.ts:129:51 - error TS18048: 'bar' is possibly 'undefined'.

129       const confirmed = breakSide === "bullish" ? bar.close > level : bar.close < level;
                                                      ~~~

playground/ict/ict-2/opening-range.ts:129:71 - error TS18048: 'bar' is possibly 'undefined'.

129       const confirmed = breakSide === "bullish" ? bar.close > level : bar.close < level;
                                                                          ~~~

playground/ict/ict-2/opening-range.ts:131:65 - error TS18048: 'bar' is possibly 'undefined'.

131         events.push({ index, kind: "C", side: breakSide, price: bar.close });
                                                                    ~~~

playground/ict/ict-2/opening-range.ts:139:7 - error TS2322: Type 'number | undefined' is not assignable to type 'number'.
  Type 'undefined' is not assignable to type 'number'.

139       startIndex: rangeIndexes[0],
          ~~~~~~~~~~

  playground/ict/ict-2/opening-range.ts:23:3
    23   startIndex: number;
         ~~~~~~~~~~
    The expected type comes from property 'startIndex' which is declared here on type 'Ict2Range'

playground/ict/ict-2/opening-range.ts:140:7 - error TS2322: Type 'number | undefined' is not assignable to type 'number'.
  Type 'undefined' is not assignable to type 'number'.

140       endIndex: rangeIndexes[rangeIndexes.length - 1],
          ~~~~~~~~

  playground/ict/ict-2/opening-range.ts:24:3
    24   endIndex: number;
         ~~~~~~~~
    The expected type comes from property 'endIndex' which is declared here on type 'Ict2Range'

test/ict-2.test.ts:31:12 - error TS2532: Object is possibly 'undefined'.

31     expect(ranges[0].high).toBe(103);
              ~~~~~~~~~

test/ict-2.test.ts:32:12 - error TS2532: Object is possibly 'undefined'.

32     expect(ranges[0].low).toBe(99);
              ~~~~~~~~~

test/ict-2.test.ts:33:12 - error TS2532: Object is possibly 'undefined'.

33     expect(ranges[0].events.map((event) => event.kind)).toEqual(["P", "B", "R", "C"]);
              ~~~~~~~~~

test/ict-2.test.ts:34:12 - error TS2532: Object is possibly 'undefined'.

34     expect(ranges[0].events.map((event) => event.side)).toEqual([
              ~~~~~~~~~


Found 34 errors in 3 files.

Errors  Files
    13  playground/ict/ict-1/swings.ts:53
    17  playground/ict/ict-2/opening-range.ts:79
     4  test/ict-2.test.ts:31
robynmai@robynmais-MBP VelantaAI-test % 