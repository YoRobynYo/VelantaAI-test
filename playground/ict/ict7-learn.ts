import { findConfirmedSwings, type SwingPoint } from './ict1-analysis';
import { analyzeStructure, type StructureBreakEvent } from './ict4-analysis';
import { analyzeFairValueGaps, type FairValueGap } from './ict6-analysis';
import type { Ict7Bar, Ict7Direction, Ict7Route, Ict7SweepSide } from './ict7-analysis';

export type Ict7LearnStep = 1 | 2 | 3;
export type Ict7LearnOutcome = 'target' | 'invalidation' | 'unresolved';
export type Ict7LearnPhase =
  | 'ready'
  | 'step'
  | 'question'
  | 'revealing'
  | 'outcome'
  | 'finished';

export interface Ict7LearnExample {
  id: string;
  direction: Ict7Direction;
  sweepSide: Ict7SweepSide;
  swingIndex: number;
  swingPrice: number;
  sweepIndex: number;
  sweepWickPrice: number;
  chochIndex: number;
  chochPrice: number;
  fvg?: FairValueGap;
  fvgReturnIndex?: number;
  targetPrice: number;
  targetSwingIndex: number;
  invalidationPrice: number;
  outcome: Exclude<Ict7LearnOutcome, 'unresolved'>;
  outcomeIndex: number;
  startIndex: number;
  endIndex: number;
}

export interface Ict7LearnScore {
  answered: number;
  correct: number;
  currentStreak: number;
  bestStreak: number;
}

export const ICT7_LEARN_DEFAULT_SCORE: Ict7LearnScore = {
  answered: 0,
  correct: 0,
  currentStreak: 0,
  bestStreak: 0,
};

export const ICT7_LEARN_SCORE_KEY = 'vela-play:ict7-learn-score-v1';

export function parseIct7LearnScore(raw: string | null | undefined): Ict7LearnScore {
  if (!raw) return { ...ICT7_LEARN_DEFAULT_SCORE };
  try {
    const parsed = JSON.parse(raw) as Partial<Ict7LearnScore>;
    const clean = (value: unknown): number =>
      typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
    const score = {
      answered: clean(parsed.answered),
      correct: clean(parsed.correct),
      currentStreak: clean(parsed.currentStreak),
      bestStreak: clean(parsed.bestStreak),
    };
    score.correct = Math.min(score.correct, score.answered);
    score.bestStreak = Math.max(score.bestStreak, score.currentStreak);
    return score;
  } catch {
    return { ...ICT7_LEARN_DEFAULT_SCORE };
  }
}

export function recordIct7LearnAnswer(
  score: Ict7LearnScore,
  correct: boolean,
): Ict7LearnScore {
  const currentStreak = correct ? score.currentStreak + 1 : 0;
  return {
    answered: score.answered + 1,
    correct: score.correct + (correct ? 1 : 0),
    currentStreak,
    bestStreak: Math.max(score.bestStreak, currentStreak),
  };
}

interface SweepCandidate {
  index: number;
  side: Ict7SweepSide;
  swing: SwingPoint;
  wickPrice: number;
}

function findSweepsAtPrefix(
  bars: readonly Ict7Bar[],
  endIndex: number,
  swings: readonly SwingPoint[],
): SweepCandidate[] {
  const sweeps: SweepCandidate[] = [];
  for (const swing of swings) {
    if (swing.index > endIndex) continue;
    // A swing is only usable once its two right-hand confirmation bars exist.
    if (endIndex < swing.index + 2) continue;
    for (let index = swing.index + 1; index <= endIndex; index += 1) {
      const bar = bars[index]!;
      if (swing.kind === 'high') {
        if (bar.high > swing.price && bar.close <= swing.price) {
          sweeps.push({ index, side: 'high', swing, wickPrice: bar.high });
          break;
        }
        if (bar.close > swing.price) break;
      } else {
        if (bar.low < swing.price && bar.close >= swing.price) {
          sweeps.push({ index, side: 'low', swing, wickPrice: bar.low });
          break;
        }
        if (bar.close < swing.price) break;
      }
    }
  }
  return sweeps.sort((a, b) => a.index - b.index || a.swing.index - b.swing.index);
}

