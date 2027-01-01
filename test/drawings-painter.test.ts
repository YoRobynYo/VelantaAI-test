import { describe, it, expect } from 'vitest';
import { DrawingPainter } from '../src/renderers/native/drawings/DrawingPainter';
import { sliceKeyFor } from '../src/renderers/native/drawings/UserDrawingController';
import { createDrawing, PositionTool, type Projector } from '../src/core/drawings';
import { BEARISH } from '../src/core/palette';
import type { VelaTheme } from '../src/core/options';

/** Linear projector: x = time, y = 100 − price, single pane 'price'. */
function fakeProjector(): Projector {
    return {
        xOf: (t) => t,
        yOf: (price, paneId) => (paneId === 'price' ? 100 - price : null),
        pxToPoint: (x, y) => ({ time: x, price: 100 - y }),
        paneIdAtY: () => 'price',
        width: 200,
        height: 100,
    };
}

/** A canvas context that counts `arc()` calls (each selection handle is one arc) and `lineTo()`
 *  ones (a painted line body — handles are arcs only). */
function recordingCtx() {
    let arcs = 0;
    let lines = 0;
    const ctx = {
        globalAlpha: 1,
        setTransform() {},
        clearRect() {},
        beginPath() {},
        closePath() {},
        moveTo() {},
        lineTo() {
            lines += 1;
        },
        arcTo() {},
        stroke() {},
        fill() {},
        setLineDash() {},
        arc() {
            arcs += 1;
        },
        fillRect() {},
        strokeRect() {},
        save() {},
        restore() {},
        translate() {},
        rotate() {},
        fillText() {},
        strokeText() {},
        measureText: () => ({ width: 0 }),
    };
    return { ctx: ctx as unknown as CanvasRenderingContext2D, arcs: () => arcs, lines: () => lines };
}

const theme = { textColor: '#fff', fontFamily: 'sans-serif' } as unknown as VelaTheme;
const hline = (id: string, price: number) => createDrawing('hline', { id, paneId: 'price', anchors: [{ time: 10, price }] })!;

describe('DrawingPainter.paintAll handle highlighting', () => {
    it('paints handles for every selected id', () => {
        const drawings = [hline('a', 30), hline('b', 50)];
        const { ctx, arcs } = recordingCtx();
        new DrawingPainter().paintAll(ctx, drawings, fakeProjector(), theme, { selected: new Set(['a', 'b']) });
        expect(arcs()).toBe(2); // one handle per selected hline
    });

    it('paints handles for the hovered and dragged drawings too', () => {
        const drawings = [hline('a', 30), hline('b', 50)];
        const { ctx, arcs } = recordingCtx();
        new DrawingPainter().paintAll(ctx, drawings, fakeProjector(), theme, { hovered: 'a', dragged: 'b' });
        expect(arcs()).toBe(2);
    });

    it('paints no handles when nothing is targeted', () => {
        const drawings = [hline('a', 30), hline('b', 50)];
        const { ctx, arcs } = recordingCtx();
        new DrawingPainter().paintAll(ctx, drawings, fakeProjector(), theme);
        expect(arcs()).toBe(0);
    });

    // Drawings interleaved into the series stack paint their bodies on the backend-composited
    // layers, but their handles have to come back to the top canvas — buried under the candles
    // they'd be unusable.
    it('paintHighlights draws handles alone, for the highlighted ones only', () => {
        const drawings = [hline('a', 30), hline('b', 50)];
        const { ctx, arcs, lines } = recordingCtx();
        new DrawingPainter().paintHighlights(ctx, drawings, fakeProjector(), new Set(['b']));
        expect(arcs()).toBe(1); // b's handle …
        expect(lines()).toBe(0); // … and neither body
    });
});

