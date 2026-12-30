import { registerIcon, registerWidgetAction, type WidgetContext } from '../src/plugin';
import type { ReplayState } from '../src/core/ReplayControl';

export const REPLAY_ACTION_ID = 'playground.replay';
const REPLAY_ICON_ID = 'playground.replay.icon';

const ICON = '<svg viewBox="0 0 16 16" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3.2 5.2A5.5 5.5 0 1 1 2.5 8"/><path d="M1.5 2.8v3.5H5"/><path d="M8 4.7v3.6l2.3 1.4"/></svg>';
const PIN_ICON = '<svg viewBox="0 0 16 16" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="m5 2 6 0-1 4 2 2v1H4V8l2-2-1-4Z"/><path d="m8 9 0 5"/></svg>';
const CLOSE_ICON = '<svg viewBox="0 0 16 16" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="m4 4 8 8M12 4l-8 8"/></svg>';
const CALENDAR_ICON = '<svg viewBox="0 0 16 16" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3.5" width="12" height="11" rx="1.5"/><path d="M5 2v3M11 2v3M2 6.5h12"/></svg>';
const REPLAY_CROSSHAIR_OVERRIDE = {
    vertical: true,
    horizontal: false,
    color: '#2f81ff',
    width: 2,
    style: 'solid',
    opacity: 1,
    shadeRight: { color: '#111722', opacity: 1 },
};

const CSS = `
.vela-replay-hint {
    position: fixed; z-index: 10001; left: 50%; bottom: 142px; transform: translateX(-50%);
    max-width: calc(100vw - 28px); padding: 9px 14px; border: 1px solid var(--vela-border-soft, #3a404b);
    border-radius: 9px; color: var(--vela-fg, #e8edf5); background: var(--vela-surface-overlay, #171b24);
    box-shadow: 0 8px 26px rgb(0 0 0 / 36%); font: 13px/1.4 var(--vela-font-family, system-ui, sans-serif);
    text-align: center; pointer-events: none;
}
.vela-replay-bar {
    position: fixed; z-index: 10000; left: 50%; bottom: 78px; transform: translateX(-50%);
    display: flex; align-items: center; gap: 5px; max-width: calc(100vw - 24px); min-height: 54px;
    padding: 6px 8px; color: var(--vela-fg, #e8edf5); background: var(--vela-surface-overlay, #171b24);
    border: 1px solid var(--vela-border-soft, #353b47); border-radius: 12px; box-shadow: 0 10px 34px rgb(0 0 0 / 44%);
    font: 13px/1.35 var(--vela-font-family, system-ui, sans-serif);
}
.vela-replay-bar * { box-sizing: border-box; }
.vela-replay-bar button, .vela-replay-bar select {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-width: 34px; height: 36px;
    padding: 0 9px; color: inherit; background: transparent; border: 1px solid transparent; border-radius: 7px;
    font: inherit; white-space: nowrap; cursor: pointer;
}
.vela-replay-bar button:hover:not(:disabled), .vela-replay-bar select:hover { background: var(--vela-surface, #202530); border-color: var(--vela-border-soft, #353b47); }
.vela-replay-bar button:disabled { opacity: .38; cursor: default; }
.vela-replay-bar button svg { width: 16px; height: 16px; flex: none; }
.vela-replay-bar .vela-replay-start { padding: 0 12px; color: #111722; background: #e8edf5; font-weight: 650; }
.vela-replay-bar .vela-replay-start:hover:not(:disabled) { background: #fff; }
.vela-replay-bar .vela-replay-primary { color: var(--vela-accent, #77aaff); }
.vela-replay-bar select { appearance: auto; min-width: 66px; padding: 0 5px; background: var(--vela-surface, #202530); border-color: var(--vela-border-soft, #353b47); color-scheme: dark; }
.vela-replay-separator { align-self: stretch; width: 1px; margin: 3px 2px; background: var(--vela-border-soft, #353b47); }
.vela-replay-speed { min-width: 62px !important; }
.vela-replay-timeframe { min-width: 66px !important; }
.vela-replay-date-popover {
    position: fixed; z-index: 10002; left: 50%; bottom: 140px; transform: translateX(90px); display: grid; gap: 8px;
    width: 220px; padding: 12px; color: var(--vela-fg, #e8edf5); background: var(--vela-surface-overlay, #171b24);
    border: 1px solid var(--vela-border-soft, #353b47); border-radius: 9px; box-shadow: 0 8px 28px rgb(0 0 0 / 42%);
    font: 12px/1.4 var(--vela-font-family, system-ui, sans-serif);
}
.vela-replay-date-popover[hidden] { display: none !important; }
.vela-replay-date-popover label { display: grid; gap: 5px; color: var(--vela-fg-muted, #a7afbd); }
.vela-replay-date-popover input, .vela-replay-date-popover button {
    height: 34px; padding: 5px 8px; color: var(--vela-fg, #e8edf5); background: var(--vela-surface, #202530);
    border: 1px solid var(--vela-border-soft, #353b47); border-radius: 6px; font: inherit;
}
.vela-replay-date-popover button { cursor: pointer; }
.vela-replay-bar [data-role="pin"][aria-pressed="true"] { color: var(--vela-accent, #77aaff); background: var(--vela-surface, #202530); }
.vela-replay-bar[data-pinned="true"] { border-color: var(--vela-accent, #77aaff); }
.vela-replay-status { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0; }
@media (max-width: 640px) {
    .vela-replay-bar { bottom: 64px; gap: 1px; padding: 5px; }
    .vela-replay-bar button { min-width: 30px; padding: 0 6px; }
    .vela-replay-bar .vela-replay-start { font-size: 11px; }
    .vela-replay-separator { margin: 3px 0; }
    .vela-replay-timeframe { min-width: 57px !important; }
    .vela-replay-speed { min-width: 54px !important; }
    .vela-replay-hint { bottom: 125px; font-size: 12px; }
}
`;

