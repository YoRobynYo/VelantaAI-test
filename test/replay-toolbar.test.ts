import { describe, expect, it } from 'vitest';
import {
    parseReplayDate,
    replayDayBoundsAt,
    replayDayIsComplete,
    replayTimeframeOption,
    REPLAY_TIMEFRAMES,
} from '../playground/replay';

describe('playground Replay timeframe choices', () => {
    it('offers 15m, 30m, 1h, 4h, and Daily', () => {
        expect(REPLAY_TIMEFRAMES.map(({ label }) => label)).toEqual(['15m', '30m', '1h', '4h', 'Daily']);
    });

    it('preserves supported intervals and defaults unsupported chart intervals to 30m', () => {
        expect(replayTimeframeOption('15')).toBe('15');
        expect(replayTimeframeOption('30')).toBe('30');
        expect(replayTimeframeOption('60')).toBe('60');
        expect(replayTimeframeOption('240')).toBe('240');
        expect(replayTimeframeOption('D')).toBe('D');
        expect(replayTimeframeOption('1D')).toBe('D');
        expect(replayTimeframeOption('5')).toBe('30');
    });
});

describe('playground Replay date and day boundary', () => {
    it('uses local midnight for a date selection and bounds playback at the following midnight', () => {
        const value = '2026-12-30';
        const from = new Date(`${value}T00:00:00`);
        const dayEnd = new Date(from);
        dayEnd.setDate(dayEnd.getDate() + 1);

        expect(parseReplayDate(value)).toEqual({
            from: from.getTime(),
            dayEnd: dayEnd.getTime(),
        });
    });

    it('rejects empty and malformed calendar dates', () => {
        expect(parseReplayDate('')).toBeNull();
        expect(parseReplayDate('not-a-date')).toBeNull();
        expect(parseReplayDate('2026-2-3')).toBeNull();
    });

    it('keeps the clicked candle as the replay start while deriving that candle’s local day end', () => {
        const clickedBar = new Date('2026-12-30T13:45').getTime();
        const expectedEnd = new Date(clickedBar);
        expectedEnd.setHours(0, 0, 0, 0);
        expectedEnd.setDate(expectedEnd.getDate() + 1);

        expect(replayDayBoundsAt(clickedBar)).toEqual({ from: clickedBar, dayEnd: expectedEnd.getTime() });
    });

    it('continues within the selected day and considers the next day or exhausted history complete', () => {
        const dayEnd = new Date(2026, 11, 31).getTime();
        expect(replayDayIsComplete(dayEnd - 1, dayEnd)).toBe(false);
        expect(replayDayIsComplete(dayEnd, dayEnd)).toBe(true);
        expect(replayDayIsComplete(null, dayEnd)).toBe(true);
    });
});
