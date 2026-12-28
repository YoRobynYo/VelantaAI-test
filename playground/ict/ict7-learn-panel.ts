import { registerIcon, registerSidePanel } from '../../src/plugin';
import type { SidePanelHandle, WidgetContext } from '../../src/widget/contributions';
import type { Ict7Bar } from './ict7-analysis';
import {
  findIct7LearnExamples,
  ICT7_LEARN_SCORE_KEY,
  Ict7LearnController,
  parseIct7LearnScore,
  recordIct7LearnAnswer,
  type Ict7LearnScore,
} from './ict7-learn';

export const ICT7_LEARN_PANEL_ID = 'playground.ict7.learn';
const ICT7_LEARN_ICON_ID = 'playground.ict7.learn.icon';
const ICT7_LEARN_ICON =
  '<svg viewBox="0 0 16 16" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2.5 2.5 5v8.5L8 16l5.5-2.5V5L8 2.5Z"/><path d="M2.5 5 8 7.5 13.5 5M8 7.5v8.5"/></svg>';

const CSS = `
.vela-ict7-learn { box-sizing: border-box; display: flex; flex-direction: column; gap: 12px; min-height: 100%; padding: 12px; color: var(--vela-fg, #d1d4dc); font: 12px/1.45 var(--vela-font-family, Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif); }
.vela-ict7-learn *, .vela-ict7-learn *::before, .vela-ict7-learn *::after { box-sizing: border-box; }
.vela-ict7-learn .ict7-learn-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.vela-ict7-learn .ict7-learn-pill { border: 1px solid var(--vela-border-soft, #303642); border-radius: 999px; color: var(--vela-fg-muted, #8b929e); font-size: 10px; font-weight: 700; letter-spacing: .08em; padding: 2px 8px; text-transform: uppercase; }
.vela-ict7-learn .ict7-learn-card { display: grid; gap: 8px; padding: 10px; border: 1px solid var(--vela-border-soft, #303642); border-radius: 8px; background: var(--vela-surface-overlay, #1e222d); }
.vela-ict7-learn .ict7-learn-message { min-height: 44px; margin: 0; color: var(--vela-fg, #d1d4dc); font-size: 12px; }
.vela-ict7-learn .ict7-learn-muted { color: var(--vela-fg-muted, #8b929e); font-size: 11px; }
.vela-ict7-learn .ict7-learn-controls { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 7px; }
.vela-ict7-learn .ict7-learn-answer { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; }
.vela-ict7-learn button { min-height: 38px; border: 1px solid var(--vela-border-soft, #303642); border-radius: 6px; background: transparent; color: var(--vela-fg, #d1d4dc); cursor: pointer; font: inherit; font-weight: 700; padding: 0 9px; }
.vela-ict7-learn button:hover:not(:disabled) { border-color: var(--vela-accent, #2962ff); }
.vela-ict7-learn button:disabled { cursor: not-allowed; opacity: .45; }
.vela-ict7-learn .ict7-learn-up { color: #20b99a; }
.vela-ict7-learn .ict7-learn-down { color: var(--vela-danger, #f23645); }
.vela-ict7-learn .ict7-learn-score { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
.vela-ict7-learn .ict7-learn-score div { display: grid; gap: 2px; padding: 8px; border: 1px solid var(--vela-border-soft, #303642); border-radius: 7px; background: var(--vela-surface-overlay, #1e222d); }
.vela-ict7-learn .ict7-learn-score span { color: var(--vela-fg-muted, #8b929e); font-size: 10px; }
.vela-ict7-learn .ict7-learn-score strong { font: 600 13px ui-monospace, SFMono-Regular, Menlo, monospace; }
.vela-ict7-learn .ict7-learn-reset { min-height: 30px; border-color: transparent; color: var(--vela-fg-muted, #8b929e); font-size: 11px; font-weight: 600; text-decoration: underline; }
`;

export interface Ict7LearnPanelState {
  active: boolean;
  bars: readonly Ict7Bar[];
  maxSweepAgeCandles: number;
}

interface MountedPanel {
  ctx: WidgetContext;
  body: HTMLElement;
  controller: Ict7LearnController | null;
  controllerKey: string | null;
  score: Ict7LearnScore;
  scoredExampleId: string | null;
  state: Ict7LearnPanelState;
  elements: {
    message: HTMLElement;
    progress: HTMLElement;
    scoreAnswered: HTMLElement;
    scoreCorrect: HTMLElement;
    scoreStreak: HTMLElement;
    scoreBest: HTMLElement;
    back: HTMLButtonElement;
    next: HTMLButtonElement;
    play: HTMLButtonElement;
    up: HTMLButtonElement;
    down: HTMLButtonElement;
    restart: HTMLButtonElement;
    resetScore: HTMLButtonElement;
  };
}

const mountedPanels = new Set<MountedPanel>();

function storageFor(body: HTMLElement): Storage | null {
  try {
    return body.ownerDocument.defaultView?.localStorage ?? null;
  } catch {
    return null;
  }
}