function nextTargetSwing(
  bars: readonly Ict7Bar[],
  swings: readonly SwingPoint[],
  direction: Ict7Direction,
  choch: { index: number; price: number },
): SwingPoint | undefined {
  void bars;
  const kind = direction === 'bullish' ? 'high' : 'low';
  const beyond = direction === 'bullish'
    ? (price: number) => price > choch.price
    : (price: number) => price < choch.price;
  // Learn mode needs the target as it stood at the CHoCH, before the outcome
  // happened. A swing reached later is the outcome, not a reason to skip it.
  return swings
    .filter((swing) => swing.kind === kind && swing.index < choch.index && beyond(swing.price))
    .sort((a, b) => Math.abs(a.price - choch.price) - Math.abs(b.price - choch.price))[0];
}

function firstOutcome(
  bars: readonly Ict7Bar[],
  fromIndex: number,
  direction: Ict7Direction,
  targetPrice: number,
  invalidationPrice: number,
): { outcome: Exclude<Ict7LearnOutcome, 'unresolved'>; index: number } | undefined {
  for (let index = fromIndex; index < bars.length; index += 1) {
    const bar = bars[index]!;
    const targetHit = direction === 'bullish' ? bar.high >= targetPrice : bar.low <= targetPrice;
    const invalidated = direction === 'bullish'
      ? bar.close < invalidationPrice
      : bar.close > invalidationPrice;
    // If one candle somehow satisfies both, invalidation wins because the
    // live ICT7 route is removed by a close beyond the sweep wick.
    if (invalidated) return { outcome: 'invalidation', index };
    if (targetHit) return { outcome: 'target', index };
  }
  return undefined;
}

/**
 * Scan the loaded history once and return every completed ICT7 teaching
 * example in chronological order. Failed examples are kept at their natural
 * frequency; nothing is balanced or filtered by outcome.
 */
export function findIct7LearnExamples(
  bars: readonly Ict7Bar[],
  options: { maxSweepAgeCandles?: number } = {},
): Ict7LearnExample[] {
  if (bars.length < 10) return [];
  const swings = findConfirmedSwings(bars);
  const chochs = analyzeStructure(bars).breaks.filter(
    (event): event is StructureBreakEvent =>
      event.label === 'CHoCH' && event.kind === 'internal',
  );
  const gaps = analyzeFairValueGaps(bars, 60);
  const maxSweepAge = Math.max(0, Math.floor(options.maxSweepAgeCandles ?? 30));
  const examples: Ict7LearnExample[] = [];
  const usedSweepIndexes = new Set<number>();

  for (const choch of chochs) {
    const sweeps = findSweepsAtPrefix(bars, choch.index, swings)
      .filter((sweep) => !usedSweepIndexes.has(sweep.index))
      .filter((sweep) => choch.index - sweep.index <= maxSweepAge)
      .filter((sweep) => sweep.index < choch.index)
      .filter((sweep) => (sweep.side === 'high' ? 'bearish' : 'bullish') === choch.direction)
      .sort((a, b) => b.index - a.index);
    const sweep = sweeps[0];
    if (!sweep) continue;

    const direction = choch.direction;
    const target = nextTargetSwing(bars, swings, direction, choch);
    if (!target) continue;

    const gap = gaps.find(
      (candidate) =>
        candidate.direction === direction
        && candidate.confirmedIndex >= sweep.index
        && candidate.confirmedIndex <= choch.index,
    );
    let fvgReturnIndex: number | undefined;
    if (gap) {
      for (let index = choch.index + 1; index < bars.length; index += 1) {
        const bar = bars[index]!;
        if (bar.low <= gap.high && bar.high >= gap.low) {
          fvgReturnIndex = index;
          break;
        }
      }
    }

    // Learn mode teaches the full three-step route, so an example only counts
    // once price has returned to the FVG (step 3) — the same point where the
    // live ICT7 route is complete. The outcome is then whichever of target or
    // invalidation is hit first after that return.
    if (!gap || fvgReturnIndex === undefined) continue;
    const outcome = firstOutcome(bars, fvgReturnIndex + 1, direction, target.price, sweep.wickPrice);
    if (!outcome) continue;

    usedSweepIndexes.add(sweep.index);
    examples.push({
      id: `${sweep.index}-${choch.index}-${outcome.outcome}`,
      direction,
      sweepSide: sweep.side,
      swingIndex: sweep.swing.index,
      swingPrice: sweep.swing.price,
      sweepIndex: sweep.index,
      sweepWickPrice: sweep.wickPrice,
      chochIndex: choch.index,
      chochPrice: choch.price,
      ...(gap ? { fvg: gap } : {}),
      ...(fvgReturnIndex !== undefined ? { fvgReturnIndex } : {}),
      targetPrice: target.price,
      targetSwingIndex: target.index,
      invalidationPrice: sweep.wickPrice,
      outcome: outcome.outcome,
      outcomeIndex: outcome.index,
      startIndex: Math.max(0, sweep.index - 12),
      endIndex: outcome.index,
    });
  }

  return examples.sort((a, b) => a.sweepIndex - b.sweepIndex || a.chochIndex - b.chochIndex);
}

