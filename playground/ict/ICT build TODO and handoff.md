# ICT build TODO and handoff

This file is the working handoff for future AI sessions. Keep it beside the ICT implementation so the build history and current rules stay with the code.

## Level 1: ICT Base

**Status:** Complete.

**Purpose:** Provide the base ICT overlay and the shared ICT dropdown foundation.

**Files:**

```text
playground/ict/base.ts
test/ict-base.test.ts
```

Do not change ICT Base while adding another ICT model.

## Level 2: ICT 1

**Status:** Complete and frozen.

**Purpose:** Show confirmed swing structure only.

ICT 1 does the following:

- Finds confirmed swing highs and lows.
- Waits for two bars on each side before confirming a swing.
- Reduces consecutive pivots to an alternating zigzag.
- Draws a neon-green path.
- Shows `SH`, `SL`, `HH`, `LH`, `HL`, and `LL` labels.

ICT 1 does not include BOS, CHOCH, break/retest logic, opening ranges, session timing, previous-day levels, EMA logic, or trading signals.

**Files:**

```text
playground/ict/ict-1/overlay.ts
playground/ict/ict-1/swings.ts
test/ict-1.test.ts
```

Do not add new behavior to ICT 1. Build later structure models in separate folders.

## Level 3: ICT 2

**Status:** Built locally. Focused tests pass. Live playground test is pending.

**Purpose:** Trial a simple New York session sequence:

```text
PREP → opening range → BRK → RETEST → CONF
```

The current first-pass timing uses New York time:

```text
13:10–13:20   preparation marker
13:20–13:30   opening-range high and low
13:30–13:50   break, retest, and confirmation tracking
```

The implementation currently uses weekdays only. It detects the first close above the range high or below the range low as `BRK`. It waits for a later candle to touch the broken level as `RETEST`. It marks `CONF` when a later candle closes back in the breakout direction.

The overlay displays compact readable labels:

- `PREP`
- `BRK`
- `RETEST`
- `CONF`

The label renderer uses separate lanes and spacing to reduce collisions. ICT 2 currently draws the high and low of its 13:20–13:30 opening range. It does not yet draw the previous completed day high and low. That question should be reviewed after the live session test.

**Files:**

```text
playground/ict/ict-2/opening-range.ts
playground/ict/ict-2/overlay.ts
test/ict-2.test.ts
```

The ICT 2 menu registration is applied with:

```text
playground/ict/install-ict2-menu.mjs
```

The installer creates this backup before changing the shared menu:

```text
playground/ict/menu.ts.before-ict2
```

## Level 4: ICT 4

**Status:** Planned.

**Purpose:** Name the ten selected candle patterns above the relevant candles.

Keep ICT 4 in its own folder. Use the same label-spacing rules as ICT 2 so candle names do not overlap.

```text
playground/ict/ict-4/
test/ict-4.test.ts
```

The exact ten candle names must be confirmed before implementation.

## Level 5: ICT 3

**Status:** Separate future rebuild.

Do not include ICT 3 in the ICT 1, ICT 2, or ICT 4 work. Define its behavior separately before writing code.

## Shared implementation rules

1. Keep every ICT model in its own folder.
2. Add one focused test file per model.
3. Leave completed models unchanged.
4. Use the existing public plugin API.
5. Avoid chart-core changes unless the public extension API cannot express the feature.
6. Test one model at a time in the playground.
7. Run the full project gate only after the planned ICT dropdown work is complete.
8. Review the complete diff before committing.
9. Do not push to GitHub until Alec approves the final diff.

## Current project structure

```text
playground/ict/
├── ICT_BUILD_TODO.md
├── base.ts
├── menu.ts
├── ict-1/
│   ├── overlay.ts
│   └── swings.ts
├── ict-2/
│   ├── opening-range.ts
│   └── overlay.ts
└── ict-4/

test/
├── ict-base.test.ts
├── ict-1.test.ts
└── ict-2.test.ts
```

## Focused test command

```bash
npx vitest run \
  test/ict-base.test.ts \
  test/ict-1.test.ts \
  test/ict-2.test.ts
```

The last reported result was five focused tests passing across three test files. The next practical step is a live playground observation during the New York 13:20 session window. Do not change ICT 2 timing or add previous-day levels until that observation is complete.
