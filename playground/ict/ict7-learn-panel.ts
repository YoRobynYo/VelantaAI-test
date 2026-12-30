import { registerIcon, registerSidePanel } from '../../src/plugin';
import type { SidePanelHandle, WidgetContext } from '../../src/widget/contributions';
import { explainIct7TimeframeDisagreement, type Ict7Bar, type Ict7Direction, type Ict7PendingSweep, type Ict7Route, type Ict7SignalStatus, type Ict7TimeframeDirections } from './ict7-analysis';

export const ICT7_LEARN_PANEL_ID = 'playground.ict7.learn';
const ICT7_LEARN_ICON_ID = 'playground.ict7.learn.icon';
export const ICT7_LEARN_ICON =
  '<svg viewBox="0 0 16 16" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2.5 2.5 5v8.5L8 16l5.5-2.5V5L8 2.5Z"/><path d="M2.5 5 8 7.5 13.5 5M8 7.5v8.5"/></svg>';

export interface Ict7ChecklistState {
  symbol: string;
  timeframe: string;
  bars: readonly Ict7Bar[];
  route: Ict7Route | null;
  pendingSweep?: Ict7PendingSweep | null;
  directions: Ict7TimeframeDirections;
  waitingFor: string;
  status: Ict7SignalStatus;
  rewardRiskRatio?: number | null;
  timeframeLoading?: boolean;
  timeframeSupported?: boolean;
}

const emptyState: Ict7ChecklistState = {
  symbol: '', timeframe: '', bars: [], route: null, directions: { fourHour: null, oneHour: null, daily: null }, waitingFor: 'No recent sweep', status: 'WAIT',
};
const panels = new Set<{ ctx: WidgetContext; body: HTMLElement; state: Ict7ChecklistState }>();

function directionTriangle(value: Ict7Direction | null): string {
  return value === 'bullish' ? '▲' : value === 'bearish' ? '▼' : '—';
}

export function getIct7ChecklistBranch(state: Pick<Ict7ChecklistState, 'route' | 'pendingSweep' | 'status' | 'directions' | 'timeframeLoading' | 'timeframeSupported'>): 'none' | 'no' | 'yes' {
  const hasSetup = (state.route?.direction ?? state.pendingSweep?.direction) !== undefined;
  const directionsKnown = state.directions.fourHour !== null && state.directions.oneHour !== null;
  if (!hasSetup || state.status === 'CANCELLED' || state.timeframeLoading || state.timeframeSupported === false || !directionsKnown) {
    return 'none';
  }
  return state.status === 'SIT OUT' ? 'no' : 'yes';
}

