can you build a prompt so I can explain to an ai how to build this exact orb & targets so I can practice trading with this
..... 

Here’s a copy-ready prompt that specifies the ORB logic and its settings:

    Build a Pine Script v6 overlay indicator for practicing Opening Range Breakouts (ORB). It should reproduce the behavior below as closely as possible. This is an indicator for visual practice, not a strategy that places or simulates trades. Don’t add filters or change the breakout rules without making them optional and explaining the difference.

    Opening range

        Default opening-range duration: 30 minutes.
        Default mode: start at the chart session’s first bar and end when the selected opening-range duration is complete.
        Add an optional custom-session toggle, default off. When enabled, use a configurable session and timezone; default the custom session to 09:30–09:45, UTC-5.
        During the range, keep updating its high (ORH) and low (ORL). At the end, freeze them and calculate midpoint ORM = (ORH + ORL) / 2 and width W = ORH − ORL.
        Draw and label ORH and ORL, plus a dashed midpoint. Show historical sessions by default, with an option to hide older sessions.

    Breakout signals

        A bullish signal occurs when the close crosses above ORH; a bearish signal occurs when the close crosses below ORL. A wick touching or passing a level alone is not a signal.
        Add a Signal Bias setting with No Bias and Daily Bias. Daily Bias compares this session’s OR midpoint with the previous session’s OR midpoint: higher means up bias, lower means down bias, equal means neutral.
        With Daily Bias on, only raise the threshold for a breakout against the bias:
            Against an up bias, a bearish signal requires a close crossing below ORL − W × targetPercent.
            Against a down bias, a bullish signal requires a close crossing above ORH + W × targetPercent.
            With-bias and neutral-bias breakouts use ORL or ORH as usual.
        Default targetPercent to 50%. Rearm a bullish signal only after the close returns below ORM; rearm a bearish signal only after the close returns above ORM. Initialize both directions as ready when a new opening range begins.
        Show up/down markers at the opening-range boundaries. Add an optional bar-close confirmation setting, off by default to preserve crossover behavior; clearly explain that an unconfirmed signal can change while a candle is forming.

    Targets

        Add a target-cross-source setting: Close by default, or Highs/Lows. This setting controls target progress, not breakout signals.
        Target spacing is W × targetPercent. Draw numbered bullish levels at ORH + i × spacing and bearish levels at ORL − i × spacing, for target number i = 1, 2, 3….
        Initialize progress at Target 1 when the opening range ends; reveal further numbered targets as the selected source makes favorable progress. Handle zero-width ranges safely.
        Add Adaptive and Extended display modes. Extended keeps all generated targets extended to the current bar. Adaptive extends only the nearby generated target levels around current progress.

    Settings and presentation

        Include toggles for signals and targets, historical display, and Daily Bias. Use green for bullish and red for bearish targets/signals; use a subtle range fill whose direction reflects the midpoint comparison with the previous session.
        Optionally include a session-resetting moving average, default off, with length 20 and selectable EMA/SMA/RMA/WMA/VWMA.
        Add optional alerts for the same bullish and bearish signal conditions—don’t create different alert rules.

    Write clean, compiling Pine Script v6. Avoid future data and lookahead. After writing it, explain the inputs, the exact signal and target formulas, and any differences between bar-close-confirmed signals and signals evaluated on a forming candle. If custom-session timing depends on the market, make the session and timezone easy to configure.

For BTC, set the custom session to the market window you actually want to practice—crypto trades continuously, so it doesn’t have one universally defined opening session. I can also build the indicator directly on your chart.