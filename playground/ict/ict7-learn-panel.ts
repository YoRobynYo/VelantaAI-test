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
}

const emptyState: Ict7ChecklistState = {
  symbol: '', timeframe: '', bars: [], route: null, directions: { fourHour: null, oneHour: null, daily: null }, waitingFor: 'No recent sweep', status: 'WAIT',
};
const panels = new Set<{ ctx: WidgetContext; body: HTMLElement; state: Ict7ChecklistState }>();

function directionTriangle(value: Ict7Direction | null): string {
  return value === 'bullish' ? '▲' : value === 'bearish' ? '▼' : '—';
}
function render(body: HTMLElement, state: Ict7ChecklistState): void {
  const route = state.route;
  const direction = route?.direction ?? state.pendingSweep?.direction ?? null;
  const hasSetup = direction !== null;
  const branch = !hasSetup ? 'none' : state.status === 'SIT OUT' ? 'no' : state.status === 'CANCELLED' ? 'none' : 'yes';
  const sitOutReason = state.status === 'SIT OUT' && direction
    ? explainIct7TimeframeDisagreement(direction, state.directions)
    : null;
  const waitingText = hasSetup ? sitOutReason ?? state.waitingFor : 'Waiting for a sweep';
  const completedStep = route ? route.stage : state.pendingSweep ? 1 : 0;
  const waitingStep = !hasSetup ? 0 : route?.stage === 2 ? 3 : state.pendingSweep ? 2 : 0;
  const directions = `<div class="flow-box directions ${hasSetup ? '' : 'dim'}"><span>4h <b data-direction="${state.directions.fourHour ?? 'unknown'}">${directionTriangle(state.directions.fourHour)}</b></span><i>+</i><span>1h <b data-direction="${state.directions.oneHour ?? 'unknown'}">${directionTriangle(state.directions.oneHour)}</b></span></div>`;
  const setupBox = `<div class="flow-box setup ${hasSetup ? '' : 'dim'}">${hasSetup ? `<b>Setup is ${direction === 'bullish' ? 'UP' : 'DOWN'}</b><span>do they match?</span>` : '<b>Waiting for a sweep</b>'}</div>`;
  const outputs = `<svg viewBox="0 0 200 34" preserveAspectRatio="none" aria-hidden="true"><path class="fork-trunk" d="M100 0v10"/><path class="fork-no" d="M100 10H48v24"/><path class="fork-yes" d="M100 10h52v24"/></svg><div class="fork-outcomes"><div class="outcome no"><small>no</small><b>SIT OUT</b></div><div class="outcome yes"><small>yes</small><b>${state.status === 'READY' ? 'READY' : 'WAIT'}</b></div></div>`;
  const stepLabels = ['Sweep', 'CHoCH', 'Return'];
  const steps = `<div class="steps">${stepLabels.map((label, index) => {
    const step = index + 1;
    const stepState = !hasSetup ? 'idle' : step <= completedStep ? 'done' : step === waitingStep ? 'active' : 'idle';
    const mark = stepState === 'done' ? '✓' : '·';
    return `<div class="step-box" data-state="${stepState}"><span class="step-mark">${mark}</span><b>${step}</b><small>${label}</small></div>`;
  }).join('')}</div>`;
  const reason = `<div class="reason" title="${waitingText}">${waitingText}</div>`;
  body.innerHTML = `<style>
  .ict7-check{box-sizing:border-box;height:100%;min-height:0;overflow:hidden;padding:10px;color:var(--vela-fg,#d1d4dc);font:12px/1.3 var(--vela-font-family,Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif);display:flex;flex-direction:column;gap:5px}
  .ict7-check *{box-sizing:border-box}.ict7-check h3{margin:0;font-size:14px}.ict7-check .sub{color:var(--vela-fg-muted,#9299a5);font-size:10px;margin-top:-5px}
  .ict7-check .flow-box{border:1px solid var(--vela-border-soft,#303642);border-radius:8px;background:var(--vela-surface-overlay,#1e222d);text-align:center}.ict7-check .flow-box.dim{opacity:.42}.ict7-check .directions{display:flex;align-items:center;justify-content:center;gap:11px;padding:8px;font-size:12px;font-weight:700}.ict7-check .directions i{font-style:normal;color:var(--vela-fg-muted,#9299a5);font-weight:400}.ict7-check .directions b{margin-left:3px;font-size:14px}.ict7-check [data-direction=bullish]{color:#30c88b}.ict7-check [data-direction=bearish]{color:#f36f78}.ict7-check [data-direction=unknown],.ict7-check .directions.dim [data-direction]{color:#9299a5}
  .ict7-check .setup{min-height:48px;padding:8px;display:flex;flex-direction:column;justify-content:center;gap:2px}.ict7-check .setup b{font-size:13px}.ict7-check .setup span{color:var(--vela-fg-muted,#9299a5);font-size:10px}
  .ict7-check .fork{margin-top:-5px}.ict7-check .fork svg{display:block;width:100%;height:27px;overflow:visible}.ict7-check .fork path{fill:none;stroke:#596170;stroke-width:1.5;transition:stroke .2s,opacity .2s}.ict7-check .fork[data-branch=no] .fork-no{stroke:#f36f78;opacity:1}.ict7-check .fork[data-branch=no] .fork-yes{opacity:.2}.ict7-check .fork[data-branch=yes] .fork-yes{stroke:#f2c94c;opacity:1}.ict7-check .fork[data-branch=yes][data-ready=true] .fork-yes{stroke:#30c88b}.ict7-check .fork[data-branch=yes] .fork-no{opacity:.2}.ict7-check .fork[data-branch=none] path{opacity:.25}.ict7-check .fork-outcomes{display:grid;grid-template-columns:1fr 1fr;gap:9px;margin-top:-1px}.ict7-check .outcome{border:1px solid var(--vela-border-soft,#303642);border-radius:7px;background:var(--vela-surface-overlay,#1e222d);padding:4px;text-align:center;display:flex;flex-direction:column;gap:1px;opacity:.38}.ict7-check .outcome small{font-size:9px;color:var(--vela-fg-muted,#9299a5)}.ict7-check .outcome b{font-size:11px;letter-spacing:.04em}.ict7-check .fork[data-branch=no] .outcome.no{opacity:1;border-color:#f36f78;color:#f36f78}.ict7-check .fork[data-branch=yes] .outcome.yes{opacity:1;border-color:var(--outcome-color);color:var(--outcome-color);--outcome-color:#f2c94c}.ict7-check .fork[data-branch=yes][data-ready=true] .outcome.yes{--outcome-color:#30c88b}
  .ict7-check .steps{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-top:1px}.ict7-check .step-box{position:relative;min-height:52px;border:1px solid var(--vela-border-soft,#303642);border-radius:7px;background:var(--vela-surface-overlay,#1e222d);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;color:#9299a5;opacity:.5}.ict7-check .step-box b{font-size:12px}.ict7-check .step-box small{font-size:9px}.ict7-check .step-mark{font-size:12px;line-height:12px}.ict7-check .step-box[data-state=done]{opacity:1;color:#30c88b;border-color:#30c88b88}.ict7-check .step-box[data-state=active]{opacity:1;color:#f2c94c;border-color:#f2c94c;animation:ict7-step-glow 2.4s ease-in-out infinite}.ict7-check .step-box[data-state=active] .step-mark{font-size:9px}@keyframes ict7-step-glow{0%,100%{box-shadow:0 0 2px #f2c94c22}50%{box-shadow:0 0 9px #f2c94c55}}
  .ict7-check .reason{min-height:24px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;border:1px solid var(--vela-border-soft,#303642);border-radius:6px;padding:5px 8px;color:var(--vela-fg,#d1d4dc);font-size:10px}.ict7-check .disclaimer{margin:0;color:var(--vela-fg-muted,#9299a5);font-size:10px}
  </style><section class="ict7-check" aria-label="ICT 7 selected chart flow"><h3>ICT 7</h3><div class="sub">Selected chart · ${state.timeframe || '—'}</div>${directions}${setupBox}<div class="fork" data-branch="${branch}" data-ready="${state.status === 'READY'}">${outputs}</div>${steps}${reason}<p class="disclaimer">Test scenario, not a prediction</p></section>`;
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
    showInSidebar: false, width: 340, minWidth: 300, maxWidth: 460, resizable: true, placement: 'leading',
    mount(ctx: WidgetContext, body: HTMLElement): SidePanelHandle {
      const panel = { ctx, body, state: emptyState };
      panels.add(panel); render(body, panel.state);
      return { destroy() { panels.delete(panel); } };
    },
  });
}
