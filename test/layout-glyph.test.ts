// The topbar's layout button draws the CURRENT layout as a clear multi-screen glyph:
// a bold 16px frame with seams only where neighboring tracks hold different slots
// (one screen = `[ ]`, four screens = a 2×2 grid), placed at the declared track
// weights. Clicking the button opens the layout picker menu.
import { describe, it, expect, beforeAll } from 'vitest';
import { layoutGlyph, layoutDefinition, layoutForGrid, registerBuiltinLayouts, screenChoices, type LayoutDefinition } from '../src/workspace/layouts';

beforeAll(() => registerBuiltinLayouts());

/** The seam path of a glyph (`''` when it draws the frame alone: one screen, `[ ]`). */
function seams(svg: string): string {
    return /<path d="([^"]*)"/.exec(svg)?.[1] ?? '';
}

function builtin(id: string): LayoutDefinition {
    const def = layoutDefinition(id);
    if (!def) throw new Error(`no builtin layout ${id}`);
    return def;
}

describe('layoutGlyph', () => {
    it('speaks the topbar icon language: 16px box, currentColor, round joins, bold frame', () => {
        const svg = layoutGlyph(builtin('4'));
        expect(svg).toMatch(/^<svg /);
        expect(svg).toContain('viewBox="0 0 16 16"');
        expect(svg).toContain('stroke="currentColor"');
        expect(svg).toContain('stroke-linejoin="round"');
        expect(svg).toContain('<rect x="1.5" y="1.5" width="13" height="13" rx="1.5" fill="none" stroke-width="1.7"/>');
        expect(svg).toContain('stroke-width="1.7"');
    });

    it('draws each built-in layout', () => {
        expect(seams(layoutGlyph(builtin('1')))).toBe('');
        expect(layoutGlyph(builtin('1'))).not.toContain('<path');
        expect(seams(layoutGlyph(builtin('2h')))).toBe('M8 1.5V14.5');
        expect(seams(layoutGlyph(builtin('2v')))).toBe('M1.5 8H14.5');
        // 3 screens: one tall chart beside two stacked — the vertical seam runs
        // full height, the horizontal one only splits the right column.
        expect(seams(layoutGlyph(builtin('3')))).toBe('M8 1.5V14.5M8 8H14.5');
        expect(seams(layoutGlyph(builtin('4')))).toBe('M8 1.5V14.5M1.5 8H14.5');
        expect(seams(layoutGlyph(builtin('8')))).toBe('M4.75 1.5V14.5M8 1.5V14.5M11.25 1.5V14.5M1.5 8H14.5');
    });

    it('offers exactly 1, 2, 3, then 4 screens, in that order', () => {
        const choices = screenChoices();
        expect(choices.map((c) => c.cells.length)).toEqual([1, 2, 3, 4]);
        expect(choices.map((c) => c.id)).toEqual(['1', '2h', '3', '4']);
    });

    it('draws the picker-composed grids', () => {
        expect(seams(layoutGlyph(layoutForGrid(3, 3)))).toBe('M5.83 1.5V14.5M10.17 1.5V14.5M1.5 5.83H14.5M1.5 10.17H14.5');
        expect(seams(layoutGlyph(layoutForGrid(1, 3)))).toBe('M5.83 1.5V14.5M10.17 1.5V14.5');
    });

    it('keeps a spanning cell whole in an uneven arrangement (one big cell + two small)', () => {
        const bigLeft: LayoutDefinition = {
            id: 'big-left',
            label: 'Big left',
            cols: [2, 1],
            rows: [1, 1],
            areas: ['main a', 'main b'],
            cells: [
                { id: 'c1', area: 'main' },
                { id: 'c2', area: 'a' },
                { id: 'c3', area: 'b' },
            ],
        };
        // The vertical seam runs the full height at 2/3; the horizontal one only splits the right column.
        expect(seams(layoutGlyph(bigLeft))).toBe('M10.17 1.5V14.5M10.17 8H14.5');

        const wideTop: LayoutDefinition = {
            id: 'wide-top',
            label: 'Wide top',
            cols: [1, 1],
            rows: [1, 1],
            areas: ['top top', 'l r'],
            cells: [
                { id: 'c1', area: 'top' },
                { id: 'c2', area: 'l' },
                { id: 'c3', area: 'r' },
            ],
        };
        expect(seams(layoutGlyph(wideTop))).toBe('M8 8V14.5M1.5 8H14.5');
    });

    it('places seams at the declared track weights', () => {
        const weighted: LayoutDefinition = {
            id: 'wide-left',
            label: 'Wide left',
            cols: [3, 1],
            rows: [1],
            cells: [{ id: 'c1' }, { id: 'c2' }],
        };
        expect(seams(layoutGlyph(weighted))).toBe('M11.25 1.5V14.5');
    });
});
