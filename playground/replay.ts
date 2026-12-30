import { registerIcon, registerWidgetAction, type WidgetContext } from '../src/plugin';
import type { ReplayState } from '../src/core/ReplayControl';

export const REPLAY_ACTION_ID = 'playground.replay';
const REPLAY_ICON_ID = 'playground.replay.icon';

const ICON = '<svg viewBox="0 0 16 16" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3.2 5.2A5.5 5.5 0 1 1 2.5 8"/><path d="M1.5 2.8v3.5H5"/><path d="M8 4.7v3.6l2.3 1.4"/></svg>';

const CSS = `
.vela-replay-popover {
    position: fixed;
    z-index: 10000;
    width: min(340px, calc(100vw - 24px));
    box-sizing: border-box;
    padding: 14px;
    color: var(--vela-fg, #e8edf5);
    background: var(--vela-surface-overlay, #171b24);
    border: 1px solid var(--vela-border-soft, #353b47);
    border-radius: var(--vela-radius-md, 9px);
    box-shadow: 0 12px 36px rgb(0 0 0 / 42%);
    font: 13px/1.45 var(--vela-font-family, system-ui, sans-serif);
}
.vela-replay-popover * { box-sizing: border-box; }
.vela-replay-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
.vela-replay-head strong { font-size: 14px; }
.vela-replay-close, .vela-replay-popover button {
    color: inherit; background: var(--vela-surface, #202530); border: 1px solid var(--vela-border-soft, #353b47);
    border-radius: 6px; min-height: 32px; padding: 5px 9px; cursor: pointer; font: inherit;
}
.vela-replay-close { width: 30px; min-height: 28px; padding: 0; font-size: 18px; }
.vela-replay-popover button:hover:not(:disabled) { border-color: var(--vela-accent, #6aa9ff); }
.vela-replay-popover button:disabled { opacity: .45; cursor: default; }
.vela-replay-fields { display: grid; grid-template-columns: 1.5fr 1fr; gap: 10px; }
.vela-replay-fields label { display: grid; gap: 5px; color: var(--vela-fg-muted, #a7afbd); font-size: 11px; }
.vela-replay-fields input, .vela-replay-fields select {
    width: 100%; min-width: 0; height: 34px; padding: 5px 7px; color: var(--vela-fg, #e8edf5);
    background: var(--vela-surface, #202530); border: 1px solid var(--vela-border-soft, #353b47);
    border-radius: 5px; font: inherit; color-scheme: dark;
}
.vela-replay-start { width: 100%; margin-top: 10px; background: var(--vela-accent, #6aa9ff) !important; color: #10151d !important; font-weight: 650 !important; }
.vela-replay-divider { height: 1px; margin: 12px 0; background: var(--vela-border-soft, #353b47); }
.vela-replay-transport { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
.vela-replay-status { min-height: 34px; margin: 10px 0 0; color: var(--vela-fg-muted, #a7afbd); font-size: 11px; }
.vela-replay-status[data-kind="error"] { color: var(--vela-danger, #ff6a72); }
`;

/** Convert a local date/time input to a replay start and the following local midnight. */
export function parseReplayDateTime(value: string): { from: number; dayEnd: number } | null {
    if (!value) return null;
    const from = new Date(value);
    if (!Number.isFinite(from.getTime())) return null;
    const midnight = new Date(from);
    midnight.setHours(0, 0, 0, 0);
    const nextMidnight = new Date(midnight);
    nextMidnight.setDate(nextMidnight.getDate() + 1);
    return { from: from.getTime(), dayEnd: nextMidnight.getTime() };
}

/** A replay day is complete when its next candle is outside the selected local calendar day. */
export function replayDayIsComplete(nextTime: number | null, dayEnd: number): boolean {
    return nextTime == null || nextTime >= dayEnd;
}

