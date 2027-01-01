import { describe, expect, it } from 'vitest';
import {
    DEFAULT_SWING_SETTINGS,
    findConfirmedSwings,
    type Ict1Candle,
} from '../playground/ict/ict1-analysis';

function makeCandles(highs: readonly number[], lows: readonly number[]): Ict1Candle[] {
    return highs.map((high, index) => {
        const low = lows[index]!;
        const open = (high + low) / 2;
        return { time: index, open, high, low, close: open };
    });
}

describe('ICT1 confirmed swing analysis', () => {
    it('defaults to two bars on both sides of a confirmed pivot', () => {
        expect(DEFAULT_SWING_SETTINGS).toEqual({ leftBars: 2, rightBars: 2 });
        const points = findConfirmedSwings(makeCandles(
            [1, 2, 8, 3, 2, 9],
            [0, 1, 2, 3, 4, 5],
        ));
        expect(points.map(({ index, kind, price, label }) => [index, kind, price, label]))
            .toEqual([[2, 'high', 8, 'SH']]);
    });

    it('does not emit a swing from the unconfirmed tail', () => {
        const points = findConfirmedSwings(makeCandles(
            [1, 2, 3, 4, 9, 5],
            [0, 1, 2, 3, 4, 5],
        ));
        expect(points).toEqual([]);
    });

    it('keeps the first bar of an equal-price pivot plateau', () => {
        const points = findConfirmedSwings(makeCandles(
            [1, 4, 7, 7, 6, 5],
            [0, 1, 2, 3, 4, 5],
        ));
        expect(points.map(({ index, kind, price, label }) => [index, kind, price, label]))
            .toEqual([[2, 'high', 7, 'SH']]);
    });

    it('replaces consecutive same-kind pivots with the more extreme one', () => {
        const points = findConfirmedSwings(makeCandles(
            [1, 2, 8, 4, 2, 3, 9, 5, 4],
            [0, 1, 2, 3, 4, 5, 6, 7, 8],
        ));
        expect(points.map(({ index, kind, price, label }) => [index, kind, price, label]))
            .toEqual([[6, 'high', 9, 'SH']]);
    });

    it('classifies successive highs and lows as SH/SL, HH/HL, and LH/LL', () => {
        const highs = Array<number>(20).fill(5);
        const lows = Array<number>(20).fill(3);
        highs[2] = 8;
        highs[8] = 10;
        highs[14] = 9;
        lows[5] = 1;
        lows[11] = 2;
        lows[17] = 0;

        const points = findConfirmedSwings(makeCandles(highs, lows));
        expect(points.map(({ index, kind, price, label }) => [index, kind, price, label]))
            .toEqual([
                [2, 'high', 8, 'SH'],
                [5, 'low', 1, 'SL'],
                [8, 'high', 10, 'HH'],
                [11, 'low', 2, 'HL'],
                [14, 'high', 9, 'LH'],
                [17, 'low', 0, 'LL'],
            ]);
    });
});
