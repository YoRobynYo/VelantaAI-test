import type { OHLCV } from '../src/core/model/ohlcv';

export const PAPER_STORAGE_KEY = 'vela.paper-account.v1';
export const DEFAULT_PAPER_BALANCE = 500;

type Side = 'buy' | 'sell';
type PositionSide = 'long' | 'short';

export interface PaperPosition {
    symbol: string;
    side: PositionSide;
    quantity: number;
    entryPrice: number;
    markPrice: number;
    stopLoss?: number;
    takeProfit?: number;
    /** Additional take-profit levels, nearest first; each covers `fraction` of the ORIGINAL quantity. */
    extraTakeProfits?: PaperTakeProfitLevel[];
    openedAt: number;
    openedBarTime: number;
}

/** One extra take-profit level beyond the main TP. `fraction` is the share of the original
 *  position this level closes; `filled` marks levels already hit by price. */
export interface PaperTakeProfitLevel {
    price: number;
    fraction: number;
    filled?: boolean;
}

export interface PendingPaperOrder {
    symbol: string;
    side: Side;
    quantity: number;
    limitPrice: number;
    stopLoss?: number;
    takeProfit?: number;
    extraTakeProfits?: PaperTakeProfitLevel[];
    placedAt: number;
    placedBarTime?: number;
}

export interface ClosedPaperTrade {
    symbol: string;
    side: PositionSide;
    quantity: number;
    entryPrice: number;
    exitPrice: number;
    realizedPnl: number;
    openedAt: number;
    closedAt: number;
    reason: 'manual' | 'stop loss' | 'take profit';
}

export interface PaperAccount {
    version: 1;
    startingBalance: number;
    cash: number;
    realizedPnl: number;
    position: PaperPosition | null;
    pending: PendingPaperOrder | null;
    history: ClosedPaperTrade[];
}

export interface PaperOrderInput {
    symbol: string;
    side: Side;
    type: 'market' | 'limit';
    quantity: number;
    price?: number;
    stopLoss?: number;
    takeProfit?: number;
    /** Extra TP levels beyond the main one (each with its own price and position fraction). */
    extraTakeProfits?: PaperTakeProfitLevel[];
    bar?: OHLCV;
    placedAt?: number;
}

export function createPaperAccount(balance = DEFAULT_PAPER_BALANCE): PaperAccount {
    if (!positive(balance)) throw new Error('Starting paper balance must be greater than zero.');
    return { version: 1, startingBalance: balance, cash: balance, realizedPnl: 0, position: null, pending: null, history: [] };
}