function loadScore(body: HTMLElement): Ict7LearnScore {
  return parseIct7LearnScore(storageFor(body)?.getItem(ICT7_LEARN_SCORE_KEY));
}

function saveScore(panel: MountedPanel): void {
  try {
    storageFor(panel.body)?.setItem(ICT7_LEARN_SCORE_KEY, JSON.stringify(panel.score));
  } catch {
    // A blocked localStorage should never break the lesson.
  }
}

function formatTime(time: number): string {
  return new Date(time).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function barsKey(bars: readonly Ict7Bar[], maxSweepAgeCandles: number): string {
  const first = bars[0];
  const last = bars[bars.length - 1];
  return `${maxSweepAgeCandles}|${bars.length}|${first?.time ?? ''}|${last?.time ?? ''}|${last?.close ?? ''}`;
}

function renderPanel(panel: MountedPanel): void {
  const { controller, elements } = panel;
  const state = controller?.state;
  const example = controller?.example;
  elements.message.textContent = controller?.message ?? 'Open ICT 7 Learn mode to start.';
  elements.progress.textContent = example && state
    ? `Example ${state.exampleIndex + 1} of ${controller?.examples.length ?? 0} · candle ${state.cursorIndex + 1}`
    : 'No examples loaded';
  elements.scoreAnswered.textContent = String(panel.score.answered);
  elements.scoreCorrect.textContent = String(panel.score.correct);
  elements.scoreStreak.textContent = String(panel.score.currentStreak);
  elements.scoreBest.textContent = String(panel.score.bestStreak);

  const asking = state?.phase === 'question';
  const finished = state?.phase === 'finished' || !example;
  elements.back.disabled = !controller || !example || (state?.cursorIndex === example?.startIndex && state.phase === 'ready');
  elements.next.disabled = !controller || asking;
  elements.next.textContent = state?.phase === 'outcome' ? 'Next example' : 'Next';
  elements.play.disabled = !controller || asking || state?.phase === 'outcome' || finished;
  elements.play.textContent = state?.playing ? 'Pause' : 'Play';
  elements.up.disabled = !asking;
  elements.down.disabled = !asking;
  elements.restart.disabled = !controller;
  elements.resetScore.disabled = false;
}

function ensureController(panel: MountedPanel): void {
  if (!panel.state.active) {
    panel.controller?.destroy();
    panel.controller = null;
    panel.controllerKey = null;
    return;
  }
  const key = barsKey(panel.state.bars, panel.state.maxSweepAgeCandles);
  if (panel.controller && panel.controllerKey === key) return;
  const bars = panel.state.bars;
  const examples = findIct7LearnExamples(bars, {
    maxSweepAgeCandles: panel.state.maxSweepAgeCandles,
  });
  const previous = panel.controller;
  const snapshot = previous?.snapshot() ?? null;
  previous?.destroy();
  panel.controllerKey = key;
  panel.controller = new Ict7LearnController(bars, examples, () => {
    maybeScore(panel);
    renderPanel(panel);
    notifyIct7LearnChanged();
  });
  const restored = snapshot ? panel.controller.restore(snapshot) : false;
  if (!restored) panel.controller.start();
  maybeScore(panel);
  renderPanel(panel);
  notifyIct7LearnChanged();
}

function maybeScore(panel: MountedPanel): void {
  const controller = panel.controller;
  const example = controller?.example;
  if (!controller || !example || controller.state.phase !== 'outcome' || !controller.state.answer) return;
  if (panel.scoredExampleId === example.id) return;
  panel.scoredExampleId = example.id;
  // The learner predicts the eventual direction: target hit = route direction,
  // invalidation hit = opposite direction.
  const actualDirection = example.outcome === 'target'
    ? example.direction
    : example.direction === 'bullish' ? 'bearish' : 'bullish';
  panel.score = recordIct7LearnAnswer(panel.score, controller.state.answer === actualDirection);
  saveScore(panel);
}

const changeListeners = new Set<() => void>();

function notifyIct7LearnChanged(): void {
  for (const listener of changeListeners) listener();
}

export function onIct7LearnChanged(listener: () => void): () => void {
  changeListeners.add(listener);
  return () => changeListeners.delete(listener);
}

export function getIct7LearnController(): Ict7LearnController | null {
  for (const panel of mountedPanels) {
    if (panel.state.active && panel.controller) return panel.controller;
  }
  return null;
}

export function setIct7LearnPanelState(state: Ict7LearnPanelState): void {
  for (const panel of mountedPanels) {
    const wasActive = panel.state.active;
    panel.state = state;
    if (state.active && !wasActive) ensureController(panel);
    if (!state.active && wasActive) {
      panel.controller?.destroy();
      panel.controller = null;
      renderPanel(panel);
      notifyIct7LearnChanged();
    }
    if (state.active && wasActive) {
      // Bars or the sweep-age setting changed while Learn mode was already on.
      ensureController(panel);
    }
  }
}

export function registerIct7LearnPanel(): () => void {
  registerIcon(ICT7_LEARN_ICON_ID, ICT7_LEARN_ICON);
  return registerSidePanel({
    id: ICT7_LEARN_PANEL_ID,
    title: 'ICT 7 Learn',
    icon: ICT7_LEARN_ICON_ID,
    order: 20,
    width: 340,
    minWidth: 300,
    maxWidth: 460,
    resizable: true,
    placement: 'column',
    mount(ctx: WidgetContext, body: HTMLElement): SidePanelHandle {
      const doc = body.ownerDocument;
      const style = doc.createElement('style');
      style.textContent = CSS;
      const panelEl = doc.createElement('section');
      panelEl.className = 'vela-ict7-learn';
      panelEl.setAttribute('aria-label', 'ICT 7 Learn mode');
      panelEl.innerHTML = `
        <div class="ict7-learn-row"><strong>ICT 7 Learn</strong><span class="ict7-learn-pill">No orders</span></div>
        <div class="ict7-learn-card">
          <div class="ict7-learn-row"><span class="ict7-learn-muted" data-role="progress">No examples loaded</span><span class="ict7-learn-muted">Test scenario, not a prediction</span></div>
          <p class="ict7-learn-message" data-role="message" role="status" aria-live="polite">Open ICT 7 Learn mode to start.</p>
        </div>
        <div class="ict7-learn-controls" role="group" aria-label="Learn replay controls">
          <button type="button" data-role="back">Back</button>
          <button type="button" data-role="next">Next</button>
          <button type="button" data-role="play">Play</button>
        </div>
        <div class="ict7-learn-card">
          <strong>Up or down?</strong>
          <span class="ict7-learn-muted">Answer after step 3, before the outcome candles are revealed.</span>
          <div class="ict7-learn-answer">
            <button type="button" class="ict7-learn-up" data-role="up">Up</button>
            <button type="button" class="ict7-learn-down" data-role="down">Down</button>
          </div>
        </div>
        <div class="ict7-learn-score" aria-label="ICT 7 Learn score">
          <div><span>Answered</span><strong data-role="score-answered">0</strong></div>
          <div><span>Correct</span><strong data-role="score-correct">0</strong></div>
          <div><span>Streak</span><strong data-role="score-streak">0</strong></div>
          <div><span>Best</span><strong data-role="score-best">0</strong></div>
        </div>
        <div class="ict7-learn-row">
          <button type="button" data-role="restart">Restart examples</button>
          <button type="button" class="ict7-learn-reset" data-role="reset-score">Reset score</button>
        </div>
        <p class="ict7-learn-muted">Learn mode only replays past candles. It places no real or paper orders.</p>
      `;
      body.replaceChildren(style, panelEl);

      const query = <T extends HTMLElement>(selector: string): T => {
        const element = panelEl.querySelector<T>(selector);
        if (!element) throw new Error(`ICT7 Learn panel is missing ${selector}`);
        return element;
      };

      const panel: MountedPanel = {
        ctx,
        body,
        controller: null,
        score: loadScore(body),
        scoredExampleId: null,
        state: { active: false, bars: [], maxSweepAgeCandles: 30 },
        elements: {
          message: query('[data-role="message"]'),
          progress: query('[data-role="progress"]'),
          scoreAnswered: query('[data-role="score-answered"]'),
          scoreCorrect: query('[data-role="score-correct"]'),
          scoreStreak: query('[data-role="score-streak"]'),
          scoreBest: query('[data-role="score-best"]'),
          back: query<HTMLButtonElement>('[data-role="back"]'),
          next: query<HTMLButtonElement>('[data-role="next"]'),
          play: query<HTMLButtonElement>('[data-role="play"]'),
          up: query<HTMLButtonElement>('[data-role="up"]'),
          down: query<HTMLButtonElement>('[data-role="down"]'),
          restart: query<HTMLButtonElement>('[data-role="restart"]'),
          resetScore: query<HTMLButtonElement>('[data-role="reset-score"]'),
        },
      };

      panel.elements.back.onclick = () => panel.controller?.back();
      panel.elements.next.onclick = () => panel.controller?.next();
      panel.elements.play.onclick = () => panel.controller?.play();
      panel.elements.up.onclick = () => panel.controller?.answerQuestion('bullish');
      panel.elements.down.onclick = () => panel.controller?.answerQuestion('bearish');
      panel.elements.restart.onclick = () => {
        panel.scoredExampleId = null;
        panel.controller?.start();
      };
      panel.elements.resetScore.onclick = () => {
        panel.score = { answered: 0, correct: 0, currentStreak: 0, bestStreak: 0 };
        panel.scoredExampleId = null;
        saveScore(panel);
        renderPanel(panel);
      };

      mountedPanels.add(panel);
      renderPanel(panel);
      return {
        destroy() {
          panel.controller?.destroy();
          mountedPanels.delete(panel);
        },
      };
    },
  });
}

export function ict7LearnTimeLabel(bars: readonly Ict7Bar[], index: number): string {
  const bar = bars[index];
  return bar ? formatTime(bar.time) : '';
}