describe('DrawingPainter position tool handles', () => {
    function position(id = 'position') {
        const drawing = createDrawing('position', {
            id,
            paneId: 'price',
            anchors: [
                { time: 10, price: 50 },
                { time: 20, price: 40 },
                { time: 20, price: 70 },
            ],
        })!;
        drawing.applySettings({ showText: false, lossColor: '#ff0000', profitColor: '#00ff00' });
        return drawing as PositionTool;
    }

    function positionRecordingCtx() {
        const base = recordingCtx();
        const texts: string[] = [];
        const textPositions: Array<{ text: string; x: number; y: number; fill: string }> = [];
        const circles: Array<{ x: number; y: number; fill: string }> = [];
        const fills: Array<{ x: number; y: number; w: number; h: number; alpha: number }> = [];
        const segments: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
        const coloredSegments: Array<{ x1: number; y1: number; x2: number; y2: number; color: string }> = [];
        const ctx = base.ctx as unknown as Record<string, unknown>;
        let circle: { x: number; y: number } | null = null;
        let start: { x: number; y: number } | null = null;
        ctx.arc = (x: number, y: number) => { circle = { x, y }; };
        ctx.moveTo = (x: number, y: number) => { start = { x, y }; };
        ctx.lineTo = (x: number, y: number) => {
            if (start) {
                segments.push({ x1: start.x, y1: start.y, x2: x, y2: y });
                coloredSegments.push({ x1: start.x, y1: start.y, x2: x, y2: y, color: String(ctx.strokeStyle) });
            }
            start = { x, y };
        };
        ctx.fillRect = (x: number, y: number, w: number, h: number) => {
            fills.push({ x, y, w, h, alpha: Number(ctx.globalAlpha) });
        };
        ctx.fill = () => {
            if (circle) circles.push({ ...circle, fill: String(ctx.fillStyle) });
        };
        ctx.fillText = (text: string, x = 0, y = 0) => {
            texts.push(text);
            textPositions.push({ text, x, y, fill: String(ctx.fillStyle) });
        };
        ctx.measureText = (text: string) => ({ width: text.length * 6 });
        return { ctx: base.ctx, texts: () => texts, textPositions: () => textPositions, circles: () => circles, fills: () => fills, segments: () => segments, coloredSegments: () => coloredSegments };
    }

    it('paints stop and target badges even when unselected', () => {
        const { ctx, texts, circles } = positionRecordingCtx();

        new DrawingPainter().paintAll(ctx, [position()], fakeProjector(), theme);

        expect(texts()).toEqual(['−', '+']);
        expect(circles()).toEqual([
            { x: 20, y: 60, fill: '#ff0000' },
            { x: 20, y: 30, fill: '#00ff00' },
        ]);
    });

    it('keeps both badges and the generic entry handle when selected', () => {
        const { ctx, texts, circles } = positionRecordingCtx();

        new DrawingPainter().paintAll(ctx, [position()], fakeProjector(), theme, { selected: new Set(['position']) });

        expect(texts()).toContain('−');
        expect(texts()).toContain('+');
        expect(circles().some(({ x, y }) => x === 10 && y === 50)).toBe(true);
        expect(circles().some(({ x, y, fill }) => x === 20 && y === 60 && fill === '#ff0000')).toBe(true);
        expect(circles().some(({ x, y, fill }) => x === 20 && y === 30 && fill === '#00ff00')).toBe(true);
    });

    it('ticket plan paints the split Buy pill and units tag with grey idle TP/SL tags', () => {
        const d = position();
        d.dragHandlesOnly = true;
        d.priceLinePrice = 55;
        d.plannedQuantity = 2;
        const { ctx, texts, fills, coloredSegments } = positionRecordingCtx();

        new DrawingPainter().paintAll(ctx, [d], fakeProjector(), theme);

        expect(texts()).toEqual(['Buy', '2.000 | Market']);
        expect(fills()).toHaveLength(0); // unticked TP/SL have no shaded profit/risk zones
        expect(coloredSegments()).toContainEqual(
            { x1: 0, y1: 45, x2: 200, y2: 45, color: '#2962ff' }, // fixed Market
        );
        expect(coloredSegments().some(({ y1, y2 }) => y1 === 60 && y2 === 60)).toBe(false); // unticked SL has no guide
        expect(coloredSegments().some(({ y1, y2 }) => y1 === 30 && y2 === 30)).toBe(false); // unticked TP has no guide
    });

    it('paints long ticked TP/SL amount tags starting at the Buy pill and ending at the entry tag', () => {
        const d = position();
        d.dragHandlesOnly = true;
        d.priceLinePrice = 55;
        d.plannedQuantity = 2;
        d.ticketPlanStopActive = true;
        d.ticketPlanTargetActive = true;
        const overlay = positionRecordingCtx();
        const painter = new DrawingPainter();
        painter.paintAll(overlay.ctx, [d], fakeProjector(), theme);
        painter.paintAxisTags(overlay.ctx, [d], fakeProjector(), theme, () => '');

        const positions = overlay.textPositions();
        expect(positions.map(({ text }) => text)).toEqual([
            'Buy', '2.000 | Market',
            'TP 70.00', 'Market 55.00', 'SL 40.00',
            '2.000', '|', '−20 USD',
            '2.000', '|', '+40 USD',
        ]);
        // Entry pill/tag and both long tags share the same right edge (plotWidth 200).
        expect(positions[0]!.x).toBeLessThan(positions[1]!.x);
        // Zoomed out, the true prices (TP y30, SL y60) are only 15px from Market (y45), so the
        // tags/rings are pushed apart to a 1px edge gap (centres y26/y64); dotted lines stay true.
        expect(overlay.segments()).toContainEqual({ x1: 0, y1: 30, x2: 200, y2: 30 }); // TP dotted guide at its true price
        expect(overlay.segments()).toContainEqual({ x1: 114, y1: 26, x2: 114, y2: 64 }); // spine joins the pushed-apart TP/entry/SL rings
    });

    it('mirrors Sell levels and uses red Market with orange SL and green TP price-axis tags', () => {
        const d = createDrawing('position', {
            id: 'short-plan',
            paneId: 'price',
            anchors: [{ time: 10, price: 50 }, { time: 20, price: 60 }, { time: 20, price: 30 }],
        })! as PositionTool;
        d.dragHandlesOnly = true;
        d.priceLinePrice = 50;
        d.plannedQuantity = 3;
        d.lossColor = '#f5a623';
        d.profitColor = '#089981';
        const idle = positionRecordingCtx();

        new DrawingPainter().paintAll(idle.ctx, [d], fakeProjector(), theme);

        expect(idle.texts()).toEqual(['Sell', '3.000 | Market']);
        expect(idle.coloredSegments()).toContainEqual(
            { x1: 0, y1: 50, x2: 200, y2: 50, color: BEARISH }, // fixed Sell Market
        );
        expect(idle.coloredSegments().some(({ y1, y2 }) => y1 === 40 && y2 === 40)).toBe(false); // unticked SL has no guide
        expect(idle.coloredSegments().some(({ y1, y2 }) => y1 === 70 && y2 === 70)).toBe(false); // unticked TP has no guide

        d.ticketPlanStopActive = true;
        d.ticketPlanTargetActive = true;
        const tags = positionRecordingCtx();
        new DrawingPainter().paintAxisTags(tags.ctx, [d], fakeProjector(), theme, () => '');
        expect(tags.texts()).toEqual([
            'SL 60.00', 'Market 50.00', 'TP 30.00',
            '3.000', '|', '−30 USD',
            '3.000', '|', '+60 USD',
        ]);
    });

    it('dragging a level activates its long tag and shades only the dragged side', () => {
        const d = position();
        d.dragHandlesOnly = true;
        d.priceLinePrice = 55;
        d.plannedQuantity = 2;
        const idle = positionRecordingCtx();
        new DrawingPainter().paintAll(idle.ctx, [d], fakeProjector(), theme);
        const idleFills = idle.fills();

        d.anchors[1]!.price = 45; // simulate the stop box moving toward the fixed entry
        d.dragHandle(1, { time: 20, price: 45 });
        d.constrainHandleDrag(1);
        const { ctx, texts, fills, coloredSegments } = positionRecordingCtx();

        new DrawingPainter().paintAll(ctx, [d], fakeProjector(), theme, { dragged: 'position' });
        // The spine is painted by paintAll; capture it before the axis-tag pass below.
        // Dragged SL (true y55) is only 10px below Market (y45), so its tag/ring is pushed to
        // a 1px edge gap below the entry row (centre y64); the dotted SL line stays at y55.
        expect(coloredSegments().some(({ x1, y1, x2, y2 }) => x1 === 114 && y1 === 45 && x2 === 114 && y2 === 64)).toBe(true);
        new DrawingPainter().paintAxisTags(ctx, [d], fakeProjector(), theme, () => '');

        expect(fills()).toHaveLength(1); // only the dragged SL zone is shaded
        expect(fills().every(({ alpha }) => alpha > 0 && alpha <= 0.13)).toBe(true);
        expect(idleFills).toHaveLength(0);
        expect(fills()[0]!.h).toBe(5); // entry 50 (y50) to dragged stop 45 (y55)
        expect(texts()).toEqual(['Buy', '2.000 | Market', 'Market 55.00', 'SL 45.00', '2.000', '|', '−10 USD', 'TP']);
        expect(coloredSegments()).toContainEqual({ x1: 0, y1: 55, x2: 200, y2: 55, color: '#ff0000' });
        expect(coloredSegments()).toContainEqual({ x1: 0, y1: 45, x2: 200, y2: 45, color: '#2962ff' });

        const released = positionRecordingCtx();
        new DrawingPainter().paintAll(released.ctx, [d], fakeProjector(), theme);
        new DrawingPainter().paintAxisTags(released.ctx, [d], fakeProjector(), theme, () => '');
        expect(released.fills()).toHaveLength(1); // the dragged level stays long/active after release
        expect(released.texts()).toEqual(['Buy', '2.000 | Market', 'Market 55.00', 'SL 45.00', '2.000', '|', '−10 USD', 'TP']);
    });
});

