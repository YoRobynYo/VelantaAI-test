import { describe, expect, it } from 'vitest';
import type { Ict7Bar } from '../playground/ict/ict7-analysis';
import {
  findIct7LearnExamples,
  Ict7LearnController,
  parseIct7LearnScore,
  recordIct7LearnAnswer,
} from '../playground/ict/ict7-learn';

function path(closes: number[], overrides: Record<number, Partial<Ict7Bar>> = {}): Ict7Bar[] {
  return closes.map((close, i) => ({
    time: i * 60_000,
    open: close,
    high: close + 1,
    low: close - 1,
    close,
    ...overrides[i],
  }));
}

function run(start: number, steps: Array<[number, number]>): number[] {
  const closes = [start];
  let value = start;
  for (const [step, count] of steps) {
    for (let i = 0; i < count; i += 1) { value += step; closes.push(value); }
  }
  return closes;
}

function bearishRoute(extra: Ict7Bar[] = []): Ict7Bar[] {
  return [
    ...path(run(100, [[-2, 8], [3, 8], [-3, 3], [3, 8], [-4, 4], [5, 3], [-4, 8], [6, 1], [-3, 2]]), {
      34: { high: 127, low: 120, close: 122, open: 122 },
      35: { high: 125, low: 112, close: 114, open: 114 },
    }),
    ...extra,
  ];
}

function bearishWithFvgReturnAndTarget(): Ict7Bar[] {
  return bearishRoute([
    { time: 46 * 60_000, open: 118, high: 121, low: 116, close: 118 },
    { time: 47 * 60_000, open: 100, high: 101, low: 82, close: 90 },
  ]);
}

function bearishWithFvgReturnAndInvalidation(): Ict7Bar[] {
  return bearishRoute([
    { time: 46 * 60_000, open: 118, high: 121, low: 116, close: 118 },
    { time: 47 * 60_000, open: 120, high: 130, low: 119, close: 129 },
  ]);
}

describe('ICT7 Learn examples', () => {
  it('finds a completed target example with all three teaching steps', () => {
    const bars = bearishWithFvgReturnAndTarget();
    const examples = findIct7LearnExamples(bars);

    expect(examples).toHaveLength(1);
    expect(examples[0]).toMatchObject({
      direction: 'bearish',
      sweepIndex: 34,
      chochIndex: 39,
      fvgReturnIndex: 46,
      targetPrice: 98,
      invalidationPrice: 127,
      outcome: 'target',
      outcomeIndex: 47,
    });
  });

  it('keeps failed examples instead of balancing them away', () => {
    const bars = bearishWithFvgReturnAndInvalidation();
    const examples = findIct7LearnExamples(bars);

    expect(examples).toHaveLength(1);
    expect(examples[0]?.outcome).toBe('invalidation');
    expect(examples[0]?.outcomeIndex).toBe(47);
  });
});

describe('ICT7 Learn controller', () => {
  it('pauses on sweep, CHoCH and FVG return, then asks before revealing the outcome', () => {
    const bars = bearishWithFvgReturnAndTarget();
    const examples = findIct7LearnExamples(bars);
    const controller = new Ict7LearnController(bars, examples, () => {});

    controller.start();
    for (let guard = 0; guard < 100 && controller.state.cursorIndex < 34; guard += 1) controller.next();
    expect(controller.state).toMatchObject({ phase: 'step', step: 1, cursorIndex: 34 });
    expect(controller.message).toContain('Step 1 — Sweep');

    controller.next();
    for (let guard = 0; guard < 100 && controller.state.cursorIndex < 39; guard += 1) controller.next();
    expect(controller.state).toMatchObject({ phase: 'step', step: 2, cursorIndex: 39 });
    expect(controller.message).toContain('Step 2 — CHoCH');

    controller.next();
    for (let guard = 0; guard < 100 && controller.state.cursorIndex < 46; guard += 1) controller.next();
    expect(controller.state).toMatchObject({ phase: 'step', step: 3, cursorIndex: 46 });
    expect(controller.message).toContain('Step 3 — Return to FVG');

    controller.next();
    expect(controller.state.phase).toBe('question');
    expect(controller.message).toContain('Up or down?');

    controller.next();
    expect(controller.state.cursorIndex).toBe(46);

    controller.answerQuestion('bearish');
    expect(controller.state).toMatchObject({ phase: 'outcome', cursorIndex: 47 });
    expect(controller.message).toContain('target was hit first');
    expect(controller.message).toContain('Correct');
  });

  it('scores a failed example by the actual direction price went', () => {
    const bars = bearishWithFvgReturnAndInvalidation();
    const examples = findIct7LearnExamples(bars);
    const controller = new Ict7LearnController(bars, examples, () => {});

    controller.start();
    for (let guard = 0; guard < 100 && controller.state.cursorIndex < 46; guard += 1) controller.next();
    controller.next();
    expect(controller.state.phase).toBe('question');

    // Bearish route, but invalidation wins, so price actually went up.
    controller.answerQuestion('bullish');
    expect(controller.state.phase).toBe('outcome');
    expect(controller.message).toContain('invalidation was hit first');
    expect(controller.message).toContain('Correct');
  });

  it('restores a snapshot onto a refreshed example list', () => {
    const bars = bearishWithFvgReturnAndTarget();
    const examples = findIct7LearnExamples(bars);
    const first = new Ict7LearnController(bars, examples, () => {});

    first.start();
    for (let guard = 0; guard < 100 && first.state.cursorIndex < 39; guard += 1) first.next();
    const snapshot = first.snapshot();

    const second = new Ict7LearnController(bars, examples, () => {});
    expect(second.restore(snapshot)).toBe(true);
    expect(second.state).toMatchObject({ phase: 'step', step: 2, cursorIndex: 39 });
    expect(second.restore({ ...snapshot, exampleId: 'missing' })).toBe(false);
  });

  it('records correct and incorrect answers in the score helpers', () => {
    const empty = parseIct7LearnScore(null);
    const afterCorrect = recordIct7LearnAnswer(empty, true);
    const afterWrong = recordIct7LearnAnswer(afterCorrect, false);

    expect(afterCorrect).toEqual({ answered: 1, correct: 1, currentStreak: 1, bestStreak: 1 });
    expect(afterWrong).toEqual({ answered: 2, correct: 1, currentStreak: 0, bestStreak: 1 });
    expect(parseIct7LearnScore('{"answered":3,"correct":9,"currentStreak":2,"bestStreak":1}'))
      .toEqual({ answered: 3, correct: 3, currentStreak: 2, bestStreak: 2 });
  });
});