function localInputValue(time: number): string {
    const date = new Date(time);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function startOfLocalDay(time: number): number {
    const date = new Date(time);
    date.setHours(0, 0, 0, 0);
    return date.getTime();
}

function timeframeOption(timeframe: string): string {
    return timeframe === '60' || timeframe === '30' || timeframe === '15' ? timeframe : '30';
}

function formatTime(time: number | null): string {
    return time == null ? '—' : new Date(time).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

let closeOpenPopover: (() => void) | null = null;

/** Register Replay as a general chart toolbar feature, independent of ICT layers. */
export function registerReplayAction(): () => void {
    registerIcon(REPLAY_ICON_ID, ICON);
    return registerWidgetAction({
        id: REPLAY_ACTION_ID,
        target: 'topbar',
        label: 'Replay',
        icon: REPLAY_ICON_ID,
        run: (ctx) => openReplayMenu(ctx),
    });
}

function openReplayMenu(ctx: WidgetContext): void {
    if (closeOpenPopover) {
        closeOpenPopover();
        return;
    }

    const chart = ctx.chart;
    const doc = ctx.host.ownerDocument;
    const trigger = ctx.host.querySelector<HTMLElement>(`[data-action-id="${REPLAY_ACTION_ID}"]`);
    const popover = doc.createElement('section');
    popover.className = 'vela-replay-popover';
    popover.setAttribute('role', 'dialog');
    popover.setAttribute('aria-label', 'Chart replay');
    popover.innerHTML = `
        <div class="vela-replay-head"><strong>Replay</strong><button class="vela-replay-close" type="button" aria-label="Close Replay">×</button></div>
        <div class="vela-replay-fields">
            <label>Replay from<input data-role="replay-date" type="datetime-local" step="60"></label>
            <label>Timeframe<select data-role="replay-timeframe"><option value="60">1 hour</option><option value="30">30 minutes</option><option value="15">15 minutes</option></select></label>
        </div>
        <button class="vela-replay-start" data-role="replay-start" type="button">Start this day</button>
        <div class="vela-replay-divider"></div>
        <div class="vela-replay-transport" role="group" aria-label="Replay controls">
            <button data-action="back" type="button" title="Back one candle">Back</button>
            <button data-action="next" type="button" title="Next candle">Next</button>
            <button data-action="play" type="button">Play</button>
            <button data-action="stop" type="button">Stop</button>
        </div>
        <p class="vela-replay-status" data-role="replay-status" role="status" aria-live="polite">Choose a date and start. Replay affects the selected chart only.</p>
    `;
    const style = doc.createElement('style');
    style.textContent = CSS;
    ctx.host.append(style, popover);

    const dateInput = popover.querySelector<HTMLInputElement>('[data-role="replay-date"]')!;
    const timeframeSelect = popover.querySelector<HTMLSelectElement>('[data-role="replay-timeframe"]')!;
    const status = popover.querySelector<HTMLElement>('[data-role="replay-status"]')!;
    const backButton = popover.querySelector<HTMLButtonElement>('[data-action="back"]')!;
    const nextButton = popover.querySelector<HTMLButtonElement>('[data-action="next"]')!;
    const playButton = popover.querySelector<HTMLButtonElement>('[data-action="play"]')!;
    const stopButton = popover.querySelector<HTMLButtonElement>('[data-action="stop"]')!;
    const bounds = chart.replay.bounds;
    dateInput.value = localInputValue(startOfLocalDay(bounds?.last ?? Date.now()));
    timeframeSelect.value = timeframeOption(ctx.timeframe);

    const place = (): void => {
        const rect = trigger?.getBoundingClientRect();
        if (!rect) return;
        const width = Math.min(340, window.innerWidth - 24);
        popover.style.left = `${Math.max(12, Math.min(rect.left, window.innerWidth - width - 12))}px`;
        popover.style.top = `${Math.max(8, rect.bottom + 7)}px`;
    };
    place();

    let disposed = false;
    let replayDayEnd: number | null = null;
    const updateControls = (): void => {
        const state = chart.replay.state;
        backButton.disabled = !state.active || state.cursorTime == null;
        nextButton.disabled = !state.active || state.nextTime == null || (replayDayEnd != null && replayDayIsComplete(state.nextTime, replayDayEnd));
        playButton.disabled = !state.active || state.nextTime == null;
        playButton.textContent = state.playing ? 'Pause' : 'Play';
        stopButton.disabled = !state.active;
    };
    const setStatus = (message: string, kind: 'info' | 'error' = 'info'): void => {
        status.textContent = message;
        status.dataset.kind = kind;
    };
    const offStep = chart.on('replay:step', (event) => {
        const state = chart.replay.state;
        if (replayDayEnd != null && replayDayIsComplete(state.nextTime, replayDayEnd)) {
            chart.replay.pause();
            setStatus(`End of selected day · last candle ${formatTime(event.cursorTime)}`);
        }
        updateControls();
    });
    const offStart = chart.on('replay:start', () => updateControls());
    const offPlay = chart.on('replay:play', () => updateControls());
    const offPause = chart.on('replay:pause', () => updateControls());
    const offEnd = chart.on('replay:end', ({ reason }) => {
        setStatus(reason === 'stopped' ? 'Replay stopped.' : 'Replay finished.');
        updateControls();
    });

    const close = (): void => {
        if (disposed) return;
        disposed = true;
        if (chart.replay.state.playing) chart.replay.pause();
        offStep(); offStart(); offPlay(); offPause(); offEnd();
        doc.removeEventListener('pointerdown', onOutside, true);
        doc.removeEventListener('keydown', onKeyDown, true);
        window.removeEventListener('resize', place);
        popover.remove();
        style.remove();
        closeOpenPopover = null;
    };
    const onOutside = (event: Event): void => {
        const target = event.target;
        if (target instanceof Node && (popover.contains(target) || trigger?.contains(target))) return;
        close();
    };
    const onKeyDown = (event: KeyboardEvent): void => {
        if (event.key === 'Escape') close();
    };
    closeOpenPopover = close;
    doc.addEventListener('pointerdown', onOutside, true);
    doc.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', place);

    popover.querySelector<HTMLButtonElement>('.vela-replay-close')!.addEventListener('click', close);
    popover.querySelector<HTMLButtonElement>('[data-role="replay-start"]')!.addEventListener('click', () => {
        void startReplay();
    });
    backButton.addEventListener('click', () => {
        const state = chart.replay.state;
        if (!state.active || state.cursorTime == null) return;
        chart.replay.pause();
        replayDayEnd = replayDayEnd ?? parseReplayDateTime(dateInput.value)?.dayEnd ?? null;
        void chart.replay.start({ from: state.cursorTime - 1 }).then(() => {
            setStatus(`Paused at ${formatTime(chart.replay.state.cursorTime)}.`);
            updateControls();
        });
    });
    nextButton.addEventListener('click', () => {
        const state = chart.replay.state;
        if (!state.active || state.nextTime == null) return;
        replayDayEnd = replayDayEnd ?? parseReplayDateTime(dateInput.value)?.dayEnd ?? null;
        if (replayDayEnd != null && replayDayIsComplete(state.nextTime, replayDayEnd)) {
            setStatus('End of selected day. Choose another day to continue.');
            updateControls();
            return;
        }
        chart.replay.step();
        updateControls();
    });
    playButton.addEventListener('click', () => {
        const state = chart.replay.state;
        if (state.playing) {
            chart.replay.pause();
            setStatus(`Paused at ${formatTime(state.cursorTime)}.`);
            return;
        }
        if (!state.active || state.nextTime == null) return;
        replayDayEnd = replayDayEnd ?? parseReplayDateTime(dateInput.value)?.dayEnd ?? null;
        if (replayDayEnd != null && replayDayIsComplete(state.nextTime, replayDayEnd)) {
            setStatus('End of selected day. Choose another day to continue.');
            updateControls();
            return;
        }
        chart.replay.play(900);
        setStatus('Playing through the selected day…');
    });
    stopButton.addEventListener('click', () => {
        chart.replay.stop();
        replayDayEnd = null;
        setStatus('Replay stopped.');
        updateControls();
    });

    async function startReplay(): Promise<void> {
        const range = parseReplayDateTime(dateInput.value);
        if (!range) {
            setStatus('Choose a valid date and time.', 'error');
            return;
        }
        const timeframe = timeframeSelect.value;
        if (ctx.chart !== chart) {
            setStatus('The selected chart changed. Close Replay and reopen it on the chart to replay.', 'error');
            return;
        }
        setStatus('Preparing the chart and loading history…');
        try {
            if (chart.market.timeframe !== timeframe) {
                const marketChanged = new Promise<void>((resolve, reject) => {
                    const timeout = window.setTimeout(() => {
                        unsubscribe();
                        reject(new Error('Timed out while changing timeframe.'));
                    }, 30_000);
                    const unsubscribe = chart.on('market:changed', (market) => {
                        if (market.timeframe !== timeframe) return;
                        window.clearTimeout(timeout);
                        unsubscribe();
                        resolve();
                    });
                    ctx.setTimeframe(timeframe);
                });
                await marketChanged;
            }
            replayDayEnd = range.dayEnd;
            await chart.replay.start({ from: range.from });
            if (disposed) return;
            const state: ReplayState = chart.replay.state;
            setStatus(`Paused at ${formatTime(state.cursorTime)} · replay will stop at the end of this day.`);
            updateControls();
        } catch (error) {
            setStatus(error instanceof Error ? error.message : 'Could not start replay.', 'error');
        }
    }

    updateControls();
}
