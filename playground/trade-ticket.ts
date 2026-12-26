import { registerIcon, registerSidePanel } from '../src/plugin';
import type { Vela } from '../src/Vela';
import type { OHLCV } from '../src/core/model/ohlcv';
import type { SerializedDrawing } from '../src/core/drawings/Drawing';
import type { DockedStrip, SidePanelHandle, WidgetContext } from '../src/widget/contributions';
import {
    cancelPaperOrder,
    closePaperPosition,
    createPaperAccount,
    DEFAULT_PAPER_BALANCE,
    loadPaperAccount,
    paperBuyingPower,
    paperEquity,
    placePaperOrder,
    savePaperAccount,
    setPaperBrackets,
    updatePaperAccountOnBar,
    type PaperAccount,
    type PaperPosition,
} from './paper-account';

const PANEL_ID = 'playground.trade-ticket';
const ICON_ID = 'playground.trade';
const STOP_COLOR = '#f23645';
const TARGET_COLOR = '#089981';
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

function levelLabel(position: PaperPosition, level: 'stopLoss' | 'takeProfit'): string {
    return `${level === 'stopLoss' ? 'STOP LOSS' : 'TAKE PROFIT'} · ${position.symbol}`;
}

function defaultLevel(position: PaperPosition, level: 'stopLoss' | 'takeProfit'): number {
    const direction = position.side === 'long' ? 1 : -1;
    const fraction = level === 'stopLoss' ? -direction : direction;
    return Math.max(Number.MIN_VALUE, position.entryPrice * (1 + fraction * 0.01));
}