function positive(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/** Convert a user-entered quote-currency value (e.g. $100) into base units at the order price. */
export function paperQuantityForNotional(notional: number, price: number): number {
    if (!positive(notional)) throw new Error('Trade value must be greater than zero.');
    if (!positive(price)) throw new Error('Order price must be greater than zero.');
    return notional / price;
}

function positionSign(position: PaperPosition): 1 | -1 {
    return position.side === 'long' ? 1 : -1;
}

export function validatePaperBracketLevels(side: Side, entry: number, stopLoss?: number, takeProfit?: number, extraTakeProfits?: ReadonlyArray<PaperTakeProfitLevel>): void {
    if (stopLoss !== undefined && !positive(stopLoss)) throw new Error('Stop loss must be a positive price.');
    if (takeProfit !== undefined && !positive(takeProfit)) throw new Error('Take profit must be a positive price.');
    if (stopLoss !== undefined && (side === 'buy' ? stopLoss >= entry : stopLoss <= entry)) {
        throw new Error(side === 'buy' ? 'A Buy stop loss must be below entry.' : 'A Sell stop loss must be above entry.');
    }
    if (takeProfit !== undefined && (side === 'buy' ? takeProfit <= entry : takeProfit >= entry)) {
        throw new Error(side === 'buy' ? 'A Buy take profit must be above entry.' : 'A Sell take profit must be below entry.');
    }
    if (extraTakeProfits !== undefined) {
        for (const level of extraTakeProfits) {
            if (!positive(level.price)) throw new Error('Take profit must be a positive price.');
            if (!Number.isFinite(level.fraction) || level.fraction <= 0 || level.fraction > 1) throw new Error('Each take profit level needs a share between 1% and 100%.');
            if (side === 'buy' ? level.price <= entry : level.price >= entry) {
                throw new Error(side === 'buy' ? 'A Buy take profit must be above entry.' : 'A Sell take profit must be below entry.');
            }
        }
        const total = extraTakeProfits.reduce((sum, level) => sum + level.fraction, 0);
        if (takeProfit !== undefined && total > 1 + 1e-9) {
            throw new Error('Take profit levels cannot add up to more than 100% of the position.');
        }
    }
}

/** Original quantity still open after filled TP levels: filled levels close their share of
 *  the original position, and the SL covers whatever remains. */
export function paperRemainingQuantity(position: PaperPosition): number {
    const filled = (position.extraTakeProfits ?? [])
        .filter((level) => level.filled)
        .reduce((sum, level) => sum + level.fraction, 0);
    return Math.max(0, position.quantity * (1 - Math.min(1, filled)));
}

/** Normalize extra TP levels for storage: drop filled flags and copy each level. */
function cleanExtraTakeProfits(levels?: ReadonlyArray<PaperTakeProfitLevel>): PaperTakeProfitLevel[] | undefined {
    if (!levels || levels.length === 0) return undefined;
    return levels.map((level) => ({ price: level.price, fraction: level.fraction }));
}

export function paperEquity(account: PaperAccount, markPrice?: number): number {
    const position = account.position;
    if (!position) return account.cash;
    const mark = positive(markPrice) ? markPrice : position.markPrice;
    return account.cash + positionSign(position) * position.quantity * mark;
}

/** Buying power is equity less the full notional reserved at 1×; no leverage is modeled. */
export function paperBuyingPower(account: PaperAccount, markPrice?: number): number {
    const position = account.position;
    const pending = account.pending;
    const mark = position ? (positive(markPrice) ? markPrice : position.markPrice) : 0;
    const used = position ? position.quantity * mark : pending ? pending.quantity * pending.limitPrice : 0;
    return Math.max(0, paperEquity(account, mark) - used);
}

function assertAffordable(account: PaperAccount, quantity: number, price: number, markPrice?: number): void {
    const required = quantity * price;
    const available = paperBuyingPower(account, markPrice);
    // A tiny floating-point tolerance prevents a full-balance order failing on binary rounding.
    if (required > available + Math.max(1, available) * 1e-10) {
        throw new Error(`That order needs ${required.toFixed(2)} quote units, but only ${available.toFixed(2)} are available at 1×.`);
    }
}

function fillEntry(
    account: PaperAccount,
    order: Pick<PendingPaperOrder, 'symbol' | 'side' | 'quantity' | 'stopLoss' | 'takeProfit' | 'extraTakeProfits'>,
    price: number,
    barTime: number,
    openedAt: number,
): PaperAccount {
    // A pending limit has already reserved its notional. Release that reservation before
    // checking the fill, or the order would appear to have no remaining buying power.
    const availableAccount = account.pending ? { ...account, pending: null } : account;
    validatePaperBracketLevels(order.side, price, order.stopLoss, order.takeProfit, order.extraTakeProfits);
    assertAffordable(availableAccount, order.quantity, price, price);
    const cash = account.cash + (order.side === 'buy' ? -1 : 1) * order.quantity * price;
    return {
        ...account,
        cash,
        pending: null,
        position: {
            symbol: order.symbol,
            side: order.side === 'buy' ? 'long' : 'short',
            quantity: order.quantity,
            entryPrice: price,
            markPrice: price,
            ...(order.stopLoss === undefined ? {} : { stopLoss: order.stopLoss }),
            ...(order.takeProfit === undefined ? {} : { takeProfit: order.takeProfit }),
            ...(cleanExtraTakeProfits(order.extraTakeProfits) === undefined ? {} : { extraTakeProfits: cleanExtraTakeProfits(order.extraTakeProfits) }),
            openedAt,
            openedBarTime: barTime,
        },
    };
}

export function placePaperOrder(account: PaperAccount, input: PaperOrderInput): PaperAccount {
    if (account.position) throw new Error('Close the open position before placing another paper order.');
    if (account.pending) throw new Error('Cancel or wait for the pending paper order first.');
    if (!input.symbol.trim()) throw new Error('Choose a chart symbol first.');
    if (!positive(input.quantity)) throw new Error('Quantity must be greater than zero.');

    if (input.type === 'market') {
        const bar = input.bar;
        if (!bar || !positive(bar.close)) throw new Error('Waiting for a valid chart candle close.');
        validatePaperBracketLevels(input.side, bar.close, input.stopLoss, input.takeProfit, input.extraTakeProfits);
        return fillEntry(account, {
            symbol: input.symbol,
            side: input.side,
            quantity: input.quantity,
            ...(input.stopLoss === undefined ? {} : { stopLoss: input.stopLoss }),
            ...(input.takeProfit === undefined ? {} : { takeProfit: input.takeProfit }),
            ...(cleanExtraTakeProfits(input.extraTakeProfits) === undefined ? {} : { extraTakeProfits: cleanExtraTakeProfits(input.extraTakeProfits) }),
        }, bar.close, bar.time, input.placedAt ?? Date.now());
    }

    if (!positive(input.price)) throw new Error('Limit price must be greater than zero.');
    validatePaperBracketLevels(input.side, input.price, input.stopLoss, input.takeProfit, input.extraTakeProfits);
    assertAffordable(account, input.quantity, input.price, input.bar?.close);

    const order: PendingPaperOrder = {
        symbol: input.symbol,
        side: input.side,
        quantity: input.quantity,
        limitPrice: input.price,
        ...(input.stopLoss === undefined ? {} : { stopLoss: input.stopLoss }),
        ...(input.takeProfit === undefined ? {} : { takeProfit: input.takeProfit }),
        ...(cleanExtraTakeProfits(input.extraTakeProfits) === undefined ? {} : { extraTakeProfits: cleanExtraTakeProfits(input.extraTakeProfits) }),
        placedAt: input.placedAt ?? Date.now(),
        ...(input.bar ? { placedBarTime: input.bar.time } : {}),
    };

    // A marketable limit fills at the current close, with bracket validation at that fill.
    const currentClose = input.bar?.close;
    const marketable = positive(currentClose) && (input.side === 'buy' ? currentClose <= order.limitPrice : currentClose >= order.limitPrice);
    if (marketable) {
        return fillEntry(account, order, currentClose, input.bar!.time, input.placedAt ?? Date.now());
    }
    return { ...account, pending: order };
}

function closePosition(
    account: PaperAccount,
    exitPrice: number,
    closedAt: number,
    reason: ClosedPaperTrade['reason'],
): PaperAccount {
    const position = account.position;
    if (!position) return account;
    const sign = positionSign(position);
    // A stop/manual close after partial TP fills only settles the quantity still open.
    const remaining = paperRemainingQuantity(position);
    const realizedPnl = sign * (exitPrice - position.entryPrice) * remaining;
    const cash = account.cash + sign * remaining * exitPrice;
    const trade: ClosedPaperTrade = {
        symbol: position.symbol,
        side: position.side,
        quantity: remaining,
        entryPrice: position.entryPrice,
        exitPrice,
        realizedPnl,
        openedAt: position.openedAt,
        closedAt,
        reason,
    };
    return { ...account, cash, realizedPnl: account.realizedPnl + realizedPnl, position: null, history: [trade, ...account.history].slice(0, 100) };
}

export function closePaperPosition(account: PaperAccount, symbol: string, price: number, closedAt = Date.now()): PaperAccount {
    if (!account.position) throw new Error('There is no open paper position.');
    if (account.position.symbol !== symbol) throw new Error(`Switch the chart back to ${account.position.symbol} to close this position.`);
    if (!positive(price)) throw new Error('A valid chart price is required to close the position.');
    return closePosition({ ...account, position: { ...account.position, markPrice: price } }, price, closedAt, 'manual');
}

/** Update or clear optional bracket levels after entry (e.g. by dragging chart lines). */
export function setPaperBrackets(
    account: PaperAccount,
    symbol: string,
    patch: { stopLoss?: number | null; takeProfit?: number | null; extraTakeProfits?: PaperTakeProfitLevel[] | null },
): PaperAccount {
    const position = account.position;
    if (!position) throw new Error('There is no open paper position.');
    if (position.symbol !== symbol) throw new Error(`Switch the chart back to ${position.symbol} to manage its bracket levels.`);

    const next = { ...position };
    if (Object.prototype.hasOwnProperty.call(patch, 'stopLoss')) {
        if (patch.stopLoss != null) {
            validatePaperBracketLevels(position.side === 'long' ? 'buy' : 'sell', position.entryPrice, patch.stopLoss, undefined);
        }
        if (patch.stopLoss == null) delete next.stopLoss;
        else next.stopLoss = patch.stopLoss;
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'takeProfit')) {
        if (patch.takeProfit != null) {
            validatePaperBracketLevels(position.side === 'long' ? 'buy' : 'sell', position.entryPrice, undefined, patch.takeProfit);
            next.takeProfit = patch.takeProfit;
        } else {
            delete next.takeProfit;
        }
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'extraTakeProfits')) {
        if (patch.extraTakeProfits == null) {
            delete next.extraTakeProfits;
        } else {
            const cleaned = cleanExtraTakeProfits(patch.extraTakeProfits);
            // Keep already-filled levels filled (they are history, not pending levels).
            const previous = new Map((position.extraTakeProfits ?? []).filter((l) => l.filled).map((l) => [l.price, l]));
            const merged = (cleaned ?? []).map((level) => previous.has(level.price) ? { ...level, filled: true } : level);
            validatePaperBracketLevels(position.side === 'long' ? 'buy' : 'sell', position.entryPrice, undefined, next.takeProfit, merged);
            if (merged.length === 0) delete next.extraTakeProfits;
            else next.extraTakeProfits = merged;
        }
    }
    return { ...account, position: next };
}