describe('sliceKeyFor — which interleave layer a drawing paints on', () => {
    // Boundaries: an indicator at -2, the candles at 0, a raised indicator at 5.
    const bounds = [-2, 0, 5];

    it('a drawing over every boundary stays on the top canvas', () => {
        expect(sliceKeyFor(6, bounds)).toBeNull();
        expect(sliceKeyFor(9, [])).toBeNull();
    });

    it('slots a drawing under the first series at-or-above its z', () => {
        expect(sliceKeyFor(1, bounds)).toBe(5); // between the candles and the raised indicator
        expect(sliceKeyFor(-1, bounds)).toBe(0); // under the candles, over the back indicator
        expect(sliceKeyFor(-9, bounds)).toBe(-2); // under everything
    });

    it('a tie paints under the series carrying that z', () => {
        expect(sliceKeyFor(0, bounds)).toBe(0);
        expect(sliceKeyFor(5, bounds)).toBe(5);
    });
});

describe('DrawingPainter.paintAll muted label', () => {
    /** A ctx that records the strings passed to `fillText`. */
    function textCountingCtx() {
        const base = recordingCtx();
        const texts: string[] = [];
        (base.ctx as unknown as Record<string, unknown>).fillText = (s: string) => { texts.push(s); };
        return { ctx: base.ctx, texts: () => texts };
    }

    const label = (id: string) => createDrawing('text', { id, paneId: 'price', anchors: [{ time: 10, price: 50 }], text: { value: 'Buy zone', size: 'normal', hAlign: 'left', vAlign: 'top' } })!;

    it('paints a text label normally', () => {
        const { ctx, texts } = textCountingCtx();
        new DrawingPainter().paintAll(ctx, [label('a')], fakeProjector(), theme);
        expect(texts()).toEqual(['Buy zone']);
    });

    it('leaves the muted label to its inline editor (and only that one)', () => {
        const { ctx, texts } = textCountingCtx();
        new DrawingPainter().paintAll(ctx, [label('a'), label('b')], fakeProjector(), theme, { mutedLabel: 'a' });
        expect(texts()).toEqual(['Buy zone']); // 'b' still painted, 'a' muted
    });

    it('hides the muted label\u2019s drag handle too (typing, not dragging)', () => {
        const { ctx, arcs } = recordingCtx();
        new DrawingPainter().paintAll(ctx, [label('a')], fakeProjector(), theme, { selected: new Set(['a']), mutedLabel: 'a' });
        expect(arcs()).toBe(0);
    });
});

