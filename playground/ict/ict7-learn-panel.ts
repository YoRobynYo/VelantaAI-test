import { registerIcon, registerSidePanel } from '../../src/plugin';
import type { SidePanelHandle, WidgetContext } from '../../src/widget/contributions';
import type { Ict7Bar, Ict7Direction, Ict7PendingSweep, Ict7Route, Ict7TimeframeDirections } from './ict7-analysis';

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
  status: 'WAIT' | 'READY' | 'SIT OUT';
}

const emptyState: Ict7ChecklistState = {
  symbol: '', timeframe: '', bars: [], route: null, directions: { fourHour: null, oneHour: null, daily: null }, waitingFor: 'No recent sweep', status: 'WAIT',
};
const panels = new Set<{ ctx: WidgetContext; body: HTMLElement; state: Ict7ChecklistState }>();

function dir(value: Ict7Direction | null | undefined): string {
  return value === 'bullish' ? 'UP' : value === 'bearish' ? 'DOWN' : '—';
}
function timePrice(bars: readonly Ict7Bar[], index: number | undefined, price: number | undefined): string {
  if (index === undefined || price === undefined) return '❌';
  const bar = bars[index];
  const when = bar ? new Date(bar.time).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
  return `✅ ${when} · ${price}`;
}
function render(body: HTMLElement, state: Ict7ChecklistState): void {
  const route = state.route;
  const result = (ok: boolean, text: string) => `${ok ? '✅' : '❌'} ${text}`;
  const rows = [
    `<div class="row"><span>4h direction</span><b>${dir(state.directions.fourHour)}</b></div>`,
    `<div class="row"><span>1h direction</span><b>${dir(state.directions.oneHour)}</b></div>`,
    `<div class="row"><span>Daily direction</span><b>${dir(state.directions.daily)}</b></div>`,
    `<div class="step"><b>${result(!!route || !!state.pendingSweep, 'Sweep')}</b><span>${route ? timePrice(state.bars, route.sweepIndex, route.sweepWickPrice) : state.pendingSweep ? timePrice(state.bars, state.pendingSweep.sweepIndex, state.pendingSweep.sweepPrice) : '❌'}</span></div>`,
    `<div class="step"><b>${result(!!route, 'CHoCH')}</b><span>${route ? timePrice(state.bars, route.chochIndex, route.chochPrice) : '❌'}</span></div>`,
    `<div class="step"><b>${result(!!route && route.fvgReturnIndex !== undefined, 'Return')}</b><span>${route?.fvgReturnIndex !== undefined ? timePrice(state.bars, route.fvgReturnIndex, route.fvg ? (route.fvg.low + route.fvg.high) / 2 : undefined) : '❌'}</span></div>`,
    state.waitingFor === 'Cancelled'
      ? '<div class="waiting"><b>Cancelled</b></div>'
      : `<div class="waiting"><b>Waiting for:</b> ${state.waitingFor}</div>`,
    route ? `<div class="levels"><span>Target</span><b>${route.targetPrice}</b><span>Cancel close</span><b>${route.invalidationPrice}</b></div>` : '',
  ].join('');
  body.innerHTML = `<style>
  .ict7-check{box-sizing:border-box;padding:14px;color:var(--vela-fg,#d1d4dc);font:12px/1.5 var(--vela-font-family,Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif)}
  .ict7-check *{box-sizing:border-box}.ict7-check h3{margin:0 0 5px;font-size:14px}.ict7-check .sub{color:var(--vela-fg-muted,#9299a5);font-size:11px;margin-bottom:12px}
  .ict7-check .row,.ict7-check .step,.ict7-check .levels{display:grid;grid-template-columns:1fr auto;gap:7px;padding:8px 0;border-bottom:1px solid var(--vela-border-soft,#303642)}
  .ict7-check .row span,.ict7-check .step span,.ict7-check .levels span{color:var(--vela-fg-muted,#9299a5)}.ict7-check .step{grid-template-columns:75px 1fr}.ict7-check .step span{font-size:11px;text-align:right}
  .ict7-check .waiting{margin-top:12px;padding:10px;border:1px solid var(--vela-border-soft,#303642);border-radius:6px;background:var(--vela-surface-overlay,#1e222d)}
  .ict7-check .levels{grid-template-columns:1fr auto;margin-top:10px}.ict7-check .disclaimer{margin-top:15px;color:var(--vela-fg-muted,#9299a5);font-size:11px}
  </style><section class="ict7-check" aria-label="ICT 7 selected chart checklist"><h3>ICT 7 checklist</h3><div class="sub">Selected chart · ${state.status}</div>${rows}<p class="disclaimer">Test scenario, not a prediction · No orders</p></section>`;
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