export function cancelPaperOrder(account: PaperAccount): PaperAccount {
    if (!account.pending) return account;
    return { ...account, pending: null };
}

function limitTouched(order: PendingPaperOrder, bar: OHLCV): boolean {
    return order.side === 'buy' ? bar.low <= order.limitPrice : bar.high >= order.limitPrice;
}

function limitFillPrice(order: PendingPaperOrder): number {
    // Avoid modeling gap-through price improvement without tick data; a fill at the entered
    // limit also keeps its attached stop/target relationships unambiguous.
    return order.limitPrice;
}

export function updatePaperAccountOnBar(account: PaperAccount, symbol: string, bar: OHLCV): PaperAccount {
    if (!positive(bar.close) || !Number.isFinite(bar.time)) return account;

    let next = account;
    const pending = account.pending;
    if (pending?.symbol === symbol && (pending.placedBarTime === undefined || bar.time > pending.placedBarTime) && limitTouched(pending, bar)) {
        next = fillEntry(account, pending, limitFillPrice(pending), bar.time, Date.now());
    }

    const position = next.position;
    if (!position || position.symbol !== symbol) return next;

    const marked: PaperAccount = { ...next, position: { ...position, markPrice: bar.close } };
    if (bar.time < position.openedBarTime) return marked;

    const long = position.side === 'long';
    // The entry candle can contain pre-entry extremes. Use only its live close after entry;
    // later candles use their range, resolving ambiguous stop/target double-hits to the stop.
    const entryCandle = bar.time === position.openedBarTime;
    const stopHit = position.stopLoss !== undefined && (long
        ? (entryCandle ? bar.close <= position.stopLoss : bar.low <= position.stopLoss)
        : (entryCandle ? bar.close >= position.stopLoss : bar.high >= position.stopLoss));

    if (stopHit) {
        const stop = position.stopLoss!;
        const gappedThrough = long ? bar.open < stop : bar.open > stop;
        return closePosition(marked, entryCandle ? bar.close : gappedThrough ? bar.open : stop, Date.now(), 'stop loss');
    }

    // Take-profit levels, nearest first (main TP, then extras in stored order). A level hit
    // closes only its own share; the position (and its SL) shrinks to what remains. On the
    // entry candle only the close counts, so a level fills at the close, not its own price.
    const levels: Array<{ price: number; fraction: number; extraIndex?: number }> = [];
    if (position.takeProfit !== undefined) levels.push({ price: position.takeProfit, fraction: 1 });
    (position.extraTakeProfits ?? []).forEach((level, extraIndex) => {
        if (!level.filled) levels.push({ price: level.price, fraction: level.fraction, extraIndex });
    });
    let working = marked;
    for (const level of levels) {
        const current = working.position;
        if (!current) break;
        const hit = long
            ? (entryCandle ? bar.close >= level.price : bar.high >= level.price)
            : (entryCandle ? bar.close <= level.price : bar.low <= level.price);
        if (!hit) continue;
        const gappedFavorably = long ? bar.open > level.price : bar.open < level.price;
        const exitPrice = entryCandle ? bar.close : gappedFavorably ? bar.open : level.price;
        if (level.extraIndex === undefined) {
            // Main TP closes everything still open (its share is whatever remains).
            return closePosition(working, exitPrice, Date.now(), 'take profit');
        }
        const sign = positionSign(current);
        const closeQty = current.quantity * level.fraction;
        const pnl = sign * (exitPrice - current.entryPrice) * closeQty;
        const cash = working.cash + sign * closeQty * exitPrice;
        const trade: ClosedPaperTrade = {
            symbol: current.symbol,
            side: current.side,
            quantity: closeQty,
            entryPrice: current.entryPrice,
            exitPrice,
            realizedPnl: pnl,
            openedAt: current.openedAt,
            closedAt: Date.now(),
            reason: 'take profit',
        };
        const extras = (current.extraTakeProfits ?? []).map((l, i) => i === level.extraIndex ? { ...l, filled: true } : l);
        working = {
            ...working,
            cash,
            realizedPnl: working.realizedPnl + pnl,
            position: { ...current, extraTakeProfits: extras },
            history: [trade, ...working.history].slice(0, 100),
        };
        if (paperRemainingQuantity(working.position!) <= 0) {
            // Every share is taken: the position is flat.
            return { ...working, position: null };
        }
    }
    return working;
}