describe('DrawingPainter.paintAll text label frame', () => {
    /** A ctx that records the stroke color of every `stroke()` (the frame is the only stroke here). */
    function strokeRecordingCtx() {
        const base = recordingCtx();
        const strokes: string[] = [];
        const ctx = base.ctx as unknown as Record<string, unknown>;
        ctx.strokeStyle = '';
        ctx.stroke = () => { strokes.push(String(ctx.strokeStyle)); };
        return { ctx: base.ctx, strokes: () => strokes };
    }

    const label = (id: string) => createDrawing('text', { id, paneId: 'price', anchors: [{ time: 10, price: 50 }], text: { value: 'Buy zone', size: 'normal', hAlign: 'left', vAlign: 'top' } })!;
    const frame = (targets: { selected?: ReadonlySet<string>; hovered?: string | null }): string[] => {
        const { ctx, strokes } = strokeRecordingCtx();
        new DrawingPainter().paintAll(ctx, [label('a')], fakeProjector(), theme, targets);
        // Targeting also paints the handle (a hex-colored border); the frame is the themed rgba stroke.
        return strokes().filter((s) => s.startsWith('rgba('));
    };

    it('frames a selected text label, and a hovered one more faintly', () => {
        const selected = frame({ selected: new Set(['a']) });
        const hovered = frame({ hovered: 'a' });
        expect(selected).toHaveLength(1);
        expect(hovered).toHaveLength(1);
        expect(selected[0]).toContain('0.3'); // firm once clicked
        expect(hovered[0]).toContain('0.12'); // a hint under the cursor
    });

    it('leaves an untargeted label unframed', () => {
        expect(frame({})).toEqual([]);
        expect(frame({ selected: new Set(['other']), hovered: 'other' })).toEqual([]);
    });
});

