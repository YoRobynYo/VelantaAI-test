import { describe, it, expect } from 'vitest';
import { analyzeIct2, ict2London1330MarkerIndices, ict2LondonOpenSignalIndices, type Ict2Bar, type Ict2Event } from '../playground/ict/ict2-analysis';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const PRIOR_DAY = Date.UTC(2026, 0, 1);
const ACTIVE_DAY = PRIOR_DAY + DAY;

function priorBars(hours = Array.from({ length: 24 }, (_, i) => i)): Ict2Bar[] {
    return hours.map((hour) => ({
        time: PRIOR_DAY + hour * HOUR,
        open: 100,
        high: hour === 6 ? 110 : 105,
        low: hour === 7 ? 90 : 95,
        close: 100,
    }));
}

function activeBar(hour: number, values: Pick<Ict2Bar, 'open' | 'high' | 'low' | 'close'>): Ict2Bar {
    return { time: ACTIVE_DAY + hour * HOUR, ...values };
}

function priorHalfHourBars(): Ict2Bar[] {
    return Array.from({ length: 48 }, (_, index) => ({
        time: PRIOR_DAY + index * 30 * 60 * 1000,
        open: 100,
        high: index === 12 ? 110 : 105,
        low: index === 14 ? 90 : 95,
        close: 100,
    }));
}