function render(body: HTMLElement, state: Ict7ChecklistState): void {
  const route = state.route;
  const direction = route?.direction ?? state.pendingSweep?.direction ?? null;
  const hasSetup = direction !== null;
  const branch = getIct7ChecklistBranch(state);
  const sitOutReason = state.status === 'SIT OUT' && direction
    ? explainIct7TimeframeDisagreement(direction, state.directions)?.replace(/^SIT OUT:\s*/i, '') ?? null
    : null;
  const waitingText = sitOutReason ?? state.waitingFor;
  const completedStep = route ? route.stage : state.pendingSweep ? 1 : 0;
  const waitingStep = !hasSetup ? 0 : route?.stage === 2 ? 3 : state.pendingSweep ? 2 : 0;
  const directions = `<div class="flow-box directions ${hasSetup ? '' : 'dim'}"><span>4h <b data-direction="${state.directions.fourHour ?? 'unknown'}">${directionTriangle(state.directions.fourHour)}</b></span><i>+</i><span>1h <b data-direction="${state.directions.oneHour ?? 'unknown'}">${directionTriangle(state.directions.oneHour)}</b></span></div>`;
  const setupBox = `<div class="flow-box setup ${hasSetup ? '' : 'dim'}" data-direction="${direction ?? 'unknown'}" data-muted="${branch !== 'yes'}">${hasSetup ? `<b>Setup is ${direction === 'bullish' ? 'UP' : 'DOWN'}</b><span>do they match?</span>` : '<b>Waiting for a sweep</b>'}</div>`;
  const outputs = `<svg viewBox="0 0 200 44" preserveAspectRatio="none" aria-hidden="true"><path class="fork-trunk" d="M100 0 C100 4 100 7 100 10"/><path class="fork-no" d="M100 10 C100 22 48 18 48 42"/><path class="fork-yes" d="M100 10 C100 22 152 18 152 42"/><circle class="fork-joint" cx="100" cy="10" r="4"/><circle class="fork-end-no" cx="48" cy="42" r="3"/><circle class="fork-end-yes" cx="152" cy="42" r="3"/></svg><div class="fork-outcomes"><div class="outcome no"><small>no</small><b>AWAITING SIGNAL</b></div><div class="outcome yes"><small>yes</small><b>${state.status === 'READY' ? 'READY' : 'WAIT'}</b></div></div>`;
  const stepLabels = ['Sweep', 'CHoCH', 'Return'];
  const steps = `<div class="steps" data-muted="${branch !== 'yes'}">${stepLabels.map((label, index) => {
    const step = index + 1;
    const stepState = !hasSetup ? 'idle' : step <= completedStep ? 'done' : step === waitingStep ? 'active' : 'idle';
    const mark = stepState === 'done' ? '✓' : '·';
    return `<div class="step-box" data-state="${stepState}"><span class="step-mark">${mark}</span><b>${step}</b><small>${label}</small></div>`;
  }).join('')}</div>`;
  const reason = `<div class="reason" title="${waitingText}">${waitingText}</div>`;
  body.innerHTML = `<style>
  .ict7-check{box-sizing:border-box;height:100%;min-height:0;overflow:hidden;padding:12px;color:var(--vela-fg,#d1d4dc);font:12px/1.3 var(--vela-font-family,Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif);display:flex;flex-direction:column;gap:8px;background-color:#11151e;background-image:radial-gradient(rgba(154,169,190,.2) .8px,transparent .8px);background-size:14px 14px}
  .ict7-check *{box-sizing:border-box}.ict7-check h3{margin:0;font-size:14px}.ict7-check .sub{color:var(--vela-fg-muted,#9299a5);font-size:10px;margin-top:-5px}.ict7-check .section-heading{margin:0 2px -4px;color:#9299a5;font-size:9px;font-weight:600;line-height:1.2;letter-spacing:.02em}.ict7-check .pattern-heading{margin-top:1px}
  .ict7-check .flow-box{border:1.5px solid #697587;border-radius:9px;background:rgba(20,25,35,.96);text-align:center}.ict7-check .flow-box.dim{opacity:1;color:#9299a5;border-color:#626c7b}.ict7-check .directions{display:flex;align-items:center;justify-content:center;gap:11px;padding:10px;font-size:12px;font-weight:700;border-color:#768397;background:rgba(18,24,34,.97)}.ict7-check .directions i{font-style:normal;color:var(--vela-fg-muted,#9299a5);font-weight:400}.ict7-check .directions b{margin-left:3px;font-size:14px}.ict7-check [data-direction=bullish]{color:#30c88b}.ict7-check [data-direction=bearish]{color:#f36f78}.ict7-check [data-direction=unknown],.ict7-check .directions.dim [data-direction]{color:#9299a5}.ict7-check .directions.dim{border-color:#626c7b}
  .ict7-check .setup{min-height:56px;padding:10px;display:flex;flex-direction:column;justify-content:center;gap:3px}.ict7-check .setup[data-direction=bullish]{border-color:#30c88b}.ict7-check .setup[data-direction=bearish]{border-color:#f36f78}.ict7-check .setup.dim{border-color:#626c7b}.ict7-check .setup[data-muted=true]{color:#9299a5;border-color:#626c7b}.ict7-check .setup b{font-size:13px}.ict7-check .setup span{color:var(--vela-fg-muted,#9299a5);font-size:10px}
  .ict7-check .fork{margin-top:-3px}.ict7-check .fork svg{display:block;width:100%;height:35px;overflow:visible}.ict7-check .fork path{fill:none;stroke:#657080;stroke-width:4;stroke-linecap:round;stroke-linejoin:round;transition:stroke .2s,opacity .2s,filter .2s}.ict7-check .fork circle{fill:#657080;stroke:#151b25;stroke-width:1.5;transition:fill .2s,filter .2s}.ict7-check .fork[data-branch=no] .fork-no{stroke:#ff5363;color:#ff5363;opacity:1;animation:ict7-wire-glow 2.8s ease-in-out infinite}.ict7-check .fork[data-branch=no] .fork-yes{opacity:.22}.ict7-check .fork[data-branch=yes] .fork-yes{stroke:#f2c94c;color:#f2c94c;opacity:1;animation:ict7-wire-glow 2.8s ease-in-out infinite}.ict7-check .fork[data-branch=yes][data-ready=true] .fork-yes{stroke:#30c88b;color:#30c88b}.ict7-check .fork[data-branch=yes] .fork-no{opacity:.22}.ict7-check .fork[data-branch=no] .fork-joint,.ict7-check .fork[data-branch=no] .fork-end-no{fill:#ff5363;filter:drop-shadow(0 0 4px #ff5363)}.ict7-check .fork[data-branch=yes] .fork-joint,.ict7-check .fork[data-branch=yes] .fork-end-yes{fill:#f2c94c;filter:drop-shadow(0 0 4px #f2c94c)}.ict7-check .fork[data-branch=yes][data-ready=true] .fork-joint,.ict7-check .fork[data-branch=yes][data-ready=true] .fork-end-yes{fill:#30c88b;filter:drop-shadow(0 0 4px #30c88b)}.ict7-check .fork-outcomes{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:2px}.ict7-check .outcome{border:1.5px solid #657080;border-radius:8px;background:rgba(20,25,35,.96);padding:6px;text-align:center;display:flex;flex-direction:column;gap:2px;color:#9299a5}.ict7-check .outcome small{font-size:9px;color:inherit}.ict7-check .outcome b{font-size:11px;letter-spacing:.04em}.ict7-check .outcome.no b{font-size:9px;letter-spacing:.02em;line-height:1.1}.ict7-check .fork[data-branch=no] .outcome.no{border-color:#ff5363;color:#ff5363;box-shadow:0 0 8px #ff536333}.ict7-check .fork[data-branch=yes] .outcome.yes{border-color:#f2c94c;color:#f2c94c;box-shadow:0 0 8px #f2c94c33}.ict7-check .fork[data-branch=yes][data-ready=true] .outcome.yes{border-color:#30c88b;color:#30c88b;box-shadow:0 0 8px #30c88b33}@keyframes ict7-wire-glow{0%,100%{filter:drop-shadow(0 0 2px currentColor)}50%{filter:drop-shadow(0 0 7px currentColor)}}
  .ict7-check .steps{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:4px}.ict7-check .step-box{position:relative;min-height:60px;border:1.5px solid #657080;border-radius:8px;background:rgba(20,25,35,.96);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;color:#9299a5}.ict7-check .step-box b{font-size:12px}.ict7-check .step-box small{font-size:9px}.ict7-check .step-mark{font-size:12px;line-height:12px}.ict7-check .step-box[data-state=done]{color:#30c88b;border-color:#30c88b}.ict7-check .step-box[data-state=active]{color:#f2c94c;border-color:#f2c94c;animation:ict7-step-glow 2.8s ease-in-out infinite}.ict7-check .step-box[data-state=active] .step-mark{font-size:9px}.ict7-check .steps[data-muted=true] .step-box{color:#9299a5;border-color:#626c7b;animation:none}@keyframes ict7-step-glow{0%,100%{box-shadow:0 0 3px #f2c94c22}50%{box-shadow:0 0 10px #f2c94c66}}
  .ict7-check .reason{min-height:24px;white-space:normal;overflow-wrap:anywhere;border:1px solid var(--vela-border-soft,#303642);border-radius:6px;padding:5px 8px;color:var(--vela-fg,#d1d4dc);font-size:10px}.ict7-check .disclaimer{margin:0;color:var(--vela-fg-muted,#9299a5);font-size:10px}
  </style><section class="ict7-check" aria-label="ICT 7 selected chart flow"><h3>ICT 7</h3><div class="sub">Selected chart · ${state.timeframe || '—'}</div><div class="section-heading">Matches 4h + 1h?</div>${directions}${setupBox}<div class="fork" data-branch="${branch}" data-ready="${state.status === 'READY'}">${outputs}</div><div class="section-heading pattern-heading">Pattern steps</div>${steps}${reason}<p class="disclaimer">Test scenario, not a prediction</p></section>`;
}