describe('DrawingPainter.paintAll pane separation', () => {
    /** fakeProjector + paneRect: 'price' is a live 100px pane; 'hidden' is zero-height. */
    function paneAwareProjector(): Projector {
        return {
            ...fakeProjector(),
            paneRect: (paneId) => (paneId === 'price' ? { top: 0, height: 100 } : paneId === 'hidden' ? { top: 100, height: 0 } : null),
        };
    }

    /** A ctx that additionally counts `clip()` and `stroke()` calls. */
    function clipCountingCtx() {
        const base = recordingCtx();
        let clips = 0;
        let strokes = 0;
        const ctx = base.ctx as unknown as Record<string, unknown>;
        ctx.clip = () => { clips += 1; };
        ctx.rect = () => {};
        const origStroke = ctx.stroke as () => void;
        ctx.stroke = () => { strokes += 1; origStroke(); };
        return { ctx: base.ctx, arcs: base.arcs, clips: () => clips, strokes: () => strokes };
    }

    it('clips each drawing to its pane rect', () => {
        const drawings = [hline('a', 30), hline('b', 50)];
        const { ctx, clips } = clipCountingCtx();
        new DrawingPainter().paintAll(ctx, drawings, paneAwareProjector(), theme);
        expect(clips()).toBe(2); // one clip per painted drawing
    });

    it('skips drawings on a hidden (zero-height) pane entirely — body and handles', () => {
        const onHidden = createDrawing('hline', { id: 'h', paneId: 'hidden', anchors: [{ time: 10, price: 30 }] })!;
        const { ctx, arcs, strokes } = clipCountingCtx();
        new DrawingPainter().paintAll(ctx, [onHidden], paneAwareProjector(), theme, { selected: new Set(['h']) });
        expect(strokes()).toBe(0); // nothing painted
        expect(arcs()).toBe(0); // no handles either
    });

    it('paints unclipped when the projector exposes no pane geometry (back-compat)', () => {
        const drawings = [hline('a', 30)];
        const { ctx, clips, strokes } = clipCountingCtx();
        new DrawingPainter().paintAll(ctx, drawings, fakeProjector(), theme);
        expect(clips()).toBe(0);
        expect(strokes()).toBeGreaterThan(0);
    });
});

