import { msg, registerIcon, registerSidePanel } from '../src/plugin';
import type { Vela } from '../src/Vela';
import type { OHLCV } from '../src/core/model/ohlcv';
import type { SerializedDrawing } from '../src/core/drawings/Drawing';
import { textOf } from '../src/core/i18n/text';
import { timeframeToMs } from '../src/data/timeframe';
import type { DockedStrip, SidePanelHandle, WidgetContext } from '../src/widget/contributions';
import type { WorkspaceWidgetContext } from '../src/workspace/context';
import {
    cancelPaperOrder,
    closePaperPosition,
    createPaperAccount,
    DEFAULT_PAPER_BALANCE,
    loadPaperAccount,
    paperBuyingPower,
    paperEquity,
    paperQuantityForNotional,
    paperRemainingQuantity,
    placePaperOrder,
    savePaperAccount,
    setPaperBrackets,
    updatePaperAccountOnBar,
    validatePaperBracketLevels,
    type PaperAccount,
    type PaperTakeProfitLevel,
} from './paper-account';
import { duplicatePositionPlanIds, findPositionPlanDrawing, isPositionPlanDrawing as isPositionPlan, PositionPlanDismissals, positionPlanLabel } from './trade-ticket-preview';

const PANEL_ID = 'playground.trade-ticket';
const ICON_ID = 'playground.trade';
const STOP_COLOR = '#f5a623';
const TARGET_COLOR = '#089981';
const ENTRY_COLOR = '#2962ff';
const DEFAULT_PLAN_LEVEL_FRACTION = 0.0015;
/** Default shares for extra TP levels: TP2 50%, TP3 20%, TP4 10% (then 10% each). */
const EXTRA_TP_DEFAULT_FRACTIONS = [0.5, 0.2, 0.1];
const MAX_EXTRA_TP_LEVELS = 6;
const ICON = '<svg viewBox="0 0 16 16" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M2.25 12.75h11.5M3.25 10.25l2.5-2.5 2 1.5 4-5"/><path d="M9.75 4.25h2v2"/></svg>';

const CSS = `
.vela-trade-ticket, .vela-paper-trading-strip {
    --trade-line: var(--vela-border-soft, #303642);
    --trade-text: var(--vela-fg, #d1d4dc);
    --trade-muted: var(--vela-fg-muted, #8b929e);
    --trade-surface: var(--vela-surface-overlay, #1e222d);
    --trade-accent: var(--vela-accent, #2962ff);
    --trade-danger: var(--vela-danger, #f23645);
    color: var(--trade-text); font: 12px/1.45 var(--vela-font-family, Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
}
.vela-trade-ticket { box-sizing: border-box; display: flex; flex-direction: column; gap: 12px; min-height: 100%; padding: 12px; }
.vela-paper-trading-strip { box-sizing: border-box; display: flex; flex-direction: column; gap: 9px; max-height: 230px; min-width: 0; overflow: auto; padding: 9px 12px; border-top: 1px solid var(--trade-line); background: var(--vela-surface, #151922); }
.vela-trade-ticket *, .vela-trade-ticket *::before, .vela-trade-ticket *::after, .vela-paper-trading-strip *, .vela-paper-trading-strip *::before, .vela-paper-trading-strip *::after { box-sizing: border-box; }
.vela-trade-ticket .trade-row, .vela-paper-trading-strip .trade-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.vela-trade-ticket .trade-pill, .vela-paper-trading-strip .trade-pill { border: 1px solid color-mix(in srgb, var(--trade-accent) 45%, var(--trade-line)); border-radius: 999px; color: var(--trade-accent); font-size: 10px; font-weight: 700; letter-spacing: .08em; padding: 2px 8px; text-transform: uppercase; }
.vela-trade-ticket .trade-market, .vela-paper-trading-strip .trade-account, .vela-paper-trading-strip .trade-card { display: grid; gap: 7px; padding: 9px; border: 1px solid var(--trade-line); border-radius: 8px; background: var(--trade-surface); }
.vela-trade-ticket .trade-market-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.vela-trade-ticket .trade-market-symbol { overflow: hidden; font-weight: 700; text-overflow: ellipsis; white-space: nowrap; }
.vela-trade-ticket .trade-price { font: 600 14px/1.2 ui-monospace, SFMono-Regular, Menlo, monospace; }
.vela-trade-ticket .trade-caption, .vela-paper-trading-strip .trade-caption, .vela-paper-trading-strip .trade-muted { color: var(--trade-muted); font-size: 10px; }
.vela-paper-trading-strip .paper-strip-header { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.vela-paper-trading-strip .paper-metrics { display: grid; grid-template-columns: repeat(5, minmax(110px, 1fr)); gap: 12px; padding: 8px 12px; border: 1px solid var(--trade-line); border-radius: 999px; background: var(--trade-surface); }
.vela-paper-trading-strip .paper-metric { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; min-width: 0; }
.vela-paper-trading-strip .paper-metric strong { overflow: hidden; font: 600 12px ui-monospace, SFMono-Regular, Menlo, monospace; text-overflow: ellipsis; white-space: nowrap; }
.vela-paper-trading-strip .paper-tabs { display: flex; align-items: center; gap: 5px; overflow-x: auto; }
.vela-paper-trading-strip .paper-tabs button { min-height: 30px; border: 0; border-radius: 999px; background: transparent; color: var(--trade-muted); cursor: pointer; font: inherit; padding: 0 12px; white-space: nowrap; }
.vela-paper-trading-strip .paper-tabs button[aria-selected="true"] { background: var(--trade-text); color: var(--vela-bg, #11141b); }
.vela-paper-trading-strip .paper-tab-panel { min-height: 34px; }
.vela-paper-trading-strip .trade-account-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.vela-paper-trading-strip .trade-account-cell { display: grid; gap: 2px; }
.vela-paper-trading-strip .trade-account-cell strong { font: 600 13px ui-monospace, SFMono-Regular, Menlo, monospace; }
.vela-trade-ticket .trade-side { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; }
.vela-trade-ticket .trade-side button, .vela-trade-ticket .trade-button, .vela-paper-trading-strip .trade-button { min-height: 38px; border: 1px solid var(--trade-line); border-radius: 6px; background: transparent; color: var(--trade-text); cursor: pointer; font: inherit; font-weight: 700; padding: 0 9px; }
.vela-trade-ticket .trade-side button[data-side="buy"] { color: #20b99a; }
.vela-trade-ticket .trade-side button[data-side="sell"] { color: var(--trade-danger); }
.vela-trade-ticket .trade-side button[aria-pressed="true"][data-side="buy"] { border-color: #089981; background: color-mix(in srgb, #089981 18%, transparent); }
.vela-trade-ticket .trade-side button[aria-pressed="true"][data-side="sell"] { border-color: var(--trade-danger); background: color-mix(in srgb, var(--trade-danger) 16%, transparent); }
.vela-trade-ticket .trade-type { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; padding: 3px; border-radius: 7px; background: var(--trade-surface); }
.vela-trade-ticket .trade-type button { min-height: 32px; border: 0; border-radius: 5px; background: transparent; color: var(--trade-muted); cursor: pointer; font: inherit; }
.vela-trade-ticket .trade-type button[aria-pressed="true"] { background: var(--trade-line); color: var(--trade-text); font-weight: 700; }
.vela-trade-ticket .trade-button-primary { width: 100%; min-height: 42px; border-color: var(--trade-accent); background: var(--trade-accent); color: #fff; font-size: 13px; }
.vela-trade-ticket .trade-button-primary[data-side="buy"] { border-color: #089981; background: #089981; }
.vela-trade-ticket .trade-button-primary[data-side="sell"] { border-color: var(--trade-danger); background: var(--trade-danger); }
.vela-trade-ticket .trade-button-danger, .vela-paper-trading-strip .trade-button-danger { border-color: color-mix(in srgb, var(--trade-danger) 55%, var(--trade-line)); color: var(--trade-danger); }
.vela-trade-ticket .trade-button:disabled, .vela-paper-trading-strip .trade-button:disabled { cursor: not-allowed; opacity: .5; }
.vela-trade-ticket .trade-field, .vela-paper-trading-strip .trade-field { display: grid; min-width: 0; gap: 5px; color: var(--trade-muted); font-size: 11px; }
.vela-trade-ticket .trade-input, .vela-trade-ticket .trade-select, .vela-paper-trading-strip .trade-input { width: 100%; min-width: 0; height: 36px; border: 1px solid var(--trade-line); border-radius: 6px; background: var(--trade-surface); color: var(--trade-text); padding: 0 8px; font: 12px ui-monospace, SFMono-Regular, Menlo, monospace; }
.vela-trade-ticket .trade-input:focus, .vela-trade-ticket .trade-select:focus, .vela-paper-trading-strip .trade-input:focus { outline: 2px solid color-mix(in srgb, var(--trade-accent) 70%, transparent); outline-offset: 1px; }
.vela-trade-ticket .trade-quantity-row { display: grid; grid-template-columns: 1fr auto; align-items: end; gap: 8px; }
.vela-trade-ticket .trade-mini, .vela-paper-trading-strip .trade-mini { min-height: 28px; padding: 0 5px; border: 0; background: none; color: var(--trade-accent); cursor: pointer; font: inherit; font-size: 11px; text-decoration: underline; }
.vela-trade-ticket .trade-estimate-row, .vela-paper-trading-strip .trade-estimate-row { display: flex; justify-content: space-between; gap: 8px; color: var(--trade-muted); font-size: 11px; }
.vela-trade-ticket .trade-estimate-row span:last-child, .vela-paper-trading-strip .trade-estimate-row span:last-child { text-align: right; color: var(--trade-text); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.vela-trade-ticket .trade-order-summary { display: grid; gap: 7px; padding: 9px; border-radius: 7px; background: var(--trade-surface); }
.vela-trade-ticket .trade-feedback { min-height: 14px; color: var(--trade-danger); font-size: 11px; }
.vela-trade-ticket .trade-exit-row { display: grid; grid-template-columns: auto 1fr 1fr; gap: 6px; align-items: center; }
.vela-trade-ticket .trade-exit-check { display: flex; align-items: center; gap: 5px; font-size: 11px; font-weight: 700; }
.vela-trade-ticket .trade-exit-row .trade-input { height: 30px; }
.vela-trade-ticket .trade-input.bad { outline: 2px solid var(--trade-danger); outline-offset: 0; }
.vela-trade-ticket .trade-rr { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.vela-trade-ticket .trade-add-level { width: 100%; min-height: 30px; border: 1px dashed color-mix(in srgb, var(--trade-accent) 55%, var(--trade-line)); border-radius: 6px; background: transparent; color: var(--trade-accent); cursor: pointer; font: inherit; font-size: 11px; font-weight: 700; padding: 0 9px; }
.vela-trade-ticket .trade-add-level:disabled { cursor: not-allowed; opacity: .5; }
.vela-trade-ticket .trade-tp-remove { min-height: 28px; padding: 0 5px; border: 0; background: none; color: var(--trade-danger); cursor: pointer; font: inherit; font-size: 11px; }
.vela-paper-trading-strip .trade-position-pnl[data-negative="true"] { color: var(--trade-danger); }
.vela-paper-trading-strip .trade-position-pnl[data-negative="false"] { color: #20b99a; }
.vela-paper-trading-strip .trade-level-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 0; border-top: 1px solid var(--trade-line); }
.vela-paper-trading-strip .trade-level-label { display: flex; align-items: center; gap: 6px; font-size: 11px; }
.vela-paper-trading-strip .trade-level-label strong { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.vela-paper-trading-strip .trade-level-dot { width: 8px; height: 8px; border-radius: 50%; }
.vela-paper-trading-strip .trade-level-dot.stop { background: ${STOP_COLOR}; }
.vela-paper-trading-strip .trade-level-dot.target { background: ${TARGET_COLOR}; }
.vela-paper-trading-strip .trade-settings { border-top: 1px solid var(--trade-line); padding-top: 8px; }
.vela-paper-trading-strip .trade-settings summary { color: var(--trade-muted); cursor: pointer; font-size: 11px; }
.vela-paper-trading-strip .trade-settings-body { display: grid; gap: 8px; padding-top: 9px; }
.vela-paper-trading-strip .trade-history { display: grid; gap: 6px; }
.vela-paper-trading-strip .trade-history-row { display: flex; justify-content: space-between; gap: 8px; color: var(--trade-muted); font-size: 10px; }
.vela-paper-trading-strip .trade-history-row span:last-child { color: var(--trade-text); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.vela-paper-trading-strip .trade-disclaimer { margin: 0; padding-top: 6px; border-top: 1px solid var(--trade-line); color: var(--trade-muted); font-size: 10px; }
@media (max-width: 760px) { .vela-paper-trading-strip .paper-metrics { grid-template-columns: repeat(2, minmax(120px, 1fr)); border-radius: 9px; } }
`;

