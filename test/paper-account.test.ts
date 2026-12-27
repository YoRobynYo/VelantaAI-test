import { describe, expect, it } from 'vitest';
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
    setPaperBrackets,
    savePaperAccount,
    updatePaperAccountOnBar,
    type PaperAccount,
} from '../playground/paper-account';
import type { OHLCV } from '../src/core/model/ohlcv';

function bar(time: number, open: number, high: number, low: number, close: number): OHLCV {
    return { time, open, high, low, close };
}

describe('local paper account', () => {
    it('starts at $500 and enforces 1× affordability for a market order', () => {
        const account = createPaperAccount();
        expect(account.startingBalance).toBe(DEFAULT_PAPER_BALANCE);
        expect(paperBuyingPower(account)).toBe(500);
        expect(() => placePaperOrder(account, {
            symbol: 'BTCUSDT', side: 'buy', type: 'market', quantity: 0.02, bar: bar(1, 30_000, 30_100, 29_900, 30_000),
        })).toThrow(/only 500\.00 are available at 1×/);

        const opened = placePaperOrder(account, {
            symbol: 'BTCUSDT', side: 'buy', type: 'market', quantity: 0.01, bar: bar(1, 30_000, 30_100, 29_900, 30_000), placedAt: 10,
        });
        expect(opened.position).toMatchObject({ side: 'long', quantity: 0.01, entryPrice: 30_000 });
        expect(paperEquity(opened, 30_000)).toBe(500);
        expect(paperBuyingPower(opened, 30_000)).toBe(200);
    });

    it('opens a fully collateralized short and realizes P/L on close', () => {
        const opened = placePaperOrder(createPaperAccount(), {
            symbol: 'BTCUSDT', side: 'sell', type: 'market', quantity: 0.01, bar: bar(1, 30_000, 30_100, 29_900, 30_000), placedAt: 10,
        });
        expect(opened.position?.side).toBe('short');
        expect(paperEquity(opened, 30_000)).toBe(500);
        expect(paperBuyingPower(opened, 30_000)).toBe(200);

        const marked = updatePaperAccountOnBar(opened, 'BTCUSDT', bar(2, 29_000, 29_500, 19_500, 20_000));
        expect(paperEquity(marked, 20_000)).toBe(600);
        const closed = closePaperPosition(marked, 'BTCUSDT', 20_000, 20);
        expect(closed.cash).toBe(600);
        expect(closed.realizedPnl).toBe(100);
        expect(closed.history[0]?.realizedPnl).toBe(100);
        expect(closed.position).toBeNull();
    });

    it('accepts a $100 quote-value buy or sell at a $50,000 market price', () => {
        const quantity = paperQuantityForNotional(100, 50_000);
        expect(quantity).toBe(0.002);
        for (const side of ['buy', 'sell'] as const) {
            const opened = placePaperOrder(createPaperAccount(), {
                symbol: 'BTCUSDT',
                side,
                type: 'market',
                quantity,
                stopLoss: side === 'buy' ? 49_500 : 50_500,
                takeProfit: side === 'buy' ? 50_500 : 49_500,
                bar: bar(1, 50_000, 50_100, 49_900, 50_000),
            });
            expect(opened.position).toMatchObject({
                side: side === 'buy' ? 'long' : 'short',
                quantity: 0.002,
                stopLoss: side === 'buy' ? 49_500 : 50_500,
                takeProfit: side === 'buy' ? 50_500 : 49_500,
            });
            expect(paperBuyingPower(opened, 50_000)).toBe(400);
        }
        expect(() => paperQuantityForNotional(0, 50_000)).toThrow(/trade value must be greater than zero/i);
    });

    it('reserves buying power for a limit order and does not fill from the placement candle', () => {
        const placementBar = bar(1, 50_000, 51_000, 48_000, 50_500);
        const pending = placePaperOrder(createPaperAccount(), {
            symbol: 'BTCUSDT', side: 'buy', type: 'limit', quantity: 0.01, price: 49_000, bar: placementBar, placedAt: 10,
        });
        expect(pending.pending?.limitPrice).toBe(49_000);
        expect(paperBuyingPower(pending)).toBe(10);
        expect(updatePaperAccountOnBar(pending, 'BTCUSDT', placementBar)).toBe(pending);

        const filled = updatePaperAccountOnBar(pending, 'BTCUSDT', bar(2, 49_500, 50_000, 48_500, 49_000));
        expect(filled.pending).toBeNull();
        expect(filled.position).toMatchObject({ side: 'long', quantity: 0.01, entryPrice: 49_000 });
        expect(paperEquity(filled, 49_000)).toBe(500);
        expect(paperBuyingPower(filled, 49_000)).toBe(10);

        const cancelled = cancelPaperOrder({ ...pending, position: null });
        expect(cancelled.pending).toBeNull();
        expect(paperBuyingPower(cancelled)).toBe(500);
    });

    it('checks entry-candle brackets from the latest close and resolves later double-hits conservatively', () => {
        const entryBar = bar(1, 100, 120, 80, 100);
        const opened = placePaperOrder(createPaperAccount(), {
            symbol: 'BTCUSDT', side: 'buy', type: 'market', quantity: 1, stopLoss: 90, takeProfit: 110, bar: entryBar, placedAt: 10,
        });
        const stillOpen = updatePaperAccountOnBar(opened, 'BTCUSDT', entryBar);
        expect(stillOpen.position).not.toBeNull(); // the pre-entry high/low are not reused as exits

        const exited = updatePaperAccountOnBar(stillOpen, 'BTCUSDT', bar(2, 105, 115, 85, 100));
        expect(exited.position).toBeNull();
        expect(exited.history[0]).toMatchObject({ reason: 'stop loss', exitPrice: 90, realizedPnl: -10 });
        expect(exited.realizedPnl).toBe(-10);
        expect(exited.cash).toBe(490);
    });

    it('allows the reset balance to be changed and persists the local account', () => {
        const values = new Map<string, string>();
        const storage = {
            getItem: (key: string) => values.get(key) ?? null,
            setItem: (key: string, value: string) => { values.set(key, value); },
        };
        const changed: PaperAccount = createPaperAccount(750);
        savePaperAccount(changed, storage);
        expect(loadPaperAccount(storage)).toEqual(changed);
        expect(createPaperAccount(750).cash).toBe(750);
        expect(() => createPaperAccount(0)).toThrow(/greater than zero/);
    });

    it('validates directional stop and target prices', () => {
        const current = bar(1, 100, 101, 99, 100);
        expect(() => placePaperOrder(createPaperAccount(), {
            symbol: 'BTCUSDT', side: 'buy', type: 'market', quantity: 1, stopLoss: 101, bar: current,
        })).toThrow(/stop loss must be below entry/i);
        expect(() => placePaperOrder(createPaperAccount(), {
            symbol: 'BTCUSDT', side: 'sell', type: 'market', quantity: 1, takeProfit: 101, bar: current,
        })).toThrow(/take profit must be below entry/i);
    });

    it('updates draggable bracket levels and honors the prices on later candles', () => {
        const opened = placePaperOrder(createPaperAccount(), {
            symbol: 'BTCUSDT', side: 'buy', type: 'market', quantity: 1, bar: bar(1, 100, 101, 99, 100), placedAt: 10,
        });
        const adjusted = setPaperBrackets(opened, 'BTCUSDT', { stopLoss: 95, takeProfit: 110 });
        expect(adjusted.position).toMatchObject({ stopLoss: 95, takeProfit: 110 });
        expect(() => setPaperBrackets(adjusted, 'BTCUSDT', { stopLoss: 100 })).toThrow(/stop loss must be below entry/i);
        expect(() => setPaperBrackets(adjusted, 'BTCUSDT', { takeProfit: 95 })).toThrow(/take profit must be above entry/i);

        const stopped = updatePaperAccountOnBar(adjusted, 'BTCUSDT', bar(2, 94, 96, 93, 94));
        expect(stopped.position).toBeNull();
        expect(stopped.history[0]).toMatchObject({ reason: 'stop loss', exitPrice: 94, realizedPnl: -6 });
        expect(setPaperBrackets(opened, 'BTCUSDT', { stopLoss: null }).position?.stopLoss).toBeUndefined();
    });

    it('fills extra take-profit levels partially and shrinks the SL remainder', () => {
        const opened = placePaperOrder(createPaperAccount(), {
            symbol: 'BTCUSDT', side: 'buy', type: 'market', quantity: 2,
            stopLoss: 90, takeProfit: 110,
            extraTakeProfits: [{ price: 105, fraction: 0.5 }, { price: 115, fraction: 0.2 }],
            bar: bar(1, 100, 101, 99, 100), placedAt: 10,
        });
        expect(opened.position?.extraTakeProfits).toEqual([{ price: 105, fraction: 0.5 }, { price: 115, fraction: 0.2 }]);
        expect(paperRemainingQuantity(opened.position!)).toBe(2);

        // TP2 (105, 50%) fills: 1 unit closes at +5, 1 unit remains for SL/main TP.
        const afterTp2 = updatePaperAccountOnBar(opened, 'BTCUSDT', bar(2, 100, 106, 99, 104));
        expect(afterTp2.position).not.toBeNull();
        expect(afterTp2.position?.extraTakeProfits?.[0]?.filled).toBe(true);
        expect(paperRemainingQuantity(afterTp2.position!)).toBeCloseTo(1);
        expect(afterTp2.realizedPnl).toBe(5);
        expect(afterTp2.history[0]).toMatchObject({ reason: 'take profit', quantity: 1, exitPrice: 105, realizedPnl: 5 });

        // SL now covers only the remaining unit: -10 on 1 unit, plus the banked +5.
        const stopped = updatePaperAccountOnBar(afterTp2, 'BTCUSDT', bar(3, 95, 96, 89, 94));
        expect(stopped.position).toBeNull();
        expect(stopped.realizedPnl).toBeCloseTo(-5);
        expect(stopped.history[0]).toMatchObject({ reason: 'stop loss', quantity: 1, exitPrice: 90, realizedPnl: -10 });
    });

    it('rejects extra take-profit levels totalling more than 100%', () => {
        expect(() => placePaperOrder(createPaperAccount(), {
            symbol: 'BTCUSDT', side: 'buy', type: 'market', quantity: 1, takeProfit: 110,
            extraTakeProfits: [{ price: 115, fraction: 0.6 }, { price: 120, fraction: 0.5 }],
            bar: bar(1, 100, 101, 99, 100),
        })).toThrow(/more than 100%/i);
        expect(() => placePaperOrder(createPaperAccount(), {
            symbol: 'BTCUSDT', side: 'buy', type: 'market', quantity: 1,
            extraTakeProfits: [{ price: 95, fraction: 0.5 }],
            bar: bar(1, 100, 101, 99, 100),
        })).toThrow(/take profit must be above entry/i);
    });

    it('closes the remainder at the main TP after an extra level fills', () => {
        const opened = placePaperOrder(createPaperAccount(), {
            symbol: 'BTCUSDT', side: 'sell', type: 'market', quantity: 1,
            stopLoss: 110, takeProfit: 90,
            extraTakeProfits: [{ price: 95, fraction: 0.5 }],
            bar: bar(1, 100, 101, 99, 100), placedAt: 10,
        });
        const afterExtra = updatePaperAccountOnBar(opened, 'BTCUSDT', bar(2, 100, 101, 94, 96));
        expect(afterExtra.position).not.toBeNull();
        expect(afterExtra.realizedPnl).toBeCloseTo(2.5);
        const done = updatePaperAccountOnBar(afterExtra, 'BTCUSDT', bar(3, 95, 96, 89, 91));
        expect(done.position).toBeNull();
        expect(done.history[0]).toMatchObject({ reason: 'take profit', quantity: 0.5, exitPrice: 90, realizedPnl: 5 });
        expect(done.realizedPnl).toBeCloseTo(7.5);
    });
});