describe('DrawingPainter trendline label follows the line', () => {
    it('rotates the label to the upright segment angle', () => {
        const d = createDrawing('trendline', {
            id: 't',
            paneId: 'price',
            anchors: [
                { time: 0, price: 0 },
                { time: 50, price: 50 },
            ],
            text: { value: 'zone', size: 'normal', hAlign: 'center', vAlign: 'top' },
        })!;
        const { ctx } = recordingCtx();
        const angles: number[] = [];
        (ctx as unknown as Record<string, unknown>).rotate = (a: number) => {
            angles.push(a);
        };
        new DrawingPainter().paintAll(ctx, [d], fakeProjector(), theme);
        expect(angles).toHaveLength(1);
        // projector y = 100 − price: (0,100) → (50,50) is up-right → −π/4
        expect(angles[0]).toBeCloseTo(-Math.PI / 4);
    });

    it("keeps the label readable where a line crosses it with a halo in the chart's background", () => {
        const d = createDrawing('trendline', {
            id: 't',
            paneId: 'price',
            anchors: [
                { time: 0, price: 0 },
                { time: 50, price: 50 },
            ],
            text: { value: 'zone', size: 'normal', hAlign: 'center', vAlign: 'top' },
        })!;
        const { ctx } = recordingCtx();
        const halos: string[] = [];
        (ctx as unknown as Record<string, unknown>).strokeText = function (this: CanvasRenderingContext2D) {
            halos.push(String(this.strokeStyle));
        };
        new DrawingPainter().paintAll(ctx, [d], fakeProjector(), { ...theme, background: '#101010' } as VelaTheme);
        expect(halos).toEqual(['#101010']);
    });

    it('does not rotate a flat text annotation', () => {
        const d = createDrawing('text', {
            id: 'a',
            paneId: 'price',
            anchors: [{ time: 10, price: 50 }],
            text: { value: 'note', size: 'normal', hAlign: 'left', vAlign: 'top' },
        })!;
        const { ctx } = recordingCtx();
        let rotated = 0;
        (ctx as unknown as Record<string, unknown>).rotate = () => {
            rotated += 1;
        };
        new DrawingPainter().paintAll(ctx, [d], fakeProjector(), theme);
        expect(rotated).toBe(0);
    });
});


describe('DrawingPainter ArrowMark label layout', () => {
    function textPositionRecordingCtx() {
        const base = recordingCtx();
        const calls: Array<{
            text: string;
            x: number;
            y: number;
            align: CanvasTextAlign;
        }> = [];
        const ctx = base.ctx as unknown as Record<string, unknown>;

        ctx.fillText = (text: string, x: number, y: number) => {
            calls.push({
                text,
                x,
                y,
                align: ctx.textAlign as CanvasTextAlign,
            });
        };

        return { ctx: base.ctx, calls: () => calls };
    }

    const arrow = (type: 'arrowmarkup' | 'arrowmarkdown', value = '23') =>
        createDrawing(type, {
            id: type,
            paneId: 'price',
            anchors: [{ time: 10, price: 50 }],
            text: { value, size: 'normal', hAlign: 'left', vAlign: 'top' },
        })!;

    it('centers an up-arrow label below the glyph', () => {
        const { ctx, calls } = textPositionRecordingCtx();

        new DrawingPainter().paintAll(ctx, [arrow('arrowmarkup')], fakeProjector(), theme);

        expect(calls()).toEqual([
            { text: '23', x: 10, y: 76, align: 'center' },
        ]);
    });

    it('centers a down-arrow label above the glyph', () => {
        const { ctx, calls } = textPositionRecordingCtx();

        new DrawingPainter().paintAll(ctx, [arrow('arrowmarkdown')], fakeProjector(), theme);

        expect(calls()).toHaveLength(1);

        const label = calls()[0]!;
        expect(label).toMatchObject({
            text: '23',
            x: 10,
            align: 'center',
        });

        expect(label.y).toBeLessThan(24);
    });

    it('keeps multiline down-arrow labels above the glyph', () => {
        const { ctx, calls } = textPositionRecordingCtx();

        new DrawingPainter().paintAll(
            ctx,
            [arrow('arrowmarkdown', 'First line\nSecond line')],
            fakeProjector(),
            theme,
        );

        expect(calls()).toHaveLength(2);
        expect(calls().map(({ text }) => text)).toEqual([
            'First line',
            'Second line',
        ]);

        for (const label of calls()) {
            expect(label.x).toBe(10);
            expect(label.align).toBe('center');
            expect(label.y).toBeLessThan(24);
        }

        expect(calls()[1]!.y).toBeGreaterThan(calls()[0]!.y);
    });
});