function formatNumber(value: number): string {
    return value.toLocaleString(undefined, { maximumFractionDigits: 8 });
}

function formatMoney(value: number): string {
    const sign = value < 0 ? '-' : '';
    return `${sign}$${Math.abs(value).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function readNumber(input: HTMLInputElement): number | undefined {
    if (input.value.trim() === '') return undefined;
    const value = Number(input.value);
    return Number.isFinite(value) && value > 0 ? value : undefined;
}

function storageFor(body: HTMLElement): Storage | null {
    try {
        return body.ownerDocument.defaultView?.localStorage ?? null;
    } catch {
        return null;
    }
}

interface PositionPlanLevels {
    entry: number;
    stopLoss: number;
    takeProfit: number;
    extraTakeProfits?: number[];
}

function positionPlanLevels(drawing: SerializedDrawing | undefined): PositionPlanLevels | null {
    const anchors = drawing?.anchors ?? [];
    const [entry, stop, target] = anchors;
    if (!entry || !stop || !target) return null;
    if ([entry.price, stop.price, target.price].some((price) => !Number.isFinite(price) || price <= 0)) return null;
    const extras = anchors.slice(3).map((a) => a.price).filter((price) => Number.isFinite(price) && price > 0);
    return { entry: entry.price, stopLoss: stop.price, takeProfit: target.price, ...(extras.length ? { extraTakeProfits: extras } : {}) };
}

/** Panel state for extra TP levels: price + share of the original position (0–1). */
interface ExtraTpState {
    price: number;
    fraction: number;
    active: boolean;
    moved: boolean;
}

function levelName(level: 'stopLoss' | 'takeProfit'): string {
    return level === 'stopLoss' ? 'STOP LOSS' : 'TAKE PROFIT';
}

function isTradeLine(drawing: SerializedDrawing, symbol: string, level: 'stopLoss' | 'takeProfit'): boolean {
    const label = drawing.text?.value;
    const currentPrefix = `PAPER ${levelName(level)} · ${symbol}`;
    const legacyPrefix = `${levelName(level)} · ${symbol}`;
    return Boolean(label && (label === currentPrefix || label.startsWith(`${currentPrefix} ·`)
        || label === legacyPrefix || label.startsWith(`${legacyPrefix} ·`)));
}

function isPaperTradeLine(drawing: SerializedDrawing): boolean {
    const label = drawing.text?.value ?? '';
    return label.startsWith('PAPER STOP LOSS · ') || label.startsWith('PAPER TAKE PROFIT · ')
        || label.startsWith('STOP LOSS · ') || label.startsWith('TAKE PROFIT · ');
}

function defaultLevelAt(side: 'long' | 'short', entryPrice: number, level: 'stopLoss' | 'takeProfit'): number {
    const direction = side === 'long' ? 1 : -1;
    const fraction = level === 'stopLoss' ? -direction : direction;
    return Math.max(Number.MIN_VALUE, entryPrice * (1 + fraction * DEFAULT_PLAN_LEVEL_FRACTION));
}

/** Register the playground's local-only simulator. No live order service is imported or called. */
export function registerTradeTicket(): () => void {
    registerIcon(ICON_ID, ICON);
    return registerSidePanel({
        id: PANEL_ID,
        title: 'Trade',
        icon: ICON_ID,
        order: 10,
        width: 340,
        minWidth: 300,
        maxWidth: 460,
        resizable: true,
        placement: 'column',
        mount(ctx: WidgetContext, body: HTMLElement): SidePanelHandle {
            const style = body.ownerDocument.createElement('style');
            style.textContent = CSS;

            const panel = body.ownerDocument.createElement('section');
            panel.className = 'vela-trade-ticket';
            panel.setAttribute('aria-label', 'Paper order ticket');
            panel.innerHTML = `
                <div class="trade-row"><strong>Order</strong><span class="trade-pill">PAPER</span></div>
                <div class="trade-market" aria-live="polite">
                    <div class="trade-market-top"><span class="trade-market-symbol" data-role="market-symbol"></span><strong class="trade-price" data-role="market-price">Waiting for candle</strong></div>
                    <span class="trade-caption">Latest chart candle · simulated price</span>
                </div>
                <p class="trade-caption" data-role="order-status" role="status" hidden></p>
                <div data-role="order-form">
                    <div class="trade-side" role="group" aria-label="Paper order side">
                        <button type="button" data-side="buy" aria-pressed="true">Buy / Long</button>
                        <button type="button" data-side="sell" aria-pressed="false">Sell / Short</button>
                    </div>
                    <div class="trade-type" role="group" aria-label="Order type">
                        <button type="button" data-order-type="market" aria-pressed="true">Market</button>
                        <button type="button" data-order-type="limit" aria-pressed="false">Limit</button>
                    </div>
                    <select class="trade-select" data-field="type" aria-label="Paper order type" hidden>
                        <option value="market">Market</option>
                        <option value="limit">Limit</option>
                    </select>
                    <label class="trade-field" data-role="entry-label" hidden>Limit price
                        <input class="trade-input" data-field="entry" type="number" min="0" step="any" inputmode="decimal" autocomplete="off" placeholder="Limit price">
                    </label>
                    <div class="trade-quantity-row">
                        <label class="trade-field">Trade value · quote units
                            <input class="trade-input" data-field="trade-value" type="number" min="0" step="any" inputmode="decimal" autocomplete="off" placeholder="100">
                        </label>
                        <button class="trade-mini" data-role="max-size" type="button">Use max</button>
                    </div>
                    <div class="trade-order-summary">
                        <div class="trade-estimate-row"><span>Trade value (1×)</span><span data-role="notional">—</span></div>
                        <div class="trade-estimate-row"><span>Available</span><span data-role="order-buying-power">$500.00</span></div>
                        <div class="trade-estimate-row"><span data-role="plan-entry-label"></span><span data-role="plan-entry">—</span></div>
                        <div class="trade-estimate-row"><span data-role="plan-stop-label"></span><span data-role="plan-stop">—</span></div>
                        <div class="trade-estimate-row"><span data-role="plan-target-label"></span><span data-role="plan-target">—</span></div>
                        <div class="trade-exit-row">
                            <label class="trade-exit-check"><input type="checkbox" data-field="tp-on"> TP</label>
                            <input class="trade-input" data-field="tp-pct" type="number" min="0" step="any" inputmode="decimal" placeholder="TP %" aria-label="Take profit percent">
                            <input class="trade-input" data-field="tp-price" type="number" min="0" step="any" inputmode="decimal" placeholder="TP price" aria-label="Take profit price">
                        </div>
                        <div class="trade-exit-row">
                            <label class="trade-exit-check"><input type="checkbox" data-field="sl-on"> SL</label>
                            <input class="trade-input" data-field="sl-pct" type="number" min="0" step="any" inputmode="decimal" placeholder="SL %" aria-label="Stop loss percent">
                            <input class="trade-input" data-field="sl-price" type="number" min="0" step="any" inputmode="decimal" placeholder="SL price" aria-label="Stop loss price">
                        </div>
                        <div data-role="extra-tp-rows"></div>
                        <button class="trade-add-level" data-role="add-tp-level" type="button">+ Add level</button>
                        <div class="trade-estimate-row"><span>Risk / reward</span><span class="trade-rr" data-role="plan-rr">—</span></div>
                    </div>
                    <p class="trade-caption" data-role="plan-caption"></p>
                    <div class="trade-feedback" data-role="feedback" role="alert"></div>
                    <button class="trade-button trade-button-primary" data-role="place-order" data-side="buy" type="button">Buy / long</button>
                </div>
            `;
            const accountStrip = body.ownerDocument.createElement('section');
            accountStrip.className = 'vela-paper-trading-strip';
            accountStrip.setAttribute('aria-label', 'Paper Trading account');
            accountStrip.innerHTML = `
                <div class="paper-strip-header">
                    <div class="trade-row"><strong>Paper Trading</strong><span class="trade-pill">SIMULATED · LOCAL</span></div>
                    <button class="trade-mini" data-role="toggle-account" type="button" aria-expanded="true">Hide</button>
                </div>
                <div data-role="account-content">
                    <div class="paper-metrics">
                        <div class="paper-metric"><span class="trade-muted">Starting balance</span><strong data-role="starting-balance">$500.00</strong></div>
                        <div class="paper-metric"><span class="trade-muted">Equity</span><strong data-role="equity">$500.00</strong></div>
                        <div class="paper-metric"><span class="trade-muted">Unrealized P/L</span><strong data-role="unrealized">+$0.00</strong></div>
                        <div class="paper-metric"><span class="trade-muted">Realized P/L</span><strong data-role="realized">+$0.00</strong></div>
                        <div class="paper-metric"><span class="trade-muted">Available · 1×</span><strong data-role="buying-power">$500.00</strong></div>
                    </div>
                    <div class="paper-tabs" role="tablist" aria-label="Paper account activity">
                        <button type="button" role="tab" data-account-tab="positions" aria-selected="true">Positions</button>
                        <button type="button" role="tab" data-account-tab="orders" aria-selected="false">Orders</button>
                        <button type="button" role="tab" data-account-tab="history" aria-selected="false">Trade history</button>
                    </div>
                    <section class="paper-tab-panel" role="tabpanel" data-account-view="positions">
                        <p class="trade-caption" data-role="empty-position">No open positions.</p>
                        <div class="trade-card" data-role="position-card" hidden>
                            <div class="trade-row"><strong data-role="position-title">Open position</strong><span data-role="position-side"></span></div>
                            <div class="trade-estimate-row"><span>Size · entry / mark</span><span data-role="position-details"></span></div>
                            <div class="trade-estimate-row"><span>Unrealized P/L</span><strong class="trade-position-pnl" data-role="position-pnl"></strong></div>
                            <div class="trade-level-row"><span class="trade-level-label"><i class="trade-level-dot stop"></i>Stop loss <strong data-role="stop-price">—</strong></span><button class="trade-mini" data-role="stop-action" type="button">+ Add line</button></div>
                            <div class="trade-level-row"><span class="trade-level-label"><i class="trade-level-dot target"></i>Take profit <strong data-role="target-price">—</strong></span><button class="trade-mini" data-role="target-action" type="button">+ Add line</button></div>
                            <div data-role="position-extra-tps"></div>
                            <span class="trade-caption" data-role="position-warning">Drag the TP and SL dots to adjust their prices; paper brackets update here.</span>
                            <button class="trade-button trade-button-danger" data-role="close-position" type="button">Close paper position</button>
                        </div>
                    </section>
                    <section class="paper-tab-panel" role="tabpanel" data-account-view="orders" hidden>
                        <p class="trade-caption" data-role="empty-orders">No pending orders.</p>
                        <div class="trade-card" data-role="pending-card" hidden>
                            <div class="trade-row"><strong>Pending limit order</strong><button class="trade-mini" data-role="cancel-order" type="button">Cancel</button></div>
                            <div data-role="pending-description"></div>
                            <span class="trade-caption">A later candle touching the limit simulates the fill.</span>
                        </div>
                    </section>
                    <section class="paper-tab-panel" role="tabpanel" data-account-view="history" hidden>
                        <p class="trade-caption" data-role="empty-history">No completed paper trades.</p>
                        <div class="trade-history" data-role="history"></div>
                    </section>
                    <details class="trade-settings">
                        <summary>Account settings</summary>
                        <div class="trade-settings-body">
                            <label class="trade-field">Reset starting balance ($ / quote units)
                                <input class="trade-input" data-field="reset-balance" type="number" min="1" step="any" value="${DEFAULT_PAPER_BALANCE}" inputmode="decimal">
                            </label>
                            <button class="trade-button" data-role="reset-account" type="button">Reset paper account</button>
                            <span class="trade-caption">Reset clears positions, pending orders and paper history.</span>
                        </div>
                    </details>
                    <p class="trade-disclaimer">Paper only · no live orders, leverage or fees. BTCUSDT uses USDT (about USD); other quote currencies are not converted. Simulated fills use candle OHLC and can differ from live execution.</p>
                </div>
            `;
            let undockAccountStrip: DockedStrip | null = null;
            let destroyed = false;
            body.replaceChildren(style, panel);
            queueMicrotask(() => {
                if (!destroyed && !undockAccountStrip) {
                    undockAccountStrip = ctx.dockStrip(accountStrip, { position: 'above-bottombar' });
                }
            });

            const query = <T extends HTMLElement>(selector: string): T => {
                const element = panel.querySelector<T>(selector);
                if (!element) throw new Error(`Paper ticket is missing ${selector}`);
                return element;
            };
            const queryAccount = <T extends HTMLElement>(selector: string): T => {
                const element = accountStrip.querySelector<T>(selector);
                if (!element) throw new Error(`Paper account strip is missing ${selector}`);
                return element;
            };
            const marketSymbolEl = query<HTMLElement>('[data-role="market-symbol"]');
            const marketPriceEl = query<HTMLElement>('[data-role="market-price"]');
            const orderStatusEl = query<HTMLElement>('[data-role="order-status"]');
            const startingBalanceEl = queryAccount<HTMLElement>('[data-role="starting-balance"]');
            const equityEl = queryAccount<HTMLElement>('[data-role="equity"]');
            const unrealizedEl = queryAccount<HTMLElement>('[data-role="unrealized"]');
            const buyingPowerEl = queryAccount<HTMLElement>('[data-role="buying-power"]');
            const realizedEl = queryAccount<HTMLElement>('[data-role="realized"]');
            const positionCard = queryAccount<HTMLElement>('[data-role="position-card"]');
            const emptyPositionEl = queryAccount<HTMLElement>('[data-role="empty-position"]');
            const positionTitle = queryAccount<HTMLElement>('[data-role="position-title"]');
            const positionSideEl = queryAccount<HTMLElement>('[data-role="position-side"]');
            const positionDetailsEl = queryAccount<HTMLElement>('[data-role="position-details"]');
            const positionPnlEl = queryAccount<HTMLElement>('[data-role="position-pnl"]');
            const positionWarningEl = queryAccount<HTMLElement>('[data-role="position-warning"]');
            const stopPriceEl = queryAccount<HTMLElement>('[data-role="stop-price"]');
            const targetPriceEl = queryAccount<HTMLElement>('[data-role="target-price"]');
            const stopAction = queryAccount<HTMLButtonElement>('[data-role="stop-action"]');
            const targetAction = queryAccount<HTMLButtonElement>('[data-role="target-action"]');
            const closeButton = queryAccount<HTMLButtonElement>('[data-role="close-position"]');
            const pendingCard = queryAccount<HTMLElement>('[data-role="pending-card"]');
            const emptyOrdersEl = queryAccount<HTMLElement>('[data-role="empty-orders"]');
            const pendingDescription = queryAccount<HTMLElement>('[data-role="pending-description"]');
            const cancelButton = queryAccount<HTMLButtonElement>('[data-role="cancel-order"]');
            const typeInput = query<HTMLSelectElement>('[data-field="type"]');
            const entryLabel = query<HTMLLabelElement>('[data-role="entry-label"]');
            const tradeValueInput = query<HTMLInputElement>('[data-field="trade-value"]');
            const entryInput = query<HTMLInputElement>('[data-field="entry"]');
            const notionalEl = query<HTMLElement>('[data-role="notional"]');
            const orderBuyingPowerEl = query<HTMLElement>('[data-role="order-buying-power"]');
            const planEntryLabel = query<HTMLElement>('[data-role="plan-entry-label"]');
            const planStopLabel = query<HTMLElement>('[data-role="plan-stop-label"]');
            const planTargetLabel = query<HTMLElement>('[data-role="plan-target-label"]');
            const planEntryEl = query<HTMLElement>('[data-role="plan-entry"]');
            const planStopEl = query<HTMLElement>('[data-role="plan-stop"]');
            const planTargetEl = query<HTMLElement>('[data-role="plan-target"]');
            const planRrEl = query<HTMLElement>('[data-role="plan-rr"]');
            const tpOnInput = query<HTMLInputElement>('[data-field="tp-on"]');
            const tpPctInput = query<HTMLInputElement>('[data-field="tp-pct"]');
            const tpPriceInput = query<HTMLInputElement>('[data-field="tp-price"]');
            const slOnInput = query<HTMLInputElement>('[data-field="sl-on"]');
            const slPctInput = query<HTMLInputElement>('[data-field="sl-pct"]');
            const slPriceInput = query<HTMLInputElement>('[data-field="sl-price"]');
            const extraTpRowsEl = query<HTMLElement>('[data-role="extra-tp-rows"]');
            const addTpLevelButton = query<HTMLButtonElement>('[data-role="add-tp-level"]');
            const positionExtraTpsEl = queryAccount<HTMLElement>('[data-role="position-extra-tps"]');
            const planCaption = query<HTMLElement>('[data-role="plan-caption"]');
            const feedbackEl = query<HTMLElement>('[data-role="feedback"]');
            const placeButton = query<HTMLButtonElement>('[data-role="place-order"]');
            const maxSizeButton = query<HTMLButtonElement>('[data-role="max-size"]');
            const resetBalanceInput = queryAccount<HTMLInputElement>('[data-field="reset-balance"]');
            const resetButton = queryAccount<HTMLButtonElement>('[data-role="reset-account"]');
            const historyEmptyEl = queryAccount<HTMLElement>('[data-role="empty-history"]');
            const historyEl = queryAccount<HTMLElement>('[data-role="history"]');
            const accountContent = queryAccount<HTMLElement>('[data-role="account-content"]');
            const accountToggle = queryAccount<HTMLButtonElement>('[data-role="toggle-account"]');

            const storage = storageFor(body);
            let account: PaperAccount = loadPaperAccount(storage);
            let side: 'buy' | 'sell' = 'buy';
            let lastBar: OHLCV | null = null;
            let activeChart: Vela | null = null;
            const planDismissals = new PositionPlanDismissals();
            // One live price per symbol, shared by every chart showing that symbol: in
            // multi-screen, each cell's own last bar can land a moment apart (different
            // timeframes), so the Market tags disagreed. Every bound chart feeds this
            // cache and the preview always reads the newest value for the symbol.
            const livePrices = new Map<string, { close: number; time: number }>();
            let offBar: (() => void) | undefined;
            let offMarket: (() => void) | undefined;
            let offDrawingEdit: (() => void) | undefined;
            let offDrawingClick: (() => void) | undefined;
            let offDrawingRemoved: (() => void) | undefined;
            let offDrawingHistory: (() => void) | undefined;
            let planDrawingId: string | null = null;
            let knownPlanLevels: PositionPlanLevels | null = null;
            let knownPlanTimes: [number, number, number] | null = null;
            let syncingDrawing = false;
            let resetArmed = false;
            // Preview-only TP/SL toggles. They follow the panel checkboxes and chart minus
            // buttons; an open paper position always shows its real brackets as active.
            let previewStopActive = false;
            let previewTargetActive = false;
            // Extra TP levels (TP2, TP3…). Each has its own price + share of the position.
            let extraTps: ExtraTpState[] = [];
            let extraTpRowEls: Array<{ on: HTMLInputElement; pct: HTMLInputElement; price: HTMLInputElement }> = [];

            const entryPrice = (): number | undefined => typeInput.value === 'market' ? lastBar?.close : readNumber(entryInput);
            /** The one shared live close for `symbol` — the newest bar any bound chart saw. */
            const livePriceFor = (symbol: string): number | undefined => {
                const cached = livePrices.get(symbol);
                if (cached) return cached.close;
                return symbol === ctx.symbol ? lastBar?.close : undefined;
            };
            const accountMark = (): number | undefined => account.position?.symbol === ctx.symbol ? livePriceFor(ctx.symbol) : undefined;
            const drawings = (): SerializedDrawing[] => activeChart?.drawings.all() ?? [];
            const findPlan = (symbol = ctx.symbol): SerializedDrawing | undefined => findPositionPlanDrawing(drawings(), symbol, planDrawingId);
            // Every chart in the shell: the workspace context lists all cells (the
            // single-chart widget context has no `cells`, so it degrades to the active
            // chart alone). Used to keep the preview on the selected chart only and to
            // feed the shared live price from every same-symbol chart.
            const allCharts = (): Vela[] => {
                const cells = (ctx as WorkspaceWidgetContext).cells;
                return Array.isArray(cells) && cells.length > 0 ? cells.map((c) => c.chart) : (activeChart ? [activeChart] : []);
            };
            const removeDuplicatePlans = (chart: Vela, preferredId?: string | null): void => {
                for (const id of duplicatePositionPlanIds(chart.drawings.all(), preferredId)) chart.drawings.remove(id);
            };
            const planProps = (drawing: SerializedDrawing | undefined): Record<string, unknown> => drawing?.props ?? {};
            const levelInvalid = (sideValue: 'buy' | 'sell', entry: number, level: 'stopLoss' | 'takeProfit', price: number): boolean => {
                try {
                    validatePaperBracketLevels(sideValue, entry, level === 'stopLoss' ? price : undefined, level === 'takeProfit' ? price : undefined);
                    return false;
                } catch {
                    return true;
                }
            };
            const extraTpTotalFraction = (): number => extraTps.reduce((sum, level) => sum + level.fraction, 0);
            const extrasOver100 = (): boolean => previewTargetActive && extraTpTotalFraction() > 1 + 1e-9;
            const hasInvalidPreview = (levels: PositionPlanLevels | null): boolean => {
                if (!levels || account.position) return false;
                const buySell = side === 'buy' ? 'buy' : 'sell';
                return extrasOver100()
                    || (previewStopActive && levelInvalid(buySell, levels.entry, 'stopLoss', levels.stopLoss))
                    || (previewTargetActive && levelInvalid(buySell, levels.entry, 'takeProfit', levels.takeProfit));
            };
            const selectSide = (value: 'buy' | 'sell'): void => {
                side = value;
                for (const choice of panel.querySelectorAll<HTMLButtonElement>('.trade-side [data-side]')) {
                    choice.setAttribute('aria-pressed', String(choice.dataset.side === side));
                }
            };

            const persist = (): void => savePaperAccount(account, storage);
            const setFeedback = (message = ''): void => { feedbackEl.textContent = message; };

            const rebuildExtraTpRows = (): void => {
                extraTpRowsEl.replaceChildren();
                extraTpRowEls = [];
                const doc = body.ownerDocument;
                extraTps.forEach((level, index) => {
                    const row = doc.createElement('div');
                    row.className = 'trade-exit-row';
                    const name = `TP${index + 2}`;
                    row.innerHTML = `<label class="trade-exit-check"><input type="checkbox" data-extra-on="${index}" aria-label="${name} on"> ${name}</label>`;
                    const on = row.querySelector<HTMLInputElement>('[data-extra-on]')!;
                    const pct = doc.createElement('input');
                    pct.className = 'trade-input';
                    pct.type = 'number'; pct.min = '0'; pct.step = 'any'; pct.inputMode = 'decimal';
                    pct.placeholder = `${name} %`; pct.setAttribute('aria-label', `${name} percent of position`);
                    const price = doc.createElement('input');
                    price.className = 'trade-input';
                    price.type = 'number'; price.min = '0'; price.step = 'any'; price.inputMode = 'decimal';
                    price.placeholder = `${name} price`; price.setAttribute('aria-label', `${name} price`);
                    const remove = doc.createElement('button');
                    remove.type = 'button';
                    remove.className = 'trade-tp-remove';
                    remove.textContent = '✕';
                    remove.title = `Remove ${name}`;
                    remove.setAttribute('aria-label', `Remove ${name}`);
                    row.append(pct, price, remove);
                    extraTpRowsEl.append(row);
                    extraTpRowEls.push({ on, pct, price });
                    on.addEventListener('change', () => {
                        if (account.position) { render(); return; }
                        extraTps[index]!.active = on.checked;
                        if (on.checked) previewTargetActive = true;
                        setFeedback();
                        syncPlanningDrawing(false);
                        render();
                    });
                    pct.addEventListener('change', () => {
                        if (account.position) return;
                        const value = Number(pct.value);
                        if (!Number.isFinite(value) || value < 0) return;
                        extraTps[index]!.fraction = value / 100;
                        extraTps[index]!.active = true;
                        previewTargetActive = true;
                        setFeedback();
                        syncPlanningDrawing(false);
                        render();
                    });
                    price.addEventListener('change', () => {
                        if (account.position) return;
                        const value = Number(price.value);
                        if (!Number.isFinite(value) || value <= 0) return;
                        extraTps[index]!.price = value;
                        extraTps[index]!.active = true;
                        extraTps[index]!.moved = true;
                        previewTargetActive = true;
                        setFeedback();
                        syncPlanningDrawing(false);
                        render();
                    });
                    remove.addEventListener('click', () => {
                        extraTps.splice(index, 1);
                        rebuildExtraTpRows();
                        setFeedback();
                        syncPlanningDrawing(false);
                        render();
                    });
                });
                addTpLevelButton.hidden = extraTps.length >= MAX_EXTRA_TP_LEVELS;
                addTpLevelButton.disabled = Boolean(account.position);
            };

            const renderHistory = (): void => {
                historyEl.replaceChildren();
                const recent = account.history.slice(0, 10);
                historyEmptyEl.hidden = recent.length > 0;
                if (recent.length === 0) return;
                for (const trade of recent) {
                    const row = body.ownerDocument.createElement('div');
                    row.className = 'trade-history-row';
                    const description = body.ownerDocument.createElement('span');
                    description.textContent = `${trade.side} ${formatNumber(trade.quantity)} ${trade.symbol} · ${trade.reason}`;
                    const result = body.ownerDocument.createElement('span');
                    result.textContent = `${trade.realizedPnl >= 0 ? '+' : ''}${formatMoney(trade.realizedPnl)}`;
                    row.append(description, result);
                    historyEl.append(row);
                }
            };

            const render = (): void => {
                const symbol = ctx.symbol;
                const currentPrice = lastBar?.close;
                marketSymbolEl.textContent = `${symbol} · ${ctx.timeframe}`;
                marketPriceEl.textContent = currentPrice === undefined ? 'Waiting for candle' : formatNumber(currentPrice);
                equityEl.textContent = formatMoney(paperEquity(account, accountMark()));
                startingBalanceEl.textContent = formatMoney(account.startingBalance);
                buyingPowerEl.textContent = formatMoney(paperBuyingPower(account, accountMark()));
                const realized = account.realizedPnl;
                realizedEl.textContent = `${realized >= 0 ? '+' : ''}${formatMoney(realized)}`;
                orderBuyingPowerEl.textContent = formatMoney(paperBuyingPower(account, accountMark()));
                const plan = positionPlanLevels(findPlan(symbol));
                const positionPlan = plan ?? (account.position?.symbol === symbol ? {
                    entry: account.position.entryPrice,
                    stopLoss: account.position.stopLoss ?? defaultLevelAt(account.position.side, account.position.entryPrice, 'stopLoss'),
                    takeProfit: account.position.takeProfit ?? defaultLevelAt(account.position.side, account.position.entryPrice, 'takeProfit'),
                } : null);
                planEntryLabel.textContent = textOf(ctx.i18n, msg('playground.trade.plan.entry', 'Entry'));
                planStopLabel.textContent = textOf(ctx.i18n, msg('playground.trade.plan.stop', 'SL'));
                planTargetLabel.textContent = textOf(ctx.i18n, msg('playground.trade.plan.target', 'TP'));
                planCaption.textContent = textOf(ctx.i18n, msg('playground.trade.plan.help', 'Drag the TP and SL dots to adjust their prices. The Market marker stays fixed; colored levels and shaded ranges follow the trade side.'));
                planEntryEl.textContent = positionPlan ? formatNumber(positionPlan.entry) : '—';
                planStopEl.textContent = positionPlan ? formatNumber(positionPlan.stopLoss) : '—';
                planTargetEl.textContent = positionPlan ? formatNumber(positionPlan.takeProfit) : '—';
                const hasPosition = Boolean(account.position?.symbol === symbol);
                const stopActive = hasPosition || previewStopActive;
                const targetActive = hasPosition || previewTargetActive;
                const invalidStop = Boolean(positionPlan && stopActive && levelInvalid(side, positionPlan.entry, 'stopLoss', positionPlan.stopLoss));
                const invalidTarget = Boolean(positionPlan && targetActive && levelInvalid(side, positionPlan.entry, 'takeProfit', positionPlan.takeProfit));
                // Keep extra TP panel rows in sync with the chart/position state.
                if (hasPosition && account.position) {
                    const posExtras = account.position.extraTakeProfits ?? [];
                    if (extraTps.length !== posExtras.length) {
                        extraTps = posExtras.map((l) => ({ price: l.price, fraction: l.fraction, active: !l.filled, moved: true }));
                        rebuildExtraTpRows();
                    }
                }
                extraTps.forEach((level, index) => {
                    const els = extraTpRowEls[index];
                    if (!els) return;
                    const invalid = Boolean(positionPlan && level.active && levelInvalid(side, positionPlan.entry, 'takeProfit', level.price));
                    const over = extrasOver100();
                    els.on.checked = level.active || hasPosition;
                    els.on.disabled = hasPosition;
                    els.pct.disabled = hasPosition;
                    els.price.disabled = hasPosition;
                    els.pct.classList.toggle('bad', invalid || over);
                    els.price.classList.toggle('bad', invalid || over);
                    if (document.activeElement !== els.pct) els.pct.value = String(Math.round(level.fraction * 10000) / 100);
                    if (document.activeElement !== els.price) els.price.value = String(level.price);
                });
                addTpLevelButton.hidden = extraTps.length >= MAX_EXTRA_TP_LEVELS;
                addTpLevelButton.disabled = hasPosition;
                const syncExitInputs = (
                    checkbox: HTMLInputElement,
                    pctInput: HTMLInputElement,
                    priceInput: HTMLInputElement,
                    active: boolean,
                    levelPrice: number | undefined,
                    invalid: boolean,
                ): void => {
                    checkbox.checked = active;
                    checkbox.disabled = hasPosition;
                    pctInput.disabled = hasPosition;
                    priceInput.disabled = hasPosition;
                    pctInput.classList.toggle('bad', invalid);
                    priceInput.classList.toggle('bad', invalid);
                    if (positionPlan && active && levelPrice !== undefined) {
                        const pct = Math.abs(levelPrice - positionPlan.entry) / positionPlan.entry * 100;
                        if (document.activeElement !== pctInput) pctInput.value = pct.toFixed(2);
                        if (document.activeElement !== priceInput) priceInput.value = String(levelPrice);
                    } else if (!active) {
                        if (document.activeElement !== pctInput) pctInput.value = '';
                        if (document.activeElement !== priceInput) priceInput.value = '';
                    }
                };
                syncExitInputs(tpOnInput, tpPctInput, tpPriceInput, targetActive, positionPlan?.takeProfit, invalidTarget);
                syncExitInputs(slOnInput, slPctInput, slPriceInput, stopActive, positionPlan?.stopLoss, invalidStop);
                if (positionPlan && stopActive && targetActive) {
                    const riskPct = Math.abs(positionPlan.entry - positionPlan.stopLoss) / positionPlan.entry * 100;
                    const rewardPct = Math.abs(positionPlan.takeProfit - positionPlan.entry) / positionPlan.entry * 100;
                    planRrEl.textContent = riskPct > 0 ? (rewardPct / riskPct).toFixed(2) : '—';
                } else {
                    planRrEl.textContent = '—';
                }

                const position = account.position;
                positionCard.hidden = !position;
                emptyPositionEl.hidden = Boolean(position);
                let unrealized = 0;
                if (position) {
                    const isCurrent = position.symbol === symbol;
                    const mark = isCurrent && currentPrice !== undefined ? currentPrice : position.markPrice;
                    const remainingQty = paperRemainingQuantity(position);
                    unrealized = (position.side === 'long' ? 1 : -1) * (mark - position.entryPrice) * remainingQty;
                    positionTitle.textContent = `${position.side === 'long' ? 'Long' : 'Short'} position`;
                    positionSideEl.textContent = position.symbol;
                    positionDetailsEl.textContent = remainingQty < position.quantity - 1e-12
                        ? `${formatNumber(remainingQty)} of ${formatNumber(position.quantity)} · ${formatNumber(position.entryPrice)} / ${formatNumber(mark)}`
                        : `${formatNumber(position.quantity)} · ${formatNumber(position.entryPrice)} / ${formatNumber(mark)}`;
                    positionPnlEl.textContent = `${unrealized >= 0 ? '+' : ''}${formatMoney(unrealized)}`;
                    positionPnlEl.dataset.negative = String(unrealized < 0);
                    stopPriceEl.textContent = position.stopLoss === undefined ? 'Not set' : formatNumber(position.stopLoss);
                    targetPriceEl.textContent = position.takeProfit === undefined ? 'Not set' : formatNumber(position.takeProfit);
                    positionExtraTpsEl.replaceChildren();
                    (position.extraTakeProfits ?? []).forEach((level, index) => {
                        const row = body.ownerDocument.createElement('div');
                        row.className = 'trade-level-row';
                        const label = body.ownerDocument.createElement('span');
                        label.className = 'trade-level-label';
                        const dot = body.ownerDocument.createElement('i');
                        dot.className = 'trade-level-dot target';
                        const text = body.ownerDocument.createElement('span');
                        const pct = Math.round(level.fraction * 10000) / 100;
                        text.innerHTML = `TP${index + 2} <strong>${formatNumber(level.price)}</strong> · ${pct}%${level.filled ? ' · filled ✓' : ''}`;
                        label.append(dot, text);
                        row.append(label);
                        positionExtraTpsEl.append(row);
                    });
                    stopAction.textContent = 'Reset';
                    targetAction.textContent = 'Reset';
                    stopAction.disabled = !isCurrent;
                    targetAction.disabled = !isCurrent;
                    positionWarningEl.textContent = isCurrent
                        ? textOf(ctx.i18n, msg('playground.trade.position.dragLevels', 'Drag the TP and SL dots to adjust their prices; paper brackets update here.'))
                        : textOf(ctx.i18n, msg('playground.trade.position.switchSymbol', 'Switch back to {symbol} to manage this position.'), { symbol: position.symbol });
                    closeButton.disabled = !isCurrent || currentPrice === undefined;
                }
                unrealizedEl.textContent = `${unrealized >= 0 ? '+' : ''}${formatMoney(unrealized)}`;
                unrealizedEl.dataset.negative = String(unrealized < 0);

                const pending = account.pending;
                pendingCard.hidden = !pending;
                emptyOrdersEl.hidden = Boolean(pending);
                if (pending) pendingDescription.textContent = `${pending.side === 'buy' ? 'Buy / long' : 'Sell / short'} ${formatNumber(pending.quantity)} ${pending.symbol} at ${formatNumber(pending.limitPrice)}`;
                const blocked = Boolean(position || pending);
                orderStatusEl.hidden = !blocked;
                orderStatusEl.textContent = position
                    ? `Open ${position.side} position in ${position.symbol}. Manage or close it in Positions below.`
                    : pending ? `Limit order pending for ${pending.symbol}. Manage it in Orders below.` : '';
                placeButton.disabled = blocked || hasInvalidPreview(positionPlan) || currentPrice === undefined && typeInput.value === 'market';
                placeButton.dataset.side = side;
                placeButton.textContent = `${side === 'buy' ? 'Buy / long' : 'Sell / short'} ${symbol}`;
                const orderValue = readNumber(tradeValueInput);
                notionalEl.textContent = orderValue === undefined ? '—' : formatMoney(orderValue);
                renderHistory();
            };

            const planTimes = (): [number, number, number] => {
                const interval = timeframeToMs(ctx.timeframe);
                const visible = activeChart?.getVisibleRange();
                const validRange = visible && Number.isFinite(visible.from) && Number.isFinite(visible.to) && visible.to > visible.from;
                const fallbackEnd = lastBar?.time ?? Date.now();
                const from = validRange ? visible.from : fallbackEnd - interval * 100;
                const span = validRange ? visible.to - visible.from : interval * 105;
                const start = from + span * 0.18;
                const end = from + span * 0.82;
                return [start, end, end];
            };

            const writePositionPlan = (
                levels: PositionPlanLevels,
                times?: [number, number, number],
                movedState?: { stop: boolean; target: boolean },
                activeState?: { stop: boolean; target: boolean },
            ): void => {
                if (!activeChart) return;
                const symbol = ctx.symbol;
                const existing = findPlan(symbol);
                let stopMoved = movedState?.stop ?? (existing?.props?.ticketPlanStopMoved === true);
                let targetMoved = movedState?.target ?? (existing?.props?.ticketPlanTargetMoved === true);
                const planPosition = account.position?.symbol === symbol ? account.position : null;
                // An unticked level (preview flag cleared by minus/untick) loses its price:
                // it returns to the small grey button 1px from the entry tag, so its moved
                // flag must clear too — otherwise `moved` alone would keep it long at price.
                const stopActive = planPosition ? true : activeState?.stop ?? previewStopActive ?? (existing?.props?.ticketPlanStopActive === true || stopMoved);
                const targetActive = planPosition ? true : activeState?.target ?? previewTargetActive ?? (existing?.props?.ticketPlanTargetActive === true || targetMoved);
                if (!planPosition) {
                    previewStopActive = stopActive;
                    previewTargetActive = targetActive;
                    if (!stopActive) stopMoved = false;
                    if (!targetActive) targetMoved = false;
                }
                // A preview follows the panel side. Inferring it from the TP direction flips
                // Buy/Sell whenever TP sits on its correct side, flagging valid levels invalid.
                const planSide = planPosition ? (planPosition.side === 'short' ? 'sell' : 'buy') : side;
                const stopInvalid = !planPosition && stopActive && levelInvalid(planSide, levels.entry, 'stopLoss', levels.stopLoss);
                const targetInvalid = !planPosition && targetActive && levelInvalid(planSide, levels.entry, 'takeProfit', levels.takeProfit);
                // Extra TP levels: prices from the panel state (or the open position).
                const posExtras = planPosition?.extraTakeProfits ?? [];
                const extraPrices = planPosition
                    ? posExtras.map((l) => l.price)
                    : extraTps.map((l) => l.price);
                const extraMeta = extraPrices.map((price, i) => {
                    const state = planPosition ? posExtras[i] : extraTps[i];
                    const fraction = state?.fraction;
                    const active = planPosition ? true : (state?.active ?? false);
                    const moved = planPosition ? true : (state?.moved ?? false);
                    const invalid = !planPosition && active && levelInvalid(planSide, levels.entry, 'takeProfit', price);
                    return { moved, active, invalid, ...(fraction !== undefined ? { fraction } : {}) };
                });
                const notional = planPosition
                    ? planPosition.quantity * levels.entry
                    : readNumber(tradeValueInput) ?? Math.min(account.startingBalance, 100);
                const quantity = planPosition?.quantity ?? paperQuantityForNotional(notional, levels.entry);
                const riskPercent = account.startingBalance > 0
                    ? quantity * Math.abs(levels.entry - levels.stopLoss) / account.startingBalance * 100
                    : 0;
                const span = times ?? knownPlanTimes ?? planTimes();
                const anchors = [
                    { time: span[0], price: levels.entry },
                    { time: span[1], price: levels.stopLoss },
                    { time: span[2], price: levels.takeProfit },
                    ...extraPrices.map((price) => ({ time: span[2], price })),
                ];
                const props = {
                    accountBalance: account.startingBalance,
                    riskPercent,
                    showText: false,
                    showHeader: false,
                    showPrices: true,
                    showLossSize: true,
                    showTargetLabel: true,
                    showStopLabel: true,
                    showProgress: false,
                    dragHandlesOnly: true,
                    ticketPlanStopMoved: stopMoved,
                    ticketPlanTargetMoved: targetMoved,
                    ticketPlanStopActive: stopActive,
                    ticketPlanTargetActive: targetActive,
                    ticketPlanStopInvalid: stopInvalid,
                    ticketPlanTargetInvalid: targetInvalid,
                    ...(extraMeta.length ? { ticketPlanExtraTargets: extraMeta } : {}),
                    ticketPlanOrderTypeLabel: typeInput.value === 'limit' ? 'Limit' : 'Market',
                    // The Market tag shows the ONE live price shared by every chart of
                    // this symbol — never this cell's own (possibly stale) last bar.
                    priceLinePrice: livePriceFor(symbol) ?? levels.entry,
                    plannedQuantity: quantity,
                    profitColor: TARGET_COLOR,
                    lossColor: STOP_COLOR,
                };
                syncingDrawing = true;
                try {
                    if (existing) {
                        activeChart.drawings.update(existing.id, {
                            anchors,
                            props,
                            style: { ...existing.style, lineColor: ENTRY_COLOR, lineWidth: 2, lineStyle: 'solid' },
                            text: { ...existing.text, value: positionPlanLabel(symbol) },
                        });
                        activeChart.drawings.show(existing.id, true);
                        planDrawingId = existing.id;
                    } else {
                        const drawing = activeChart.drawings.add('position', {
                            paneId: 'price',
                            anchors,
                            props,
                            style: { lineColor: ENTRY_COLOR, lineWidth: 2, lineStyle: 'solid' },
                            text: { value: positionPlanLabel(symbol), size: 'small' },
                        });
                        planDrawingId = drawing?.id ?? null;
                    }
                    // The preview paints over everything else on the chart — ICT labels
                    // and lines included — so candle names never cover the Buy/Sell
                    // button or tags. (Re-raised on every write: a user reorder can
                    // demote it between writes.)
                    if (planDrawingId) activeChart.drawings.bringToFront(planDrawingId);
                    removeDuplicatePlans(activeChart, planDrawingId);
                    for (const drawing of drawings()) {
                        if (isPositionPlan(drawing) && drawing.text?.value !== positionPlanLabel(symbol)) {
                            activeChart.drawings.show(drawing.id, false);
                        }
                    }
                    for (const level of ['stopLoss', 'takeProfit'] as const) {
                        for (const drawing of drawings()) {
                            if (isPaperTradeLine(drawing) && isTradeLine(drawing, symbol, level)) activeChart.drawings.remove(drawing.id);
                        }
                    }
                } finally {
                    syncingDrawing = false;
                }
                knownPlanLevels = levels;
                knownPlanTimes = span;
            };

            const syncPlanningDrawing = (resetLevels = false): void => {
                if (!activeChart) return;
                const symbol = ctx.symbol;
                if (planDismissals.has(activeChart, symbol)) return;
                const position = account.position?.symbol === symbol ? account.position : null;
                const reference = position?.entryPrice ?? entryPrice() ?? lastBar?.close;
                if (reference === undefined || !Number.isFinite(reference) || reference <= 0) return;
                const drawing = findPlan(symbol);
                const stored = positionPlanLevels(drawing) ?? (planDrawingId === null ? knownPlanLevels : null);
                const planSide = position?.side ?? (stored ? (stored.takeProfit > stored.entry ? 'long' : 'short') : side === 'buy' ? 'long' : 'short');
                if (position) selectSide(position.side === 'long' ? 'buy' : 'sell');
                else if (stored && !resetLevels) selectSide(planSide === 'long' ? 'buy' : 'sell');

                let levels: PositionPlanLevels;
                if (position) {
                    levels = {
                        entry: position.entryPrice,
                        stopLoss: position.stopLoss ?? defaultLevelAt(position.side, position.entryPrice, 'stopLoss'),
                        takeProfit: position.takeProfit ?? defaultLevelAt(position.side, position.entryPrice, 'takeProfit'),
                        ...(position.extraTakeProfits?.length ? { extraTakeProfits: position.extraTakeProfits.map((l) => l.price) } : {}),
                    };
                    const extrasMatch = extraTps.length === (position.extraTakeProfits?.length ?? 0)
                        && extraTps.every((l, i) => l.price === position.extraTakeProfits![i]!.price && l.fraction === position.extraTakeProfits![i]!.fraction);
                    if (!extrasMatch) {
                        extraTps = (position.extraTakeProfits ?? []).map((l) => ({ price: l.price, fraction: l.fraction, active: true, moved: true }));
                        rebuildExtraTpRows();
                    }
                    if (position.stopLoss === undefined || position.takeProfit === undefined) {
                        account = setPaperBrackets(account, symbol, { stopLoss: levels.stopLoss, takeProfit: levels.takeProfit });
                        persist();
                    }
                } else if (resetLevels || !stored) {
                    const direction = side === 'buy' ? 'long' : 'short';
                    levels = {
                        entry: reference,
                        stopLoss: defaultLevelAt(direction, reference, 'stopLoss'),
                        takeProfit: defaultLevelAt(direction, reference, 'takeProfit'),
                    };
                    // Untouched extra levels keep their distance from entry as price moves;
                    // dragged/panel-set levels follow the market by the same delta.
                    if (extraTps.length) {
                        const baseEntry = stored?.entry ?? reference;
                        levels.extraTakeProfits = extraTps.map((l) => l.price + (reference - baseEntry));
                        extraTps = extraTps.map((l, i) => ({ ...l, price: levels.extraTakeProfits![i]! }));
                    }
                } else {
                    const delta = reference - stored.entry;
                    levels = { entry: reference, stopLoss: stored.stopLoss + delta, takeProfit: stored.takeProfit + delta };
                    if (stored.extraTakeProfits?.length) {
                        levels.extraTakeProfits = stored.extraTakeProfits.map((p) => p + delta);
                        extraTps = extraTps.map((l, i) => ({ ...l, price: levels.extraTakeProfits![i] ?? l.price }));
                    }
                    try {
                        validatePaperBracketLevels(side, levels.entry, levels.stopLoss, levels.takeProfit);
                    } catch {
                        // A wrong-side preview level is displayable (red "!") and blocks ordering;
                        // only reset levels that are no longer positive/finite after following price.
                        if ([levels.entry, levels.stopLoss, levels.takeProfit].some((price) => !Number.isFinite(price) || price <= 0)) {
                            levels = {
                                entry: reference,
                                stopLoss: defaultLevelAt(planSide, reference, 'stopLoss'),
                                takeProfit: defaultLevelAt(planSide, reference, 'takeProfit'),
                            };
                        };
                    }
                }
                const times = drawing && drawing.anchors.length >= 3
                    ? [drawing.anchors[0]!.time, drawing.anchors[1]!.time, drawing.anchors[2]!.time] as [number, number, number]
                    : knownPlanTimes ?? planTimes();
                // Side/type resets re-derive default distances, but keep ticked TP/SL ticked.
                writePositionPlan(levels, times, resetLevels ? { stop: false, target: false } : undefined, resetLevels ? { stop: previewStopActive, target: previewTargetActive } : undefined);
            };

            const resetPlanLevel = (level: 'stopLoss' | 'takeProfit'): void => {
                const position = account.position?.symbol === ctx.symbol ? account.position : null;
                const drawing = findPlan();
                const current = positionPlanLevels(drawing);
                const reference = position?.entryPrice ?? current?.entry ?? entryPrice() ?? lastBar?.close;
                if (!activeChart || reference === undefined) return;
                const direction = position?.side ?? (side === 'buy' ? 'long' : 'short');
                const levels: PositionPlanLevels = {
                    entry: reference,
                    stopLoss: current?.stopLoss ?? defaultLevelAt(direction, reference, 'stopLoss'),
                    takeProfit: current?.takeProfit ?? defaultLevelAt(direction, reference, 'takeProfit'),
                    ...(current?.extraTakeProfits?.length ? { extraTakeProfits: current.extraTakeProfits } : {}),
                };
                levels[level] = defaultLevelAt(direction, reference, level);
                if (position) {
                    account = setPaperBrackets(account, position.symbol, { [level]: levels[level] });
                    persist();
                }
                const movedState = {
                    stop: drawing?.props?.ticketPlanStopMoved === true,
                    target: drawing?.props?.ticketPlanTargetMoved === true,
                };
                if (level === 'stopLoss') movedState.stop = false;
                else movedState.target = false;
                // Resetting an open-position bracket keeps it active; in preview it returns
                // that level to its small grey idle tag.
                const activeState = position
                    ? { stop: true, target: true }
                    : { stop: level === 'stopLoss' ? false : previewStopActive, target: level === 'takeProfit' ? false : previewTargetActive };
                writePositionPlan(levels, undefined, movedState, activeState);
                render();
            };

            const commitPositionPlan = (id: string): void => {
                if (syncingDrawing || !activeChart) return;
                const drawing = findPlan();
                if (!drawing || drawing.id !== id) return;
                const edited = positionPlanLevels(drawing);
                const position = account.position?.symbol === ctx.symbol ? account.position : null;
                const reference = position?.entryPrice ?? entryPrice() ?? lastBar?.close ?? edited?.entry;
                if (!edited || reference === undefined) return;
                const levels = { ...edited, entry: position?.entryPrice ?? reference };
                const sideForPlan = levels.takeProfit > levels.entry ? 'buy' : 'sell';
                const draggedStopActive = planProps(drawing).ticketPlanStopActive === true || planProps(drawing).ticketPlanStopMoved === true;
                const draggedTargetActive = planProps(drawing).ticketPlanTargetActive === true || planProps(drawing).ticketPlanTargetMoved === true;
                // Read back extra TP drags (price + active/moved from the drawing props).
                const meta = Array.isArray(planProps(drawing).ticketPlanExtraTargets) ? planProps(drawing).ticketPlanExtraTargets as Array<Record<string, unknown>> : [];
                const draggedExtras: ExtraTpState[] = (levels.extraTakeProfits ?? []).map((price, i) => {
                    const m = meta[i] ?? {};
                    const previous = extraTps[i];
                    return {
                        price,
                        fraction: previous?.fraction ?? (typeof m.fraction === 'number' ? m.fraction : 0.5),
                        active: m.active === true || m.moved === true || (previous?.active ?? false),
                        moved: m.moved === true || (previous?.moved ?? false),
                    };
                });
                try {
                    validatePaperBracketLevels(position ? (position.side === 'long' ? 'buy' : 'sell') : sideForPlan, levels.entry, levels.stopLoss, levels.takeProfit);
                    if (position) {
                        const extrasPatch: PaperTakeProfitLevel[] = draggedExtras.map((l) => ({ price: l.price, fraction: l.fraction }));
                        account = setPaperBrackets(account, position.symbol, { stopLoss: levels.stopLoss, takeProfit: levels.takeProfit, ...(extrasPatch.length ? { extraTakeProfits: extrasPatch } : {}) });
                        persist();
                        extraTps = draggedExtras.map((l) => ({ ...l, active: true, moved: true }));
                    } else {
                        selectSide(sideForPlan);
                        previewStopActive = draggedStopActive;
                        previewTargetActive = draggedTargetActive;
                        extraTps = draggedExtras;
                    }
                    const times = knownPlanTimes ?? planTimes();
                    writePositionPlan(levels, times);
                    setFeedback();
                } catch (error) {
                    if (!position) {
                        // Preview drags may cross entry: keep the level, show "!", and block
                        // submission until the user fixes it or removes it with minus.
                        previewStopActive = draggedStopActive;
                        previewTargetActive = draggedTargetActive;
                        extraTps = draggedExtras;
                        const times = knownPlanTimes ?? planTimes();
                        writePositionPlan(levels, times);
                        setFeedback(error instanceof Error ? error.message : 'That chart level is not valid.');
                        render();
                        return;
                    }
                    setFeedback(error instanceof Error ? error.message : 'That chart level is not valid.');
                    const restored = position
                        ? { entry: position.entryPrice, stopLoss: position.stopLoss ?? defaultLevelAt(position.side, position.entryPrice, 'stopLoss'), takeProfit: position.takeProfit ?? defaultLevelAt(position.side, position.entryPrice, 'takeProfit'), ...(position.extraTakeProfits?.length ? { extraTakeProfits: position.extraTakeProfits.map((l) => l.price) } : {}) }
                        : knownPlanLevels ?? {
                            entry: reference,
                            stopLoss: defaultLevelAt(side === 'buy' ? 'long' : 'short', reference, 'stopLoss'),
                            takeProfit: defaultLevelAt(side === 'buy' ? 'long' : 'short', reference, 'takeProfit'),
                        };
                    writePositionPlan(restored);
                }
                render();
            };

            const initializePosition = (): void => { syncPlanningDrawing(false); };

            const renderAndEstimate = (): void => {
                syncPlanningDrawing(false);
                render();
            };

            const syncOrderType = (): void => {
                const limit = typeInput.value === 'limit';
                entryLabel.hidden = !limit;
                entryInput.value = '';
                for (const button of panel.querySelectorAll<HTMLButtonElement>('[data-order-type]')) {
                    button.setAttribute('aria-pressed', String(button.dataset.orderType === typeInput.value));
                }
                setFeedback();
                if (!account.position) syncPlanningDrawing(true);
                renderAndEstimate();
            };
            typeInput.addEventListener('change', syncOrderType);
            for (const button of panel.querySelectorAll<HTMLButtonElement>('[data-order-type]')) {
                button.addEventListener('click', () => {
                    typeInput.value = button.dataset.orderType === 'limit' ? 'limit' : 'market';
                    syncOrderType();
                });
            }
            accountToggle.addEventListener('click', () => {
                const collapsed = !accountContent.hidden;
                accountContent.hidden = collapsed;
                accountToggle.setAttribute('aria-expanded', String(!collapsed));
                accountToggle.textContent = collapsed ? 'Show' : 'Hide';
            });
            const accountTabs = accountStrip.querySelectorAll<HTMLButtonElement>('[data-account-tab]');
            for (const tab of accountTabs) {
                tab.addEventListener('click', () => {
                    const selected = tab.dataset.accountTab;
                    for (const choice of accountTabs) choice.setAttribute('aria-selected', String(choice === tab));
                    for (const view of accountStrip.querySelectorAll<HTMLElement>('[data-account-view]')) {
                        view.hidden = view.dataset.accountView !== selected;
                    }
                });
            }
            tradeValueInput.addEventListener('input', () => { setFeedback(); renderAndEstimate(); });
            entryInput.addEventListener('input', () => { setFeedback(); renderAndEstimate(); });
            entryInput.addEventListener('change', () => { if (!account.position) renderAndEstimate(); });
            const setPreviewLevel = (level: 'stopLoss' | 'takeProfit', price: number): void => {
                if (account.position || !Number.isFinite(price) || price <= 0) return;
                const current = positionPlanLevels(findPlan()) ?? knownPlanLevels;
                const reference = entryPrice() ?? lastBar?.close ?? current?.entry;
                if (reference === undefined) return;
                const levels: PositionPlanLevels = {
                    entry: reference,
                    stopLoss: current?.stopLoss ?? defaultLevelAt(side === 'buy' ? 'long' : 'short', reference, 'stopLoss'),
                    takeProfit: current?.takeProfit ?? defaultLevelAt(side === 'buy' ? 'long' : 'short', reference, 'takeProfit'),
                    ...(current?.extraTakeProfits?.length ? { extraTakeProfits: current.extraTakeProfits } : {}),
                };
                levels[level] = price;
                if (level === 'stopLoss') previewStopActive = true;
                else previewTargetActive = true;
                writePositionPlan(levels, undefined, level === 'stopLoss' ? { stop: true, target: undefined } as { stop: boolean; target: boolean } : { stop: undefined, target: true } as unknown as { stop: boolean; target: boolean });
                setFeedback();
                render();
            };
            addTpLevelButton.addEventListener('click', () => {
                if (account.position || extraTps.length >= MAX_EXTRA_TP_LEVELS) return;
                const current = positionPlanLevels(findPlan()) ?? knownPlanLevels;
                const reference = entryPrice() ?? lastBar?.close ?? current?.entry;
                if (reference === undefined) return;
                const direction = side === 'buy' ? 1 : -1;
                const index = extraTps.length;
                const lastPrice = index === 0 ? (current?.takeProfit ?? reference * (1 + direction * DEFAULT_PLAN_LEVEL_FRACTION)) : extraTps[index - 1]!.price;
                const step = Math.abs(lastPrice - reference) || reference * DEFAULT_PLAN_LEVEL_FRACTION;
                const price = Math.max(Number.MIN_VALUE, lastPrice + direction * step);
                const fraction = EXTRA_TP_DEFAULT_FRACTIONS[index] ?? 0.1;
                extraTps.push({ price, fraction, active: true, moved: false });
                previewTargetActive = true;
                rebuildExtraTpRows();
                setFeedback();
                syncPlanningDrawing(false);
                render();
            });
            const bindExitControls = (
                level: 'stopLoss' | 'takeProfit',
                checkbox: HTMLInputElement,
                pctInput: HTMLInputElement,
                priceInput: HTMLInputElement,
            ): void => {
                checkbox.addEventListener('change', () => {
                    if (account.position) { render(); return; }
                    if (!checkbox.checked) {
                        if (level === 'stopLoss') previewStopActive = false;
                        else previewTargetActive = false;
                        syncPlanningDrawing(false);
                        setFeedback();
                        render();
                        return;
                    }
                    const current = positionPlanLevels(findPlan()) ?? knownPlanLevels;
                    const reference = entryPrice() ?? lastBar?.close ?? current?.entry;
                    if (reference === undefined) { checkbox.checked = false; return; }
                    const direction = side === 'buy' ? 1 : -1;
                    const sign = level === 'takeProfit' ? 1 : -1;
                    setPreviewLevel(level, reference * (1 + sign * direction * DEFAULT_PLAN_LEVEL_FRACTION));
                });
                const applyPct = (): void => {
                    if (account.position || pctInput.value.trim() === '') return;
                    const pct = Number(pctInput.value);
                    if (!Number.isFinite(pct) || pct < 0) return;
                    const current = positionPlanLevels(findPlan()) ?? knownPlanLevels;
                    const reference = entryPrice() ?? lastBar?.close ?? current?.entry;
                    if (reference === undefined) return;
                    const direction = side === 'buy' ? 1 : -1;
                    const sign = level === 'takeProfit' ? 1 : -1;
                    setPreviewLevel(level, reference * (1 + sign * direction * pct / 100));
                };
                const applyPrice = (): void => {
                    if (account.position) return;
                    const price = Number(priceInput.value);
                    if (Number.isFinite(price) && price > 0) setPreviewLevel(level, price);
                };
                pctInput.addEventListener('change', applyPct);
                priceInput.addEventListener('change', applyPrice);
            };
            bindExitControls('takeProfit', tpOnInput, tpPctInput, tpPriceInput);
            bindExitControls('stopLoss', slOnInput, slPctInput, slPriceInput);
            for (const button of panel.querySelectorAll<HTMLButtonElement>('[data-side]')) {
                if (button === placeButton) continue;
                button.addEventListener('click', () => {
                    if (account.position) return;
                    if (activeChart) planDismissals.restore(activeChart, ctx.symbol);
                    selectSide(button.dataset.side === 'sell' ? 'sell' : 'buy');
                    syncPlanningDrawing(true);
                    setFeedback();
                    render();
                });
            }

            const placeOrder = (): void => {
                setFeedback();
                const notional = readNumber(tradeValueInput);
                if (notional === undefined) { setFeedback('Enter a trade value greater than zero.'); return; }
                const price = entryPrice();
                if (price === undefined) { setFeedback('Wait for the chart price or enter a limit price.'); return; }
                try {
                    const quantity = paperQuantityForNotional(notional, price);
                    const levels = positionPlanLevels(findPlan());
                    if (hasInvalidPreview(levels)) {
                        setFeedback('Fix the TP / SL marked with ! first.');
                        render();
                        return;
                    }
                    const stopLoss = previewStopActive ? levels?.stopLoss : undefined;
                    const takeProfit = previewTargetActive ? levels?.takeProfit : undefined;
                    const extraTakeProfits: PaperTakeProfitLevel[] = previewTargetActive
                        ? extraTps.filter((l) => l.active).map((l) => ({ price: l.price, fraction: l.fraction }))
                        : [];
                    account = placePaperOrder(account, {
                        symbol: ctx.symbol,
                        side,
                        type: typeInput.value === 'limit' ? 'limit' : 'market',
                        quantity,
                        ...(stopLoss === undefined ? {} : { stopLoss }),
                        ...(takeProfit === undefined ? {} : { takeProfit }),
                        ...(extraTakeProfits.length ? { extraTakeProfits } : {}),
                        ...(typeInput.value === 'limit' ? { price } : {}),
                        ...(lastBar ? { bar: lastBar } : {}),
                    });
                    // The placed paper position's real brackets are active on the chart.
                    previewStopActive = stopLoss !== undefined;
                    previewTargetActive = takeProfit !== undefined;
                    persist();
                    initializePosition();
                    render();
                } catch (error) {
                    setFeedback(error instanceof Error ? error.message : 'Could not place the paper order.');
                }
            };
            placeButton.addEventListener('click', placeOrder);

            maxSizeButton.addEventListener('click', () => {
                const available = paperBuyingPower(account, accountMark());
                const maxValue = Math.floor(available * 100) / 100;
                tradeValueInput.value = maxValue > 0 ? String(maxValue) : '';
                setFeedback();
                renderAndEstimate();
            });

            stopAction.addEventListener('click', () => resetPlanLevel('stopLoss'));
            targetAction.addEventListener('click', () => resetPlanLevel('takeProfit'));
            closeButton.addEventListener('click', () => {
                if (!lastBar || !account.position) return;
                try {
                    account = closePaperPosition(account, ctx.symbol, lastBar.close, lastBar.time);
                    persist();
                    setFeedback();
                    syncPlanningDrawing(true);
                    render();
                } catch (error) {
                    setFeedback(error instanceof Error ? error.message : 'Could not close the paper position.');
                }
            });
            cancelButton.addEventListener('click', () => {
                account = cancelPaperOrder(account);
                persist();
                render();
            });

            resetBalanceInput.value = String(account.startingBalance);
            resetBalanceInput.addEventListener('input', () => {
                resetArmed = false;
                resetButton.textContent = 'Reset paper account';
            });
            resetButton.addEventListener('click', () => {
                if (!resetArmed) {
                    resetArmed = true;
                    resetButton.textContent = 'Confirm reset — clear trades';
                    return;
                }
                const balance = readNumber(resetBalanceInput);
                if (balance === undefined) {
                    setFeedback('Starting balance must be greater than zero.');
                    resetArmed = false;
                    resetButton.textContent = 'Reset paper account';
                    return;
                }
                account = createPaperAccount(balance);
                resetArmed = false;
                resetButton.textContent = 'Reset paper account';
                resetBalanceInput.value = String(balance);
                persist();
                setFeedback();
                syncPlanningDrawing(true);
                render();
            });

            render();
            return {
                onChart(chart: Vela): void {
                    offBar?.();
                    offMarket?.();
                    offDrawingEdit?.();
                    offDrawingClick?.();
                    offDrawingRemoved?.();
                    offDrawingHistory?.();
                    activeChart = chart;
                    // The preview belongs to the SELECTED chart only: hide plan copies
                    // on every OTHER chart (drawings persist per cell, and stale copies
                    // restored on cells the panel never bound to would otherwise show
                    // forever). This runs AFTER the old chart's handlers are off —
                    // hiding while still bound would fire a drawing edit that re-syncs
                    // (and re-shows) the plan there.
                    for (const other of allCharts()) {
                        removeDuplicatePlans(other);
                        if (other === chart) continue;
                        for (const drawing of other.drawings.all()) {
                            if (isPositionPlan(drawing)) other.drawings.show(drawing.id, false);
                        }
                    }
                    lastBar = null;
                    offBar = chart.on('bar', (bar) => {
                        if (activeChart !== chart || !Number.isFinite(bar.close) || bar.close <= 0) return;
                        lastBar = bar;
                        livePrices.set(ctx.symbol, { close: bar.close, time: bar.time });
                        const previousPosition = account.position;
                        const previousPending = account.pending;
                        account = updatePaperAccountOnBar(account, ctx.symbol, bar);
                        if (account.position?.symbol === ctx.symbol) initializePosition();
                        else syncPlanningDrawing(Boolean(previousPosition && !account.position));
                        if ((previousPending && !account.pending) || (previousPosition && !account.position)) persist();
                        render();
                    });
                    lastBar = chart.getLatestBar();
                    // Seed/refresh the ONE shared live price from every same-symbol
                    // chart, newest bar winning — so the Market tag reads the same
                    // everywhere, whichever chart happens to tick last.
                    for (const other of allCharts()) {
                        const symbol = (ctx as WorkspaceWidgetContext).cells?.find((c) => c.chart === other)?.symbol
                            ?? (other === chart ? ctx.symbol : undefined);
                        if (!symbol) continue;
                        const bar = other === chart ? lastBar : other.getLatestBar();
                        if (!bar || !Number.isFinite(bar.close) || bar.close <= 0) continue;
                        const cached = livePrices.get(symbol);
                        if (!cached || bar.time >= cached.time) livePrices.set(symbol, { close: bar.close, time: bar.time });
                    }
                    offMarket = chart.on('market:changed', (event) => {
                        if (activeChart !== chart) return;
                        lastBar = chart.getLatestBar();
                        if (lastBar && Number.isFinite(lastBar.close) && lastBar.close > 0) {
                            livePrices.set(event.symbol, { close: lastBar.close, time: lastBar.time });
                        }
                        planDrawingId = null;
                        knownPlanLevels = null;
                        knownPlanTimes = null;
                        previewStopActive = false;
                        previewTargetActive = false;
                        extraTps = [];
                        rebuildExtraTpRows();
                        for (const drawing of chart.drawings.all()) {
                            if (isPositionPlan(drawing)) chart.drawings.show(drawing.id, drawing.text?.value === positionPlanLabel(event.symbol));
                            else if (isPaperTradeLine(drawing)) {
                                const visible = (['stopLoss', 'takeProfit'] as const).some((level) => isTradeLine(drawing, event.symbol, level));
                                chart.drawings.show(drawing.id, visible);
                            }
                        }
                        render();
                    });
                    offDrawingEdit = chart.on('drawing:edited', ({ id }) => {
                        if (id === planDrawingId) commitPositionPlan(id);
                    });
                    offDrawingClick = chart.on('drawing:click', ({ id, part }) => {
                        if (activeChart !== chart || syncingDrawing || !part?.startsWith('ticket-')) return;
                        const drawing = findPlan(ctx.symbol);
                        if (!drawing || drawing.id !== id) return;
                        if (part === 'ticket-submit') {
                            placeOrder();
                        } else if (part === 'ticket-cancel') {
                            if (account.position) {
                                setFeedback('Close the open paper position first; chart minus only clears the preview.');
                            } else {
                                previewStopActive = false;
                                previewTargetActive = false;
                                extraTps = [];
                                rebuildExtraTpRows();
                                syncPlanningDrawing(true);
                                setFeedback();
                            }
                            render();
                        } else if (part === 'ticket-stop-remove' || part === 'ticket-target-remove') {
                            const level = part === 'ticket-stop-remove' ? 'stopLoss' : 'takeProfit';
                            if (account.position) resetPlanLevel(level);
                            else {
                                if (level === 'stopLoss') previewStopActive = false;
                                else previewTargetActive = false;
                                syncPlanningDrawing(false);
                                setFeedback();
                                render();
                            }
                        } else if (/^ticket-target\d+-remove$/.test(part)) {
                            const levelIndex = Number(part.match(/^ticket-target(\d+)-remove$/)![1]) - 2;
                            if (levelIndex >= 0 && levelIndex < extraTps.length) {
                                if (account.position) {
                                    const remaining = (account.position.extraTakeProfits ?? []).filter((_, i) => i !== levelIndex);
                                    account = setPaperBrackets(account, ctx.symbol, { extraTakeProfits: remaining });
                                    persist();
                                    extraTps = remaining.map((l) => ({ price: l.price, fraction: l.fraction, active: true, moved: true }));
                                    rebuildExtraTpRows();
                                } else {
                                    extraTps.splice(levelIndex, 1);
                                    rebuildExtraTpRows();
                                }
                                syncPlanningDrawing(false);
                                setFeedback();
                                render();
                            }
                        } else if (/^ticket-target\d+-open$/.test(part)) {
                            const levelIndex = Number(part.match(/^ticket-target(\d+)-open$/)![1]) - 2;
                            if (!account.position && levelIndex >= 0 && levelIndex < extraTps.length) {
                                extraTps[levelIndex]!.active = true;
                                previewTargetActive = true;
                                syncPlanningDrawing(false);
                                setFeedback();
                                render();
                            }
                        } else if (part === 'ticket-stop-open' || part === 'ticket-target-open') {
                            // A simple click on a small grey TP/SL tag expands only that level
                            // into its long amount tag; the other level stays small and grey.
                            if (!account.position) {
                                if (part === 'ticket-stop-open') previewStopActive = true;
                                else previewTargetActive = true;
                                syncPlanningDrawing(false);
                                setFeedback();
                                render();
                            }
                        }
                    });
                    offDrawingRemoved = chart.on('drawing:removed', ({ id }) => {
                        if (syncingDrawing) return;
                        if (id !== planDrawingId) return;
                        planDrawingId = null;
                        if (account.position?.symbol !== ctx.symbol && account.pending?.symbol !== ctx.symbol) {
                            planDismissals.dismiss(chart, ctx.symbol);
                            return;
                        }
                        queueMicrotask(() => {
                            if (activeChart === chart) {
                                syncPlanningDrawing(false);
                                render();
                            }
                        });
                    });
                    offDrawingHistory = chart.on('drawing:history', () => {
                        if (activeChart !== chart) return;
                        const drawing = findPlan(ctx.symbol);
                        planDrawingId = drawing?.id ?? null;
                        knownPlanLevels = positionPlanLevels(drawing);
                        knownPlanTimes = drawing && drawing.anchors.length >= 3
                            ? [drawing.anchors[0]!.time, drawing.anchors[1]!.time, drawing.anchors[2]!.time]
                            : null;
                        if (drawing) commitPositionPlan(drawing.id);
                        else {
                            syncPlanningDrawing(false);
                            render();
                        }
                    });
                    initializePosition();
                    render();
                },
                destroy(): void {
                    destroyed = true;
                    offBar?.();
                    offMarket?.();
                    offDrawingEdit?.();
                    offDrawingClick?.();
                    offDrawingRemoved?.();
                    offDrawingHistory?.();
                    activeChart = null;
                    undockAccountStrip?.();
                },
            };
        },
    });
}
