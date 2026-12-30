import { describe, expect, it } from 'vitest';
import { parseReplayDateTime, replayDayIsComplete } from '../playground/replay';

describe('playground Replay date and day boundary', () => {
    it('uses the selected local point as the replay start and the next local midnight as the stop boundary', () => {
        const value = '2026-12-30T13:45';
        const expectedStart = new Date(value);
        const expectedEnd = new Date(expectedStart);
        expectedEnd.setHours(0, 0, 0, 0);
        expectedEnd.setDate(expectedEnd.getDate() + 1);

        expect(parseReplayDateTime(value)).toEqual({
            from: expectedStart.getTime(),
            dayEnd: expectedEnd.getTime(),
        });
    });

    it('rejects an empty or invalid date/time value', () => {
        expect(parseReplayDateTime('')).toBeNull();
        expect(parseReplayDateTime('not-a-date')).toBeNull();
    });

    it('continues within the selected day and considers the next day or exhausted history complete', () => {
        const dayEnd = new Date(2026, 11, 31).getTime();
        expect(replayDayIsComplete(dayEnd - 1, dayEnd)).toBe(false);
        expect(replayDayIsComplete(dayEnd, dayEnd)).toBe(true);
        expect(replayDayIsComplete(null, dayEnd)).toBe(true);
    });
});