function isAccount(value: unknown): value is PaperAccount {
    if (!value || typeof value !== 'object') return false;
    const candidate = value as Partial<PaperAccount>;
    return candidate.version === 1
        && positive(candidate.startingBalance)
        && typeof candidate.cash === 'number'
        && Number.isFinite(candidate.cash)
        && typeof candidate.realizedPnl === 'number'
        && Number.isFinite(candidate.realizedPnl)
        && (candidate.position === null || Boolean(candidate.position && positive(candidate.position.quantity) && positive(candidate.position.entryPrice)))
        && (candidate.pending === null || Boolean(candidate.pending && positive(candidate.pending.quantity) && positive(candidate.pending.limitPrice)))
        && Array.isArray(candidate.history);
}

export function loadPaperAccount(storage?: Pick<Storage, 'getItem'> | null): PaperAccount {
    try {
        const source = storage ?? globalThis.localStorage;
        const serialized = source.getItem(PAPER_STORAGE_KEY);
        if (serialized) {
            const parsed: unknown = JSON.parse(serialized);
            if (isAccount(parsed)) return parsed;
        }
    } catch {
        // Storage can be blocked by browser policy; the current page still runs in memory.
    }
    return createPaperAccount();
}

export function savePaperAccount(account: PaperAccount, storage?: Pick<Storage, 'setItem'> | null): void {
    try {
        const target = storage ?? globalThis.localStorage;
        target.setItem(PAPER_STORAGE_KEY, JSON.stringify(account));
    } catch {
        // Storage can be blocked by browser policy; the current page still runs in memory.
    }
}
