import { describe, expect, it } from 'vitest';
import type { SerializedDrawing } from '../src/core/drawings/Drawing';
import { duplicatePositionPlanIds, findPositionPlanDrawing, PositionPlanDismissals, POSITION_PLAN_PREFIX } from '../playground/trade-ticket-preview';

function plan(id: string, symbol: string): SerializedDrawing {
    return {
        id,
        type: 'position',
        paneId: 'price',
        anchors: [],
        style: {},
        text: { value: `${POSITION_PLAN_PREFIX}${symbol}` },
        props: { dragHandlesOnly: true, showProgress: false, showText: false },
        locked: false,
        visible: true,
        zIndex: 0,
        createdAt: 0,
    } as unknown as SerializedDrawing;
}

function userDrawing(id: string): SerializedDrawing {
    return {
        ...plan(id, 'binance:BTCUSDT'),
        text: { value: 'My position drawing' },
        props: {},
    } as SerializedDrawing;
}

describe('paper ticket position previews', () => {
    it('keeps one preview per symbol and prefers the currently tracked preview', () => {
        const drawings = [plan('btc-old', 'binance:BTCUSDT'), plan('eth', 'binance:ETHUSDT'), plan('btc-current', 'binance:BTCUSDT')];
        expect(findPositionPlanDrawing(drawings, 'binance:BTCUSDT', 'btc-current')?.id).toBe('btc-current');
        expect(duplicatePositionPlanIds(drawings, 'btc-current')).toEqual(['btc-old']);
    });

    it('does not classify or remove the user’s ordinary position drawing', () => {
        const drawings = [userDrawing('mine'), plan('btc-a', 'binance:BTCUSDT'), plan('btc-b', 'binance:BTCUSDT')];
        expect(duplicatePositionPlanIds(drawings)).toEqual(['btc-b']);
    });

    it('remembers dismissal independently for each chart and symbol until restored', () => {
        const dismissals = new PositionPlanDismissals();
        const chartA = {};
        const chartB = {};
        dismissals.dismiss(chartA, 'binance:BTCUSDT');
        expect(dismissals.has(chartA, 'binance:BTCUSDT')).toBe(true);
        expect(dismissals.has(chartA, 'binance:ETHUSDT')).toBe(false);
        expect(dismissals.has(chartB, 'binance:BTCUSDT')).toBe(false);
        dismissals.restore(chartA, 'binance:BTCUSDT');
        expect(dismissals.has(chartA, 'binance:BTCUSDT')).toBe(false);
    });
});