export function setIct7ChecklistState(state: Ict7ChecklistState): void {
  for (const panel of panels) {
    // WidgetContext resolves the ACTIVE chart at read time. Ignore background
    // pane recalculations so they cannot replace the selected chart's checklist.
    if (panel.ctx.symbol !== state.symbol || panel.ctx.timeframe !== state.timeframe) continue;
    panel.state = state;
    render(panel.body, state);
  }
}

export function registerIct7LearnPanel(): () => void {
  registerIcon(ICT7_LEARN_ICON_ID, ICT7_LEARN_ICON);
  return registerSidePanel({
    id: ICT7_LEARN_PANEL_ID, title: 'ICT 7', icon: ICT7_LEARN_ICON_ID, order: 20,
    showInSidebar: false, width: 340, minWidth: 210, maxWidth: 460, resizable: true, placement: 'leading',
    mount(ctx: WidgetContext, body: HTMLElement): SidePanelHandle {
      const panel = { ctx, body, state: emptyState };
      panels.add(panel); render(body, panel.state);
      const shell = body.parentElement;
      let unscaledWidth: number | null = null;
      return {
        onOpen() {
          if (!shell) return;
          const width = Number.parseFloat(shell.ownerDocument.defaultView?.getComputedStyle(shell).width ?? '');
          if (!Number.isFinite(width) || width <= 0) return;
          unscaledWidth ??= width;
          shell.style.setProperty('--vela-panel-w', `${Math.max(210, Math.round(unscaledWidth * 0.8))}px`);
        },
        destroy() { panels.delete(panel); },
      };
    },
  });
}
