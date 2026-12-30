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

function dir(value: Ict7Direction | null | undefined): string {
  return value === 'bullish' ? 'UP' : value === 'bearish' ? 'DOWN' : '—';
}
function directionArrow(value: Ict7Direction | null): string {
  return value === 'bullish' ? '↑' : value === 'bearish' ? '↓' : '—';
}
function pattern(direction: Ict7Direction | null, currentStep: number, completedStep: number): string {
  const points = direction === 'bearish' ? [[20, 15], [75, 48], [130, 29]] : [[20, 44], [75, 12], [130, 32]];
  const labels = ['SWEEP', 'TURN', 'RETURN'];
  const path = points.map(([x, y]) => `${x},${y}`).join(' ');
  const nodes = points.map(([x, y], index) => {
    const step = index + 1;
    const active = step === currentStep;
    const done = step <= completedStep;
    return `<g class="pattern-node ${done ? 'done' : ''} ${active ? 'here' : ''}"><circle class="glow" cx="${x}" cy="${y}" r="12"/><circle class="node" cx="${x}" cy="${y}" r="9"/><text class="number" x="${x}" y="${y + 0.5}">${step}</text><text class="node-label" x="${x}" y="62">${labels[index]}</text></g>`;
  }).join('');
  const color = direction === 'bullish' ? '#30c88b' : direction === 'bearish' ? '#f36f78' : '#9299a5';
  return `<div class="pattern-card" aria-label="${direction === 'bullish' ? 'Buy' : direction === 'bearish' ? 'Sell' : 'Route'} 1-2-3 pattern"><div class="pattern-title"><b>1-2-3 route</b><span>${direction === 'bullish' ? 'BUY' : direction === 'bearish' ? 'SELL' : 'WAITING FOR SWEEP'}</span></div><svg viewBox="0 0 150 68" role="img"><polyline points="${path}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" opacity=".68"/>${nodes}</svg><small>You are here</small></div>`;
}
function timePrice(bars: readonly Ict7Bar[], index: number | undefined, price: number | undefined): string {
  if (index === undefined || price === undefined) return '—';
  const bar = bars[index];
  const when = bar ? new Date(bar.time).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
  return `${when} · ${price}`;
}
function render(body: HTMLElement, state: Ict7ChecklistState): void {
  const route = state.route;
  const result = (ok: boolean, text: string) => `${ok ? '✅' : '❌'} ${text}`;
  const direction = route?.direction ?? state.pendingSweep?.direction ?? null;
  const setupBanner = direction
    ? `<div class="setup-banner" data-direction="${direction}" role="status">${direction === 'bullish' ? 'BUY SETUP ▲' : 'SELL SETUP ▼'}</div>`
    : '';
  const sitOutReason = state.status === 'SIT OUT' && direction
    ? explainIct7TimeframeDisagreement(direction, state.directions)
    : null;
  const waitingText = sitOutReason ?? state.waitingFor;
  const currentStep = route ? route.stage === 2 ? 3 : 3 : state.pendingSweep ? 2 : 1;
  const completedStep = route ? route.stage : state.pendingSweep ? 1 : 0;
  const lampState = state.status === 'READY' ? 'ready'
    : state.status === 'SIT OUT' || state.status === 'CANCELLED' ? 'stop' : 'wait';
  const signalDetail = state.rewardRiskRatio === null || state.rewardRiskRatio === undefined
    ? '' : `<small>${state.rewardRiskRatio.toFixed(1)}× R:R</small>`;
  const waitingTitle = state.status === 'WAIT' ? 'Waiting for:'
    : state.status === 'READY' ? 'Ready because:' : state.status === 'SIT OUT' ? '' : 'Cancelled:';
  const biasCard = (label: string, value: Ict7Direction | null) => `<div class="bias-card" data-direction="${value ?? 'unknown'}"><small>${label}</small><b class="bias-arrow">${directionArrow(value)}</b><span>${dir(value)}</span></div>`;
  const rows = [
    `<div class="row"><span>Daily direction · information only</span><b>${dir(state.directions.daily)}</b></div>`,
    `<div class="step"><b>${result(!!route || !!state.pendingSweep, 'Sweep')}</b><span>${route ? timePrice(state.bars, route.sweepIndex, route.sweepWickPrice) : state.pendingSweep ? timePrice(state.bars, state.pendingSweep.sweepIndex, state.pendingSweep.sweepPrice) : '—'}</span></div>`,
    `<div class="step"><b>${result(!!route, 'CHoCH')}</b><span>${route ? timePrice(state.bars, route.chochIndex, route.chochPrice) : '—'}</span></div>`,
    `<div class="step"><b>${result(!!route && route.fvgReturnIndex !== undefined, 'Return')}</b><span>${route?.fvgReturnIndex !== undefined ? timePrice(state.bars, route.fvgReturnIndex, route.fvg ? (route.fvg.low + route.fvg.high) / 2 : undefined) : '—'}</span></div>`,
    `<div class="waiting">${waitingTitle ? `<b>${waitingTitle}</b> ` : ''}${waitingText}</div>`,
    route ? `<div class="levels"><span>Target</span><b>${route.targetPrice}</b><span>Cancel close</span><b>${route.invalidationPrice}</b></div>` : '',
  ].join('');
  body.innerHTML = `<style>
  .ict7-check{box-sizing:border-box;padding:14px;color:var(--vela-fg,#d1d4dc);font:12px/1.5 var(--vela-font-family,Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif)}
  .ict7-check *{box-sizing:border-box}.ict7-check .setup-banner{margin:0 0 13px;padding:10px 11px;border:1px solid var(--setup-color);border-radius:7px;background:color-mix(in srgb,var(--setup-color) 12%,transparent);color:var(--setup-color);font-size:19px;font-weight:800;line-height:1.2;letter-spacing:.02em}.ict7-check .setup-banner[data-direction=bullish]{--setup-color:#30c88b}.ict7-check .setup-banner[data-direction=bearish]{--setup-color:#f36f78}.ict7-check h3{margin:0 0 3px;font-size:14px}.ict7-check .sub{color:var(--vela-fg-muted,#9299a5);font-size:11px;margin-bottom:11px}
  .ict7-check .bias-row{display:grid;grid-template-columns:1fr 1fr;gap:9px;margin-bottom:10px}.ict7-check .bias-card{min-height:93px;padding:8px;border:1px solid var(--vela-border-soft,#303642);border-radius:8px;background:var(--vela-surface-overlay,#1e222d);display:grid;grid-template-columns:1fr auto;align-items:center}.ict7-check .bias-card small{color:var(--vela-fg-muted,#9299a5);font-size:10px}.ict7-check .bias-arrow{grid-column:1/-1;grid-row:2;font-size:38px;line-height:38px;text-align:center}.ict7-check .bias-card span{grid-column:1/-1;text-align:center;font-size:10px;font-weight:700;letter-spacing:.08em}.ict7-check .bias-card[data-direction=bullish] .bias-arrow,.ict7-check .bias-card[data-direction=bullish] span{color:#30c88b}.ict7-check .bias-card[data-direction=bearish] .bias-arrow,.ict7-check .bias-card[data-direction=bearish] span{color:#f36f78}.ict7-check .bias-card[data-direction=unknown] .bias-arrow,.ict7-check .bias-card[data-direction=unknown] span{color:#9299a5}
  .ict7-check .signal{display:flex;align-items:center;gap:10px;padding:10px 12px;border:1px solid var(--vela-border-soft,#303642);border-radius:8px;background:var(--vela-surface-overlay,#1e222d);margin-bottom:10px}.ict7-check .signal-light{width:25px;height:25px;flex:0 0 25px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff9,transparent 36%),var(--lamp);box-shadow:0 0 13px var(--glow),inset 0 0 5px #fff6}.ict7-check .signal[data-state=ready]{--lamp:#30c88b;--glow:#30c88b99}.ict7-check .signal[data-state=wait]{--lamp:#f2c94c;--glow:#f2c94c99}.ict7-check .signal[data-state=stop]{--lamp:#f36f78;--glow:#f36f7899}.ict7-check .signal b{font-size:13px;letter-spacing:.06em}.ict7-check .signal small{margin-left:auto;color:var(--vela-fg-muted,#9299a5);font-size:11px}
  .ict7-check .pattern-card{padding:8px 9px 6px;border:1px solid var(--vela-border-soft,#303642);border-radius:8px;margin-bottom:10px;background:var(--vela-surface-overlay,#1e222d)}.ict7-check .pattern-title{display:flex;justify-content:space-between;align-items:center}.ict7-check .pattern-title span{font-size:9px;font-weight:700;letter-spacing:.08em;color:var(--vela-fg-muted,#9299a5)}.ict7-check .pattern-card svg{display:block;width:100%;height:71px;overflow:visible}.ict7-check .pattern-node .node{fill:#171b24;stroke:#818996;stroke-width:1.5}.ict7-check .pattern-node .number{fill:#aab1bc;font-size:8px;font-weight:700;text-anchor:middle;dominant-baseline:middle}.ict7-check .pattern-node .node-label{fill:#9299a5;font-size:6px;font-weight:700;text-anchor:middle;letter-spacing:.05em}.ict7-check .pattern-node.done .node{fill:#253b36;stroke:#30c88b}.ict7-check .pattern-node.done .number,.ict7-check .pattern-node.done .node-label{fill:#d1d4dc}.ict7-check .pattern-node .glow{fill:transparent;stroke:transparent}.ict7-check .pattern-node.here .glow{fill:#f2c94c33;stroke:#f2c94c;stroke-width:1.5;filter:drop-shadow(0 0 4px #f2c94c)}.ict7-check .pattern-node.here .node{fill:#f2c94c;stroke:#fff2b0}.ict7-check .pattern-node.here .number{fill:#171b24}.ict7-check .pattern-card>small{display:block;text-align:center;color:#f2c94c;font-size:9px;line-height:1}
  .ict7-check .row,.ict7-check .step,.ict7-check .levels{display:grid;grid-template-columns:1fr auto;gap:7px;padding:8px 0;border-bottom:1px solid var(--vela-border-soft,#303642)}
  .ict7-check .row span,.ict7-check .step span,.ict7-check .levels span{color:var(--vela-fg-muted,#9299a5)}.ict7-check .step{grid-template-columns:75px 1fr}.ict7-check .step span{font-size:11px;text-align:right}
  .ict7-check .waiting{margin-top:12px;padding:10px;border:1px solid var(--vela-border-soft,#303642);border-radius:6px;background:var(--vela-surface-overlay,#1e222d)}
  .ict7-check .levels{grid-template-columns:1fr auto;margin-top:10px}.ict7-check .disclaimer{margin-top:15px;color:var(--vela-fg-muted,#9299a5);font-size:11px}
  </style><section class="ict7-check" aria-label="ICT 7 selected chart checklist">${setupBanner}<h3>ICT 7 checklist</h3><div class="sub">Selected chart · ${state.timeframe || '—'}</div><div class="bias-row">${biasCard('4H', state.directions.fourHour)}${biasCard('1H', state.directions.oneHour)}</div><div class="signal" data-state="${lampState}"><span class="signal-light" aria-hidden="true"></span><b>${state.status}</b>${signalDetail}</div>${pattern(direction, currentStep, completedStep)}${rows}<p class="disclaimer">Test scenario, not a prediction · No orders</p></section>`;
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