export function ict7LearnStepAt(example: Ict7LearnExample, cursorIndex: number): Ict7LearnStep | null {
  if (cursorIndex === example.sweepIndex) return 1;
  if (cursorIndex === example.chochIndex) return 2;
  if (example.fvgReturnIndex !== undefined && cursorIndex === example.fvgReturnIndex) return 3;
  return null;
}

export function ict7LearnStepSentence(
  example: Ict7LearnExample,
  step: Ict7LearnStep,
): string {
  if (step === 1) {
    return example.sweepSide === 'high'
      ? 'Step 1 — Sweep: this candle wicked above the confirmed swing high, then closed back below it.'
      : 'Step 1 — Sweep: this candle wicked below the confirmed swing low, then closed back above it.';
  }
  if (step === 2) {
    return example.direction === 'bullish'
      ? 'Step 2 — CHoCH: price broke back up through the latest internal low, so the short-term direction flipped bullish.'
      : 'Step 2 — CHoCH: price broke back down through the latest internal high, so the short-term direction flipped bearish.';
  }
  return example.direction === 'bullish'
    ? 'Step 3 — Return to FVG: price came back into the bullish fair value gap created by the CHoCH move.'
    : 'Step 3 — Return to FVG: price came back into the bearish fair value gap created by the CHoCH move.';
}

export function ict7LearnRouteAt(
  example: Ict7LearnExample,
  cursorIndex: number,
): Ict7Route | null {
  if (cursorIndex < example.chochIndex) return null;
  const stage = example.fvgReturnIndex !== undefined && cursorIndex >= example.fvgReturnIndex ? 3 : 2;
  return {
    direction: example.direction,
    sweepSide: example.sweepSide,
    sweepIndex: example.sweepIndex,
    swingIndex: example.swingIndex,
    swingPrice: example.swingPrice,
    sweepWickPrice: example.sweepWickPrice,
    chochIndex: example.chochIndex,
    chochPrice: example.chochPrice,
    ...(example.fvg ? { fvg: example.fvg } : {}),
    ...(example.fvgReturnIndex !== undefined && cursorIndex >= example.fvgReturnIndex
      ? { fvgReturnIndex: example.fvgReturnIndex }
      : {}),
    stage,
    targetPrice: example.targetPrice,
    targetSwingIndex: example.targetSwingIndex,
    invalidationPrice: example.invalidationPrice,
    targetIndex: example.targetSwingIndex,
  };
}

export interface Ict7LearnState {
  phase: Ict7LearnPhase;
  cursorIndex: number;
  exampleIndex: number;
  step: Ict7LearnStep | null;
  answer: Ict7Direction | null;
  playing: boolean;
}