export interface ReplayDayBounds {
    from: number;
    dayEnd: number;
}

/** Convert a local calendar-date input to its local midnight and the following midnight. */
export function parseReplayDate(value: string): ReplayDayBounds | null {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const from = new Date(`${value}T00:00:00`);
    if (!Number.isFinite(from.getTime())) return null;
    const nextMidnight = new Date(from);
    nextMidnight.setDate(nextMidnight.getDate() + 1);
    return { from: from.getTime(), dayEnd: nextMidnight.getTime() };
}

/** Get the local-day boundary for a bar selected directly on the chart. */
export function replayDayBoundsAt(time: number): ReplayDayBounds {
    const from = new Date(time);
    from.setHours(0, 0, 0, 0);
    const nextMidnight = new Date(from);
    nextMidnight.setDate(nextMidnight.getDate() + 1);
    return { from: time, dayEnd: nextMidnight.getTime() };
}

/** A replay day is complete when its next candle is outside the selected local calendar day. */
export function replayDayIsComplete(nextTime: number | null, dayEnd: number): boolean {
    return nextTime == null || nextTime >= dayEnd;
}

function localDateValue(time: number): string {
    const date = new Date(time);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function formatTime(time: number | null): string {
    return time == null ? '—' : new Date(time).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

export const REPLAY_TIMEFRAMES = [
    { value: '15', label: '15m' },
    { value: '30', label: '30m' },
    { value: '60', label: '1h' },
    { value: '240', label: '4h' },
    { value: 'D', label: 'Daily' },
] as const;

export function replayTimeframeOption(timeframe: string): string {
    const normalized = timeframe === '1D' ? 'D' : timeframe;
    return REPLAY_TIMEFRAMES.some((option) => option.value === normalized) ? normalized : '30';
}

const FRAME_LABEL: Record<string, string> = Object.fromEntries(REPLAY_TIMEFRAMES.map(({ value, label }) => [value, label]));
const SPEEDS: Record<string, number> = { '1×': 1000, '2×': 500, '5×': 200, '10×': 100 };

let closeOpenReplay: (() => void) | null = null;

/** Register Replay as a general chart toolbar feature, independent of ICT layers. */
export function registerReplayAction(): () => void {
    registerIcon(REPLAY_ICON_ID, ICON);
    return registerWidgetAction({
        id: REPLAY_ACTION_ID,
        target: 'topbar',
        label: 'Replay',
        icon: REPLAY_ICON_ID,
        run: (ctx) => openReplayBar(ctx),
    });
}

function openReplayBar(ctx: WidgetContext): void {
    if (closeOpenReplay) {
        closeOpenReplay();
        return;
    }

    const chart = ctx.chart;
    const doc = ctx.host.ownerDocument;
    const bar = doc.createElement('div');
    bar.className = 'vela-replay-bar';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Bar replay controls');
    bar.innerHTML = `
        <button class="vela-replay-start" data-role="start-bar" type="button" title="Lock the blue replay start line">Choose start</button>
        <span class="vela-replay-separator" aria-hidden="true"></span>
        <button data-role="back" type="button" title="Back one candle" aria-label="Back one candle">◂|</button>
        <button class="vela-replay-primary" data-role="play" type="button" title="Play replay" aria-label="Play replay">▶</button>
        <button data-role="next" type="button" title="Next candle" aria-label="Next candle">|›</button>
        <button data-role="pause" type="button" title="Pause replay" aria-label="Pause replay">Ⅱ</button>
        <select class="vela-replay-speed" data-role="speed" aria-label="Replay speed"><option>1×</option><option>2×</option><option selected>5×</option><option>10×</option></select>
        <span class="vela-replay-separator" aria-hidden="true"></span>
        <select class="vela-replay-timeframe" data-role="timeframe" aria-label="Replay candle timeframe">${REPLAY_TIMEFRAMES.map(({ value, label }) => `<option value="${value}">${label}</option>`).join('')}</select>
        <button data-role="date" type="button" title="Start replay on a selected date"><span aria-hidden="true">${CALENDAR_ICON}</span>Select date</button>
        <button data-role="pin" type="button" title="Pin replay controls" aria-label="Pin replay controls" aria-pressed="false">${PIN_ICON}</button>
        <button data-role="close" type="button" title="Stop replay and close" aria-label="Stop replay and close">${CLOSE_ICON}</button>
        <span class="vela-replay-status" data-role="status" role="status" aria-live="polite"></span>
    `;
    const hint = doc.createElement('div');
    hint.className = 'vela-replay-hint';
    hint.textContent = 'Move the blue line to choose a start, then press Play';
    const datePopover = doc.createElement('div');
    datePopover.className = 'vela-replay-date-popover';
    datePopover.hidden = true;
    datePopover.innerHTML = '<label>Replay day<input data-role="date-input" type="date"></label><button data-role="go-date" type="button">Start this day</button>';
    const style = doc.createElement('style');
    style.textContent = CSS;
    ctx.host.append(style, bar, hint, datePopover);

    const activeCell = ctx.host.matches('.vela-cell')
        ? ctx.host
        : ctx.host.querySelector<HTMLElement>('.vela-cell[data-active="1"]') ?? ctx.host.querySelector<HTMLElement>('.vela-cell');
    const positionControls = (): void => {
        const rect = activeCell?.getBoundingClientRect();
        if (!rect || rect.width <= 0 || rect.height <= 0) return;
        const bottom = Math.max(10, window.innerHeight - rect.bottom + 12);
        const center = rect.left + rect.width / 2;
        bar.style.left = `${center}px`;
        bar.style.bottom = `${bottom}px`;
        hint.style.left = `${center}px`;
        hint.style.bottom = `${bottom + bar.offsetHeight + 12}px`;
        datePopover.style.bottom = `${bottom + bar.offsetHeight + 8}px`;
        datePopover.style.left = `${Math.max(12, Math.min(center + 90, window.innerWidth - 232))}px`;
        datePopover.style.transform = 'none';
    };
    positionControls();
    window.addEventListener('resize', positionControls);
    doc.addEventListener('scroll', positionControls, true);

    const startButton = bar.querySelector<HTMLButtonElement>('[data-role="start-bar"]')!;
    const backButton = bar.querySelector<HTMLButtonElement>('[data-role="back"]')!;
    const playButton = bar.querySelector<HTMLButtonElement>('[data-role="play"]')!;
    const nextButton = bar.querySelector<HTMLButtonElement>('[data-role="next"]')!;
    const pauseButton = bar.querySelector<HTMLButtonElement>('[data-role="pause"]')!;
    const speedSelect = bar.querySelector<HTMLSelectElement>('[data-role="speed"]')!;
    const timeframeSelect = bar.querySelector<HTMLSelectElement>('[data-role="timeframe"]')!;
    const dateButton = bar.querySelector<HTMLButtonElement>('[data-role="date"]')!;
    const dateInput = datePopover.querySelector<HTMLInputElement>('[data-role="date-input"]')!;
    const pinButton = bar.querySelector<HTMLButtonElement>('[data-role="pin"]')!;
    const status = bar.querySelector<HTMLElement>('[data-role="status"]')!;
    const initialTimeframe = replayTimeframeOption(ctx.timeframe);
    timeframeSelect.value = initialTimeframe;
    dateInput.value = localDateValue(chart.replay.bounds?.last ?? Date.now());
    const canStyleCrosshair = chart.renderer.supports('crosshairOverride');
    const previousCrosshairOverride = canStyleCrosshair ? chart.renderer.get('crosshairOverride') : undefined;
    if (canStyleCrosshair) chart.renderer.set('crosshairOverride', REPLAY_CROSSHAIR_OVERRIDE);

    let disposed = false;
    let picking = false;
    let switching = false;
    let previewTime: number | null = chart.replay.bounds?.last == null ? null : chart.replay.bounds.last - 1;
    let replayDayEnd: number | null = null;
    let offPick: (() => void) | null = null;

    const setStatus = (message: string): void => { status.textContent = message; };
    const setReplayCursor = (time: number | null): void => {
        if (chart.renderer.supportsExternalCrosshair) chart.renderer.setExternalCrosshair(time);
    };
    const update = (): void => {
        const state: ReplayState = chart.replay.state;
        backButton.disabled = !state.active || state.cursorTime == null;
        nextButton.disabled = !state.active || state.nextTime == null || (replayDayEnd != null && replayDayIsComplete(state.nextTime, replayDayEnd));
        playButton.disabled = switching || (state.active ? state.nextTime == null : previewTime == null);
        pauseButton.disabled = !state.active || !state.playing;
        startButton.textContent = picking ? 'Lock start' : 'Choose start';
        startButton.setAttribute('aria-pressed', String(picking));
    };
    const offHover = chart.renderer.onCrosshairMove(({ time }) => {
        if (!picking || time == null) return;
        previewTime = time;
        setReplayCursor(time);
        setStatus(`Start at ${formatTime(time)} · press Play`);
        update();
    });

    const stopPicking = (): void => {
        picking = false;
        offPick?.();
        offPick = null;
        hint.hidden = true;
        update();
    };

    const startAt = async (time: number, playImmediately = false): Promise<void> => {
        stopPicking();
        previewTime = time;
        setReplayCursor(time);
        replayDayEnd = replayDayBoundsAt(time).dayEnd;
        setStatus(`Starting at ${formatTime(time)}…`);
        try {
            await chart.replay.start({ from: time });
            if (disposed) return;
            const state = chart.replay.state;
            previewTime = state.cursorTime ?? time;
            setReplayCursor(previewTime);
            const activeTimeframe = chart.market.timeframe ?? '30';
            setStatus(`Paused at ${formatTime(state.cursorTime)} · ${FRAME_LABEL[activeTimeframe] ?? activeTimeframe}`);
            update();
            if (playImmediately) {
                if (state.nextTime == null || (replayDayEnd != null && replayDayIsComplete(state.nextTime, replayDayEnd))) {
                    setStatus('No more candles in this day. Move the line to an earlier candle.');
                    return;
                }
                chart.replay.play(SPEEDS[speedSelect.value] ?? 200);
                setStatus('Playing…');
            }
        } catch (error) {
            setStatus(error instanceof Error ? error.message : 'Could not start replay.');
        }
    };

    const beginPicking = (): void => {
        if (switching) return;
        picking = true;
        hint.hidden = false;
        datePopover.hidden = true;
        if (previewTime == null && chart.replay.bounds) previewTime = chart.replay.bounds.last - 1;
        setReplayCursor(previewTime);
        offPick?.();
        offPick = chart.renderer.onClick(({ time }) => {
            if (!picking) return;
            if (time == null) {
                setStatus('Move the blue line onto a candle, then press Play.');
                return;
            }
            previewTime = time;
            setReplayCursor(time);
            setStatus(`Start at ${formatTime(time)} · press Play`);
            update();
        });
        setStatus('Move the blue line to choose where replay starts.');
        update();
    };

    const changeTimeframe = async (): Promise<void> => {
        const nextTimeframe = timeframeSelect.value;
        if (chart.market.timeframe === nextTimeframe || switching) return;
        if (ctx.chart !== chart) {
            setStatus('The selected chart changed. Close Replay and reopen it on the chart to replay.');
            timeframeSelect.value = replayTimeframeOption(chart.market.timeframe ?? '30');
            return;
        }
        switching = true;
        startButton.disabled = true;
        dateButton.disabled = true;
        setStatus(`Loading ${FRAME_LABEL[nextTimeframe]} candles…`);
        try {
            const marketChanged = new Promise<void>((resolve, reject) => {
                const timeout = window.setTimeout(() => {
                    unsubscribe();
                    reject(new Error('Timed out while changing timeframe.'));
                }, 30_000);
                const unsubscribe = chart.on('market:changed', (market) => {
                    if (market.timeframe !== nextTimeframe) return;
                    window.clearTimeout(timeout);
                    unsubscribe();
                    resolve();
                });
                ctx.setTimeframe(nextTimeframe);
            });
            await marketChanged;
            if (!disposed) {
                setStatus(`Using ${FRAME_LABEL[nextTimeframe]} candles. Move the blue line, then press Play.`);
                if (picking) beginPicking();
            }
        } catch (error) {
            setStatus(error instanceof Error ? error.message : 'Could not change timeframe.');
            timeframeSelect.value = replayTimeframeOption(chart.market.timeframe ?? '30');
        } finally {
            switching = false;
            startButton.disabled = false;
            dateButton.disabled = false;
        }
    };

    const offStep = chart.on('replay:step', (event) => {
        const state = chart.replay.state;
        previewTime = state.cursorTime ?? event.cursorTime;
        setReplayCursor(previewTime);
        if (replayDayEnd != null && replayDayIsComplete(state.nextTime, replayDayEnd)) {
            chart.replay.pause();
            setStatus(`End of selected day · last candle ${formatTime(event.cursorTime)}`);
        }
        update();
    });
    const offStart = chart.on('replay:start', ({ cursorTime }) => {
        previewTime = cursorTime;
        setReplayCursor(cursorTime);
        update();
    });
    const offPlay = chart.on('replay:play', () => update());
    const offPause = chart.on('replay:pause', () => update());
    const offEnd = chart.on('replay:end', ({ reason }) => {
        setStatus(reason === 'stopped' ? 'Replay stopped.' : 'Replay finished.');
        update();
    });

    const close = (): void => {
        if (disposed) return;
        disposed = true;
        stopPicking();
        if (chart.replay.state.active) chart.replay.stop();
        offHover(); offStep(); offStart(); offPlay(); offPause(); offEnd();
        setReplayCursor(null);
        if (canStyleCrosshair) chart.renderer.set('crosshairOverride', previousCrosshairOverride);
        doc.removeEventListener('keydown', onKeyDown, true);
        window.removeEventListener('resize', positionControls);
        doc.removeEventListener('scroll', positionControls, true);
        datePopover.remove(); hint.remove(); bar.remove(); style.remove();
        closeOpenReplay = null;
    };
    const onKeyDown = (event: KeyboardEvent): void => {
        if (event.key === 'Escape') {
            if (picking) {
                stopPicking();
                setStatus('Replay selection cancelled.');
            } else if (!datePopover.hidden) {
                datePopover.hidden = true;
            }
        }
    };
    closeOpenReplay = close;
    doc.addEventListener('keydown', onKeyDown, true);

    startButton.addEventListener('click', () => {
        if (picking) {
            stopPicking();
            setStatus(previewTime == null ? 'Move the blue line over a candle first.' : `Start at ${formatTime(previewTime)} · press Play`);
        } else {
            beginPicking();
        }
    });
    backButton.addEventListener('click', () => {
        const state = chart.replay.state;
        if (!state.active || state.cursorTime == null) return;
        chart.replay.pause();
        void chart.replay.start({ from: state.cursorTime - 1 }).then(() => {
            const cursorTime = chart.replay.state.cursorTime;
            previewTime = cursorTime;
            setReplayCursor(cursorTime);
            setStatus(`Paused at ${formatTime(cursorTime)}.`);
            update();
        });
    });
    playButton.addEventListener('click', () => {
        const state = chart.replay.state;
        if (!state.active) {
            if (previewTime != null) void startAt(previewTime, true);
            return;
        }
        if (state.nextTime == null) return;
        if (replayDayEnd != null && replayDayIsComplete(state.nextTime, replayDayEnd)) {
            setStatus('End of selected day. Choose another candle or date.');
            return;
        }
        chart.replay.play(SPEEDS[speedSelect.value] ?? 200);
        setStatus('Playing…');
    });
    nextButton.addEventListener('click', () => {
        const state = chart.replay.state;
        if (!state.active || state.nextTime == null) return;
        if (replayDayEnd != null && replayDayIsComplete(state.nextTime, replayDayEnd)) {
            setStatus('End of selected day. Choose another candle or date.');
            return;
        }
        chart.replay.step();
        update();
    });
    pauseButton.addEventListener('click', () => {
        chart.replay.pause();
        setStatus(`Paused at ${formatTime(chart.replay.state.cursorTime)}.`);
    });
    timeframeSelect.addEventListener('change', () => { void changeTimeframe(); });
    dateButton.addEventListener('click', () => {
        stopPicking();
        datePopover.hidden = !datePopover.hidden;
    });
    datePopover.querySelector<HTMLButtonElement>('[data-role="go-date"]')!.addEventListener('click', () => {
        const day = parseReplayDate(dateInput.value);
        if (!day) {
            setStatus('Choose a valid date.');
            return;
        }
        datePopover.hidden = true;
        replayDayEnd = day.dayEnd;
        void startAt(day.from);
    });
    pinButton.addEventListener('click', () => {
        const pinned = pinButton.getAttribute('aria-pressed') !== 'true';
        pinButton.setAttribute('aria-pressed', String(pinned));
        bar.dataset.pinned = String(pinned);
        pinButton.title = pinned ? 'Unpin replay controls' : 'Pin replay controls';
        setStatus(pinned ? 'Replay controls pinned.' : 'Replay controls unpinned.');
    });
    bar.querySelector<HTMLButtonElement>('[data-role="close"]')!.addEventListener('click', close);

    update();
    if (chart.market.timeframe === initialTimeframe) {
        beginPicking();
    } else {
        void changeTimeframe().then(() => {
            if (!disposed && chart.market.timeframe === initialTimeframe) beginPicking();
        });
    }
}