describe('analyzeIct2', () => {
    it('uses the prior complete UTC day for levels and current UTC date for active segments', () => {
        const result = analyzeIct2([
            ...priorBars(),
            activeBar(0, { open: 100, high: 105, low: 95, close: 100 }),
        ]);

        expect(result.levels).toEqual([
            { activeDate: '2026-01-02', kind: 'PDH', phase: 'waiting-break', price: 110, startIndex: 24, endIndex: 24 },
            { activeDate: '2026-01-02', kind: 'PDL', phase: 'waiting-break', price: 90, startIndex: 24, endIndex: 24 },
        ]);
        expect(result.events).toEqual([]);
    });

    it('sorts break, retest, breakout, and failure events by bar index', () => {
        const result = analyzeIct2([
            ...priorBars(),
            activeBar(0, { open: 100, high: 113, low: 111, close: 112 }),
            activeBar(1, { open: 112, high: 111, low: 109, close: 110 }),
            activeBar(2, { open: 110, high: 112, low: 111.1, close: 111.5 }),
            activeBar(3, { open: 111.5, high: 113, low: 111.1, close: 112 }),
            activeBar(4, { open: 100, high: 101, low: 87, close: 88 }),
            activeBar(5, { open: 88, high: 92, low: 88, close: 91 }),
        ]);

        expect(result.events.map(({ kind, event, barIndex }) => ({ kind, event, barIndex }))).toEqual([
            { kind: 'PDH', event: 'level-broken', barIndex: 24 },
            { kind: 'PDH', event: 'retest', barIndex: 25 },
            { kind: 'PDH', event: 'breakout', barIndex: 26 },
            { kind: 'PDL', event: 'level-broken', barIndex: 28 },
            { kind: 'PDL', event: 'failed', barIndex: 29 },
        ]);
        expect(result.levels.map(({ kind, phase }) => ({ kind, phase }))).toEqual([
            { kind: 'PDH', phase: 'completed' },
            { kind: 'PDL', phase: 'waiting-break' },
        ]);
    });

    it('requires exact line contact for a retest by default', () => {
        const result = analyzeIct2([
            ...priorBars(),
            activeBar(0, { open: 100, high: 112, low: 111, close: 111 }),
            activeBar(1, { open: 111, high: 112, low: 110.01, close: 111 }),
        ]);

        expect(result.events.map(({ event }) => event)).toEqual(['level-broken']);
        expect(result.levels[0]?.phase).toBe('waiting-retest');
    });

    it('uses the selected timeframe interval to set the prior-day bar-count threshold', () => {
        const hours = [...Array.from({ length: 23 }, (_, i) => i), 23 + 55 / 60];
        const bars = [...priorBars(hours), activeBar(0, { open: 100, high: 105, low: 95, close: 100 })];

        expect(analyzeIct2(bars, { barIntervalMs: HOUR }).levels).toHaveLength(2);
        expect(analyzeIct2(bars, { barIntervalMs: 5 * 60 * 1000 }).levels).toEqual([]);
    });

    it('accepts a fully covered prior day on the 30-minute timeframe', () => {
        const bars = [
            ...priorHalfHourBars(),
            { time: ACTIVE_DAY, open: 100, high: 105, low: 95, close: 100 },
        ];

        expect(analyzeIct2(bars, { barIntervalMs: 30 * 60 * 1000 }).levels).toHaveLength(2);
        expect(analyzeIct2(bars, { barIntervalMs: 30 * 60 * 1000 }).levels.map(({ kind, price }) => ({ kind, price }))).toEqual([
            { kind: 'PDH', price: 110 },
            { kind: 'PDL', price: 90 },
        ]);
    });

    it('rejects a prior day that lacks UTC-edge coverage even when its bar count is sufficient', () => {
        const bars = [
            ...priorBars(Array.from({ length: 23 }, (_, i) => i)),
            activeBar(0, { open: 100, high: 105, low: 95, close: 100 }),
        ];

        expect(analyzeIct2(bars, { barIntervalMs: HOUR }).levels).toEqual([]);
    });

    it('flags closed breakout events on weekday 13:30 London bars for 15m and 30m only', () => {
        const bars: Ict2Bar[] = [
            { time: Date.UTC(2026, 0, 5, 13, 30), open: 110, high: 112, low: 109, close: 111 }, // winter: London = UTC
            { time: Date.UTC(2026, 6, 6, 12, 30), open: 110, high: 112, low: 109, close: 111 }, // summer: London = UTC+1
            { time: Date.UTC(2026, 6, 4, 12, 30), open: 110, high: 112, low: 109, close: 111 }, // Saturday
            { time: Date.UTC(2026, 0, 6, 13, 30), open: 111, high: 112, low: 110, close: 111 }, // retest, not a breakout
        ];
        const events: Ict2Event[] = bars.map((bar, barIndex) => ({
            activeDate: '2026-01-05',
            kind: 'PDH',
            direction: 'bullish',
            event: barIndex === 3 ? 'retest' : 'level-broken',
            levelPrice: 110,
            barIndex,
            barTime: bar.time,
            markerPrice: bar.close,
        }));
        const analysis = { levels: [], events };

        expect(ict2LondonOpenSignalIndices(bars, analysis, 15 * 60 * 1000)).toEqual([0, 1]);
        expect(ict2LondonOpenSignalIndices(bars, analysis, 30 * 60 * 1000)).toEqual([0, 1]);
        expect(ict2LondonOpenSignalIndices(bars, analysis, HOUR)).toEqual([]);
        expect(ict2LondonOpenSignalIndices(bars, analysis, 5 * 60 * 1000)).toEqual([]);
    });

    it('marks every 13:30 London candle on 15m, including weekends and both UTC offsets', () => {
        const bars: Ict2Bar[] = [
            { time: Date.UTC(2026, 0, 5, 13, 30), open: 1, high: 2, low: 0, close: 1 }, // winter Monday: London = UTC
            { time: Date.UTC(2026, 6, 4, 12, 30), open: 1, high: 2, low: 0, close: 1 }, // summer Saturday: London = UTC+1
            { time: Date.UTC(2026, 11, 6, 13, 30), open: 1, high: 2, low: 0, close: 1 }, // winter Sunday
            { time: Date.UTC(2026, 6, 6, 13, 30), open: 1, high: 2, low: 0, close: 1 }, // 14:30 London, not a match
        ];

        expect(ict2London1330MarkerIndices(bars, 15 * 60 * 1000)).toEqual([0, 1, 2]);
        expect(ict2London1330MarkerIndices(bars, 30 * 60 * 1000)).toEqual([]);
        expect(ict2London1330MarkerIndices(bars, HOUR)).toEqual([]);
    });
});