function bracketFor(account: PaperAccount, level: 'stopLoss' | 'takeProfit'): number | undefined {
    return account.position?.[level];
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
                        <label class="trade-field">Quantity · base units
                            <input class="trade-input" data-field="quantity" type="number" min="0" step="any" inputmode="decimal" autocomplete="off" placeholder="0.001">
                        </label>
                        <button class="trade-mini" data-role="max-size" type="button">Use max</button>
                    </div>
                    <div class="trade-order-summary">
                        <div class="trade-estimate-row"><span>Trade value (1×)</span><span data-role="notional">—</span></div>
                        <div class="trade-estimate-row"><span>Available</span><span data-role="order-buying-power">$500.00</span></div>
                    </div>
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
                            <span class="trade-caption" data-role="position-warning">Drag the red/green lines on the chart; prices update here.</span>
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
            const quantityInput = query<HTMLInputElement>('[data-field="quantity"]');
            const entryInput = query<HTMLInputElement>('[data-field="entry"]');
            const notionalEl = query<HTMLElement>('[data-role="notional"]');
            const orderBuyingPowerEl = query<HTMLElement>('[data-role="order-buying-power"]');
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
            let offBar: (() => void) | undefined;
            let offMarket: (() => void) | undefined;
            let offDrawingEdit: (() => void) | undefined;
            let offDrawingRemoved: (() => void) | undefined;
            let offDrawingHistory: (() => void) | undefined;
            let stopLineId: string | null = null;
            let targetLineId: string | null = null;
            let syncingDrawing = false;
            let resetArmed = false;

            const entryPrice = (): number | undefined => typeInput.value === 'market' ? lastBar?.close : readNumber(entryInput);
            const accountMark = (): number | undefined => account.position?.symbol === ctx.symbol ? lastBar?.close : undefined;
            const drawingsFor = (position: PaperPosition): SerializedDrawing[] => activeChart?.drawings.all() ?? [];
            const lineId = (level: 'stopLoss' | 'takeProfit'): string | null => level === 'stopLoss' ? stopLineId : targetLineId;
            const setLineId = (level: 'stopLoss' | 'takeProfit', id: string | null): void => {
                if (level === 'stopLoss') stopLineId = id;
                else targetLineId = id;
            };
            const lineLabelFor = (position: PaperPosition, level: 'stopLoss' | 'takeProfit'): string => levelLabel(position, level);

            const persist = (): void => savePaperAccount(account, storage);
            const setFeedback = (message = ''): void => { feedbackEl.textContent = message; };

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

                const position = account.position;
                positionCard.hidden = !position;
                emptyPositionEl.hidden = Boolean(position);
                let unrealized = 0;
                if (position) {
                    const isCurrent = position.symbol === symbol;
                    const mark = isCurrent && currentPrice !== undefined ? currentPrice : position.markPrice;
                    unrealized = (position.side === 'long' ? 1 : -1) * (mark - position.entryPrice) * position.quantity;
                    positionTitle.textContent = `${position.side === 'long' ? 'Long' : 'Short'} position`;
                    positionSideEl.textContent = position.symbol;
                    positionDetailsEl.textContent = `${formatNumber(position.quantity)} · ${formatNumber(position.entryPrice)} / ${formatNumber(mark)}`;
                    positionPnlEl.textContent = `${unrealized >= 0 ? '+' : ''}${formatMoney(unrealized)}`;
                    positionPnlEl.dataset.negative = String(unrealized < 0);
                    stopPriceEl.textContent = position.stopLoss === undefined ? 'Not set' : formatNumber(position.stopLoss);
                    targetPriceEl.textContent = position.takeProfit === undefined ? 'Not set' : formatNumber(position.takeProfit);
                    stopAction.textContent = position.stopLoss === undefined ? '+ Add line' : '− Remove';
                    targetAction.textContent = position.takeProfit === undefined ? '+ Add line' : '− Remove';
                    stopAction.disabled = !isCurrent;
                    targetAction.disabled = !isCurrent;
                    positionWarningEl.textContent = isCurrent
                        ? 'Drag the red stop / green target lines on the chart; prices update here.'
                        : `Switch back to ${position.symbol} to manage this position.`;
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
                placeButton.disabled = blocked || currentPrice === undefined && typeInput.value === 'market';
                placeButton.dataset.side = side;
                placeButton.textContent = `${side === 'buy' ? 'Buy / long' : 'Sell / short'} ${symbol}`;
                const orderValue = readNumber(quantityInput);
                const price = entryPrice();
                notionalEl.textContent = orderValue !== undefined && price !== undefined ? formatMoney(orderValue * price) : '—';
                renderHistory();
            };

            const setBracket = (position: PaperPosition, level: 'stopLoss' | 'takeProfit', price: number | null): void => {
                try {
                    account = setPaperBrackets(account, position.symbol, { [level]: price });
                    persist();
                    render();
                } catch (error) {
                    setFeedback(error instanceof Error ? error.message : 'Could not update the paper bracket.');
                }
            };

            const createTradeLine = (position: PaperPosition, level: 'stopLoss' | 'takeProfit', price: number): string | null => {
                if (!activeChart) return null;
                const isStop = level === 'stopLoss';
                const line = activeChart.drawings.add('hline', {
                    paneId: 'price',
                    anchors: [{ time: position.openedBarTime, price }],
                    style: { lineColor: isStop ? STOP_COLOR : TARGET_COLOR, lineWidth: 2, lineStyle: 'solid' },
                    text: {
                        value: lineLabelFor(position, level),
                        color: isStop ? STOP_COLOR : TARGET_COLOR,
                        size: 'small',
                        hAlign: 'right',
                        vAlign: 'top',
                        place: 'end',
                        side: 'above',
                        bold: true,
                    },
                });
                if (!line) return null;
                activeChart.drawings.bringToFront(line.id);
                return line.id;
            };

            const removeTradeLines = (position: PaperPosition | null): void => {
                if (!activeChart || !position) {
                    stopLineId = null;
                    targetLineId = null;
                    return;
                }
                const labels = new Set([lineLabelFor(position, 'stopLoss'), lineLabelFor(position, 'takeProfit')]);
                const ids = drawingsFor(position).filter((drawing) => drawing.text && labels.has(drawing.text.value)).map((drawing) => drawing.id);
                if (ids.length) activeChart.drawings.removeMany(ids);
                stopLineId = null;
                targetLineId = null;
            };

            const syncTradeLines = (): void => {
                const position = account.position;
                if (!activeChart || !position || position.symbol !== ctx.symbol) return;
                const drawings = drawingsFor(position);
                for (const level of ['stopLoss', 'takeProfit'] as const) {
                    const label = lineLabelFor(position, level);
                    let drawing = drawings.find((item) => item.text?.value === label);
                    const price = position[level];
                    if (price === undefined) {
                        if (drawing) setBracket(position, level, drawing.anchors[0]?.price ?? null);
                        else setLineId(level, null);
                        continue;
                    }
                    if (!drawing) {
                        const id = createTradeLine(position, level, price);
                        setLineId(level, id);
                        continue;
                    }
                    setLineId(level, drawing.id);
                    if (drawing.anchors[0]?.price !== price) {
                        syncingDrawing = true;
                        activeChart.drawings.update(drawing.id, { anchors: [{ ...drawing.anchors[0]!, price }] });
                        syncingDrawing = false;
                        drawing = activeChart.drawings.all().find((item) => item.id === drawing!.id);
                    }
                    activeChart.drawings.show(drawing.id, true);
                }
                render();
            };

            const ensureBrackets = (): void => {
                const position = account.position;
                if (!position) return;
                const update: { stopLoss?: number; takeProfit?: number } = {};
                if (position.stopLoss === undefined) update.stopLoss = defaultLevel(position, 'stopLoss');
                if (position.takeProfit === undefined) update.takeProfit = defaultLevel(position, 'takeProfit');
                if (Object.keys(update).length) {
                    account = setPaperBrackets(account, position.symbol, update);
                    persist();
                }
                syncTradeLines();
            };

            const findDrawingForLine = (position: PaperPosition, level: 'stopLoss' | 'takeProfit', id: string): SerializedDrawing | undefined =>
                drawingsFor(position).find((drawing) => drawing.id === id && drawing.text?.value === lineLabelFor(position, level));

            const commitLinePrice = (level: 'stopLoss' | 'takeProfit', id: string): void => {
                if (syncingDrawing || !activeChart || !account.position || account.position.symbol !== ctx.symbol) return;
                const position = account.position;
                const drawing = findDrawingForLine(position, level, id);
                const price = drawing?.anchors[0]?.price;
                if (price === undefined || !Number.isFinite(price) || price <= 0) return;
                if (position[level] === price) return;
                try {
                    account = setPaperBrackets(account, position.symbol, { [level]: price });
                    persist();
                    setFeedback();
                    render();
                } catch (error) {
                    setFeedback(error instanceof Error ? error.message : 'That chart level is not valid.');
                    const oldPrice = position[level];
                    if (oldPrice !== undefined && drawing) {
                        syncingDrawing = true;
                        activeChart.drawings.update(drawing.id, { anchors: [{ ...drawing.anchors[0]!, price: oldPrice }] });
                        syncingDrawing = false;
                    }
                }
            };

            const initializePosition = (): void => {
                if (!account.position || account.position.symbol !== ctx.symbol) return;
                ensureBrackets();
            };

            const addOrRemoveLevel = (level: 'stopLoss' | 'takeProfit'): void => {
                const position = account.position;
                if (!position || position.symbol !== ctx.symbol) return;
                const current = position[level];
                if (current === undefined) {
                    setBracket(position, level, defaultLevel(position, level));
                    syncTradeLines();
                    return;
                }
                setBracket(position, level, null);
                const id = lineId(level);
                if (id && activeChart) activeChart.drawings.remove(id);
                setLineId(level, null);
            };

            const renderAndEstimate = (): void => {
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
            for (const input of [quantityInput, entryInput]) input.addEventListener('input', () => { setFeedback(); renderAndEstimate(); });
            for (const button of panel.querySelectorAll<HTMLButtonElement>('[data-side]')) {
                if (button === placeButton) continue;
                button.addEventListener('click', () => {
                    side = button.dataset.side === 'sell' ? 'sell' : 'buy';
                    for (const choice of panel.querySelectorAll<HTMLButtonElement>('.trade-side [data-side]')) {
                        choice.setAttribute('aria-pressed', String(choice.dataset.side === side));
                    }
                    setFeedback();
                    renderAndEstimate();
                });
            }

            placeButton.addEventListener('click', () => {
                setFeedback();
                const quantity = readNumber(quantityInput);
                if (quantity === undefined) { setFeedback('Enter a quantity greater than zero.'); return; }
                const price = entryPrice();
                if (price === undefined) { setFeedback('Wait for the chart price or enter a limit price.'); return; }
                try {
                    account = placePaperOrder(account, {
                        symbol: ctx.symbol,
                        side,
                        type: typeInput.value === 'limit' ? 'limit' : 'market',
                        quantity,
                        ...(typeInput.value === 'limit' ? { price } : {}),
                        ...(lastBar ? { bar: lastBar } : {}),
                    });
                    persist();
                    initializePosition();
                    render();
                } catch (error) {
                    setFeedback(error instanceof Error ? error.message : 'Could not place the paper order.');
                }
            });

            maxSizeButton.addEventListener('click', () => {
                const price = entryPrice();
                if (price === undefined || price <= 0) {
                    setFeedback('Wait for a candle close or enter a limit price first.');
                    return;
                }
                const available = paperBuyingPower(account, accountMark());
                const quantity = Math.floor((available / price) * 1e8) / 1e8;
                quantityInput.value = quantity > 0 ? String(quantity) : '';
                setFeedback();
                renderAndEstimate();
            });

            stopAction.addEventListener('click', () => addOrRemoveLevel('stopLoss'));
            targetAction.addEventListener('click', () => addOrRemoveLevel('takeProfit'));
            closeButton.addEventListener('click', () => {
                if (!lastBar || !account.position) return;
                const position = account.position;
                try {
                    account = closePaperPosition(account, ctx.symbol, lastBar.close, lastBar.time);
                    removeTradeLines(position);
                    persist();
                    setFeedback();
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
                const oldPosition = account.position;
                account = createPaperAccount(balance);
                removeTradeLines(oldPosition);
                resetArmed = false;
                resetButton.textContent = 'Reset paper account';
                resetBalanceInput.value = String(balance);
                persist();
                setFeedback();
                render();
            });

            render();
            return {
                onChart(chart: Vela): void {
                    offBar?.();
                    offMarket?.();
                    offDrawingEdit?.();
                    offDrawingRemoved?.();
                    offDrawingHistory?.();
                    activeChart = chart;
                    lastBar = null;
                    offBar = chart.on('bar', (bar) => {
                        if (activeChart !== chart || !Number.isFinite(bar.close) || bar.close <= 0) return;
                        lastBar = bar;
                        const previousPosition = account.position;
                        const previousPending = account.pending;
                        account = updatePaperAccountOnBar(account, ctx.symbol, bar);
                        if (previousPosition && !account.position) removeTradeLines(previousPosition);
                        else if (!previousPosition && account.position) initializePosition();
                        if ((previousPending && !account.pending) || (previousPosition && !account.position)) persist();
                        render();
                    });
                    offMarket = chart.on('market:changed', (event) => {
                        if (activeChart !== chart) return;
                        lastBar = null;
                        const position = account.position;
                        if (position) {
                            for (const level of ['stopLoss', 'takeProfit'] as const) {
                                const id = lineId(level);
                                if (id) chart.drawings.show(id, event.symbol === position.symbol);
                            }
                        }
                        render();
                    });
                    offDrawingEdit = chart.on('drawing:edited', ({ id }) => {
                        if (id === stopLineId) commitLinePrice('stopLoss', id);
                        else if (id === targetLineId) commitLinePrice('takeProfit', id);
                    });
                    offDrawingRemoved = chart.on('drawing:removed', ({ id }) => {
                        if (!account.position) return;
                        if (id === stopLineId) {
                            stopLineId = null;
                            setBracket(account.position, 'stopLoss', null);
                        } else if (id === targetLineId) {
                            targetLineId = null;
                            setBracket(account.position, 'takeProfit', null);
                        }
                    });
                    offDrawingHistory = chart.on('drawing:history', () => {
                        if (!account.position || account.position.symbol !== ctx.symbol) return;
                        const position = account.position;
                        const items = chart.drawings.all();
                        for (const level of ['stopLoss', 'takeProfit'] as const) {
                            const drawing = items.find((item) => item.text?.value === lineLabelFor(position, level));
                            setLineId(level, drawing?.id ?? null);
                            if (drawing?.anchors[0] && drawing.anchors[0].price !== position[level]) {
                                try {
                                    account = setPaperBrackets(account, position.symbol, { [level]: drawing.anchors[0].price });
                                } catch {
                                    // An invalid restored level is ignored; the next explicit drag can replace it.
                                }
                            } else if (!drawing && position[level] !== undefined) {
                                account = setPaperBrackets(account, position.symbol, { [level]: null });
                            }
                        }
                        persist();
                        render();
                    });
                    initializePosition();
                    render();
                },
                destroy(): void {
                    destroyed = true;
                    offBar?.();
                    offMarket?.();
                    offDrawingEdit?.();
                    offDrawingRemoved?.();
                    offDrawingHistory?.();
                    activeChart = null;
                    undockAccountStrip?.();
                },
            };
        },
    });
}