/** A resumable lesson position, used when the chart bars refresh underneath Learn mode. */
export interface Ict7LearnSnapshot {
  exampleId: string | null;
  cursorIndex: number;
  phase: Ict7LearnPhase;
  step: Ict7LearnStep | null;
  answer: Ict7Direction | null;
}

export const ICT7_LEARN_PLAY_MS = 650;

export class Ict7LearnController {
  private phase: Ict7LearnPhase = 'ready';
  private cursorIndex = 0;
  private exampleIndex = 0;
  private step: Ict7LearnStep | null = null;
  private answer: Ict7Direction | null = null;
  private playing = false;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly bars: readonly Ict7Bar[],
    readonly examples: readonly Ict7LearnExample[],
    private readonly onChange: () => void,
  ) {
    this.cursorIndex = examples[0]?.startIndex ?? 0;
  }

  get state(): Ict7LearnState {
    return {
      phase: this.phase,
      cursorIndex: this.cursorIndex,
      exampleIndex: this.exampleIndex,
      step: this.step,
      answer: this.answer,
      playing: this.playing,
    };
  }

  get example(): Ict7LearnExample | undefined {
    return this.examples[this.exampleIndex];
  }

  get route(): Ict7Route | null {
    const example = this.example;
    return example ? ict7LearnRouteAt(example, this.cursorIndex) : null;
  }

  snapshot(): Ict7LearnSnapshot {
    return {
      exampleId: this.example?.id ?? null,
      cursorIndex: this.cursorIndex,
      phase: this.phase,
      step: this.step,
      answer: this.answer,
    };
  }

  /**
   * Restore a snapshot onto a freshly built example list (same bars, refreshed
   * by the live feed). Returns false when the example no longer exists, so the
   * caller can start the lesson from the beginning instead.
   */
  restore(snapshot: Ict7LearnSnapshot): boolean {
    if (!snapshot.exampleId) return false;
    const index = this.examples.findIndex((example) => example.id === snapshot.exampleId);
    const example = this.examples[index];
    if (index < 0 || !example) return false;
    this.pauseTimer();
    this.playing = false;
    this.exampleIndex = index;
    this.answer = snapshot.answer;
    this.step = snapshot.step;
    this.phase = snapshot.phase === 'finished' || snapshot.phase === 'revealing' ? 'step' : snapshot.phase;
    if (this.phase === 'step' && this.step === null) this.step = ict7LearnStepAt(example, snapshot.cursorIndex);
    this.cursorIndex = Math.max(example.startIndex, Math.min(example.endIndex, snapshot.cursorIndex));
    if (this.phase === 'outcome') this.cursorIndex = example.outcomeIndex;
    if (this.phase === 'step' && this.step === 3 && example.fvgReturnIndex !== undefined) {
      this.cursorIndex = example.fvgReturnIndex;
    }
    this.emit();
    return true;
  }

  get message(): string {
    const example = this.example;
    if (!example) return 'No completed ICT7 examples in the loaded history yet.';
    if (this.phase === 'step' && this.step) return ict7LearnStepSentence(example, this.step);
    if (this.phase === 'question') return 'Up or down? Choose before the next candles are revealed.';
    if (this.phase === 'outcome') {
      // The learner predicted the eventual direction: a target hit means price
      // went the route way; an invalidation hit means it went the other way.
      const actualDirection = example.outcome === 'target'
        ? example.direction
        : example.direction === 'bullish' ? 'bearish' : 'bullish';
      const picked = this.answer === actualDirection ? 'Correct — ' : 'Not quite — ';
      return example.outcome === 'target'
        ? `${picked}target was hit first at ${example.targetPrice}.`
        : `${picked}invalidation was hit first at ${example.invalidationPrice}.`;
    }
    if (this.phase === 'finished') return 'Learn mode finished. Start again to replay the examples.';
    if (this.phase === 'revealing') return 'Revealing the candles after your answer…';
    return 'Press Next or Play to reveal candles one at a time.';
  }

  start(): void {
    this.pauseTimer();
    this.exampleIndex = 0;
    this.answer = null;
    this.step = null;
    this.playing = false;
    this.phase = this.example ? 'ready' : 'finished';
    this.cursorIndex = this.example?.startIndex ?? 0;
    this.emit();
  }

  next(): void {
    if (!this.example) return;
    if (this.phase === 'question') {
      this.pauseTimer();
      this.playing = false;
      this.emit();
      return;
    }
    if (this.phase === 'outcome') {
      this.advanceExample();
      return;
    }
    if (this.phase === 'finished') {
      this.start();
      return;
    }
    this.pauseTimer();
    this.playing = false;
    if (this.phase === 'step' && this.step === 3) {
      this.phase = 'question';
      this.step = null;
      this.emit();
      return;
    }
    this.revealOne();
  }

  back(): void {
    if (!this.example) return;
    this.pauseTimer();
    this.playing = false;
    if (this.phase === 'outcome' || this.phase === 'question' || this.phase === 'revealing') {
      const example = this.example;
      this.phase = 'step';
      this.step = 3;
      this.cursorIndex = example.fvgReturnIndex ?? example.chochIndex;
      this.answer = null;
      this.emit();
      return;
    }
    if (this.cursorIndex <= this.example.startIndex) return;
    this.cursorIndex -= 1;
    this.step = ict7LearnStepAt(this.example, this.cursorIndex);
    this.phase = this.step ? 'step' : 'ready';
    this.emit();
  }

  play(): void {
    if (!this.example || this.phase === 'question' || this.phase === 'outcome' || this.phase === 'finished') return;
    if (this.playing) {
      this.pauseTimer();
      this.playing = false;
      this.emit();
      return;
    }
    if (this.phase === 'step' && this.step === 3) {
      this.phase = 'question';
      this.step = null;
      this.emit();
      return;
    }
    this.playing = true;
    this.timer = setInterval(() => {
      if (!this.playing) return;
      const shouldContinue = this.revealOne();
      if (!shouldContinue) this.pauseTimer();
    }, ICT7_LEARN_PLAY_MS);
    this.emit();
  }

  answerQuestion(direction: Ict7Direction): void {
    const example = this.example;
    if (!example || this.phase !== 'question') return;
    this.answer = direction;
    this.phase = 'revealing';
    this.step = null;
    this.emit();
    this.revealOne();
  }

  revealOutcomeStep(): void {
    const example = this.example;
    if (!example || this.phase !== 'revealing') return;
    this.revealOne();
  }

  private advanceExample(): void {
    this.exampleIndex += 1;
    this.answer = null;
    this.step = null;
    this.playing = false;
    const next = this.example;
    if (!next) {
      this.phase = 'finished';
      this.cursorIndex = this.bars.length - 1;
    } else {
      this.phase = 'ready';
      this.cursorIndex = next.startIndex;
    }
    this.emit();
  }

  private revealOne(): boolean {
    const example = this.example;
    if (!example) return false;
    if (this.cursorIndex >= example.endIndex) {
      this.finishOutcome();
      return false;
    }
    this.cursorIndex += 1;
    const step = ict7LearnStepAt(example, this.cursorIndex);
    if (step) {
      this.step = step;
      this.phase = 'step';
      this.pauseTimer();
      this.playing = false;
      this.emit();
      return false;
    }
    this.step = null;
    this.phase = this.phase === 'revealing' ? 'revealing' : 'ready';
    if (this.cursorIndex >= example.endIndex) {
      this.finishOutcome();
      return false;
    }
    this.emit();
    return true;
  }

  private finishOutcome(): void {
    const example = this.example;
    if (!example) return;
    this.cursorIndex = example.outcomeIndex;
    this.phase = 'outcome';
    this.step = null;
    this.pauseTimer();
    this.playing = false;
    this.emit();
  }

  private pauseTimer(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private emit(): void {
    this.onChange();
  }

  destroy(): void {
    this.pauseTimer();
    this.playing = false;
  }
}
