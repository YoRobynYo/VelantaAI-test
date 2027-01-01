import { describe, it, expect } from 'vitest';
import { createDrawing, deserializeDrawing, MeasureBox, PositionTool, formatDuration, type Projector } from '../src/core/drawings';
import { TICKET_PLAN_IDLE_BUTTON_OFFSET, TICKET_PLAN_LEVEL_BUTTON_HEIGHT, TICKET_PLAN_LEVEL_BUTTON_WIDTH, ticketPlanDeoverlappedYs, ticketPlanEntryTagWidth, ticketPlanLevelButtonRect, ticketPlanRowLayout, ticketPlanTagRect, type TicketPlanTagPlacement } from '../src/core/drawings/types/PositionTool';

const HR = 3600000;

/** Linear projector: x = time/hour, y = 100 − price, with a 1-bar-per-hour bar count. */
function fakeProjector(): Projector {
    return {
        xOf: (t) => t / HR,
        yOf: (price, paneId) => (paneId === 'price' ? 100 - price : null),
        pxToPoint: (x, y) => ({ time: x * HR, price: 100 - y }),
        paneIdAtY: () => 'price',
        barsBetween: (t1, t2) => Math.abs(t2 - t1) / HR,
        width: 200,
        height: 100,
    };
}

describe('drawings/measurement range', () => {
    const proj = fakeProjector();

    it('shows both the price and date deltas by default; red when down; box hit-test', () => {
        const d = createDrawing('datepricerange', { paneId: 'price', anchors: [{ time: 0, price: 60 }, { time: 3 * HR, price: 54 }] })! as MeasureBox;
        const lines = d.measureLabel(proj);
        expect(lines[0]).toBe('−6.00 · −10.00%');
        expect(lines[1]).toBe('3 bars · 3h');
        expect(d.isUp()).toBe(false);
        expect(d.priceRange()).toEqual({ min: 54, max: 60 });
        expect(d.hitTest(1.5, 43, proj, 4)).toBe(true); // inside the box (x 0..3, y 40..46)
        expect(d.hitTest(1.5, 80, proj, 4)).toBe(false);
    });

    it('the showPrice / showDate toggles drop either line', () => {
        const d = createDrawing('datepricerange', { paneId: 'price', anchors: [{ time: 0, price: 50 }, { time: 5 * HR, price: 60 }] })! as MeasureBox;
        expect(d.measureLabel(proj)).toEqual(['+10.00 · +20.00%', '5 bars · 5h']); // both on
        d.showDate = false;
        expect(d.measureLabel(proj)).toEqual(['+10.00 · +20.00%']); // price only
        d.showDate = true;
        d.showPrice = false;
        expect(d.measureLabel(proj)).toEqual(['5 bars · 5h']); // date only
        d.showDate = false;
        expect(d.measureLabel(proj)).toEqual([]); // both off
    });

    it('round-trips the toggles + label text styling through serialize', () => {
        const d = createDrawing('datepricerange', { paneId: 'price', anchors: [{ time: 0, price: 1 }, { time: 1, price: 2 }] })! as MeasureBox;
        d.showPrice = false;
        d.applySettings({ 'text.color': '#ff0000', 'text.size': 'large' });
        const a = d.serialize();
        const round = deserializeDrawing(a)!;
        expect(round.serialize()).toEqual(a);
        expect((round as MeasureBox).showPrice).toBe(false);
        expect(round.text?.color).toBe('#ff0000');
        expect(a.type).toBe('datepricerange');
    });
});

describe('drawings/position tools', () => {
    const proj = fakeProjector();

    it('long position: risk:reward + reward/risk %, box hit-test', () => {
        // entry 50, stop 40 (risk 10), target 70 (reward 20) → R:R 2.0
        const d = createDrawing('position', { paneId: 'price', anchors: [{ time: 0, price: 50 }, { time: 5 * HR, price: 40 }, { time: 10 * HR, price: 70 }] })!;
        expect(d.anchorSchema().min).toBe(2); // click entry + click target; onPlaced derives the stop
        expect(d.anchorSchema().max).toBe(2);
        const p = d as PositionTool;
        expect(p.directionLabel()).toBe('LONG'); // target (70) above entry (50)
        expect(p.rr()).toBeCloseTo(2, 6);
        expect(p.rewardPct()).toBeCloseTo(40, 6);
        expect(p.riskPct()).toBeCloseTo(20, 6);
        expect(d.priceRange()).toEqual({ min: 40, max: 70 });
        expect(d.hitTest(5, 45, proj, 4)).toBe(true); // inside the position box
    });

    it('ticket plan keeps Market fixed while two dots on the inset spine move SL and TP independently', () => {
        const d = createDrawing('position', { paneId: 'price', anchors: [{ time: 0, price: 50 }, { time: 5 * HR, price: 40 }, { time: 10 * HR, price: 70 }] })! as PositionTool;
        d.dragHandlesOnly = true;

        // Whole group shifted left: rings right of the tags at one shared x, ~80px from the
        // axis (200px plot: squeezed tag 82..96, ring x 114).
        expect(d.handlePoints(proj)).toEqual([[36, 50], [114, 60], [114, 30]]);
        expect(d.hitHandle(114, 60, proj, 4)).toBe(1);
        expect(d.hitTest(114, 60, proj, 4)).toBe(true); // stop dot adjusts SL
        expect(d.hitHandle(114, 30, proj, 4)).toBe(2);
        expect(d.hitTest(114, 30, proj, 4)).toBe(true); // target dot adjusts TP
        expect(d.hitHandle(50, 50, proj, 4)).toBe(4); // chart Buy pill is a click button, not a drag handle
        expect(d.hitTest(36, 50, proj, 4)).toBe(true); // …so it is clickable (the ring itself still does not drag)
        expect(d.hitTest(160, 45, proj, 4)).toBe(false); // fixed Market line is not a handle
        expect(d.hitHandle(90, 50, proj, 4)).toBe(-1); // inside the squeezed units|Market tag body — display only
        expect(d.hitTest(110, 45, proj, 4)).toBe(false); // plan body is not draggable
    });

    it('uses the Market-height shared TP/SL tag rectangle for painting and dragging', () => {
        const rect = ticketPlanLevelButtonRect(40, 50, 100);
        expect(TICKET_PLAN_LEVEL_BUTTON_WIDTH).toBe(44);
        expect(TICKET_PLAN_LEVEL_BUTTON_HEIGHT).toBe(18); // exactly the Market badge height
        expect(rect).toEqual({ x: 40, top: 41, width: 44, height: 18 });
    });

    it('exposes entry minus, side button, and long-tag minus buttons as chart click parts', () => {
        const d = createDrawing('position', { paneId: 'price', anchors: [{ time: 0, price: 50 }, { time: 5 * HR, price: 40 }, { time: 10 * HR, price: 70 }] })! as PositionTool;
        d.dragHandlesOnly = true;
        d.priceLinePrice = 55; // Market above the SL price so the three minus rows stay distinct
        d.ticketPlanStopActive = true;
        d.ticketPlanTargetActive = true;
        const wide: Projector = { ...proj, width: 1200, height: 400 };
        const layout = ticketPlanRowLayout(wide.width);
        const marketY = 45;

        expect(d.hitHandle(layout.minusX, marketY, wide, 0)).toBe(3);
        expect(d.hitInfo(layout.minusX, marketY, wide, 0)?.part).toBe('ticket-cancel');
        expect(d.hitHandle(layout.buttonX + 26, marketY, wide, 0)).toBe(4);
        expect(d.hitInfo(layout.buttonX + 26, marketY, wide, 0)?.part).toBe('ticket-submit');

        // Active tags use ticketPlanButtonY (idle offset until moved, then true price);
        // every minus circle shares the one entry-row column, and every tag shares both edges.
        const stopRect = ticketPlanTagRect(layout, d.ticketPlanButtonY(1, wide)!, wide.height, true);
        const targetRect = ticketPlanTagRect(layout, d.ticketPlanButtonY(2, wide)!, wide.height, true);
        expect(stopRect.x).toBe(layout.buttonX); // long tags start where the Buy button starts
        expect(targetRect.x).toBe(layout.buttonX);
        expect(stopRect.x + stopRect.width).toBe(layout.tagRight);
        expect(targetRect.x + targetRect.width).toBe(layout.tagRight);
        expect(layout.spineX).toBeGreaterThan(layout.tagRight); // rings clear of the tags
        const stopMinusX = layout.minusX;
        const targetMinusX = layout.minusX;
        const stopCy = stopRect.top + stopRect.height / 2;
        const targetCy = targetRect.top + targetRect.height / 2;
        expect(d.hitHandle(stopMinusX, stopCy, wide, 0)).toBe(5);
        expect(d.hitInfo(stopMinusX, stopCy, wide, 0)?.part).toBe('ticket-stop-remove');
        expect(d.hitHandle(targetMinusX, targetCy, wide, 0)).toBe(6);
        expect(d.hitInfo(targetMinusX, targetCy, wide, 0)?.part).toBe('ticket-target-remove');
        expect(d.onClick('ticket-submit')).toBe(false); // host action via drawing:click, not a drawing edit
        expect(ticketPlanEntryTagWidth(200)).toBe(14); // squeezed hard to keep the 80px axis gap on a narrow plot
        expect(ticketPlanEntryTagWidth(1200)).toBe(150); // full shared width on a normal plot
    });

    it('keeps untouched long-plan buttons a fixed screen distance from Market until that handle is dragged', () => {
        const d = createDrawing('position', { paneId: 'price', anchors: [{ time: 0, price: 50 }, { time: 5 * HR, price: 40 }, { time: 10 * HR, price: 70 }] })! as PositionTool;
        d.dragHandlesOnly = true;
        d.priceLinePrice = 55;
        const zoomed: Projector = { ...proj, height: 400, yOf: (price, paneId) => (paneId === 'price' ? 500 - price * 5 : null) };

        // Idle tags sit exactly 1px from the entry tag: center offset 9 + 1 + 9 = 19.
        expect(TICKET_PLAN_IDLE_BUTTON_OFFSET).toBe(19);
        expect(d.ticketPlanButtonY(1, proj)).toBe(64); // SL 1px below the entry tag (45..63, tag at 64)
        expect(d.ticketPlanButtonY(2, proj)).toBe(26); // TP 1px above the entry tag (tag at 26..44, entry 45..63)
        expect(d.ticketPlanButtonY(1, zoomed)).toBe(244);
        expect(d.ticketPlanButtonY(2, zoomed)).toBe(206);
        // Idle tag hitbox: left-aligned with the entry tag (200px plot: tagX 82, 44 wide).
        expect(d.hitHandle(100, 244, zoomed, 0)).toBe(1); // the idle visual and hitbox share a y

        d.dragHandle(1, { time: 5 * HR, price: 49 });
        d.constrainHandleDrag(1);
        expect(d.ticketPlanButtonY(1, zoomed)).toBe(255); // moved SL follows its actual price
        expect(d.ticketPlanButtonY(2, zoomed)).toBe(206); // untouched TP stays 1px from Market

        const restored = deserializeDrawing(d.serialize()) as PositionTool;
        expect(restored.ticketPlanStopMoved).toBe(true);
        expect(restored.ticketPlanTargetMoved).toBe(false);
        expect(restored.ticketPlanButtonY(1, zoomed)).toBe(255);
        expect(restored.ticketPlanButtonY(2, zoomed)).toBe(206);
    });

    it('places untouched short-plan buttons on opposite sides of Market and moves only the dragged TP', () => {
        const d = createDrawing('position', { paneId: 'price', anchors: [{ time: 0, price: 50 }, { time: 5 * HR, price: 60 }, { time: 10 * HR, price: 30 }] })! as PositionTool;
        d.dragHandlesOnly = true;
        d.priceLinePrice = 55;
        const zoomed: Projector = { ...proj, height: 400, yOf: (price, paneId) => (paneId === 'price' ? 500 - price * 5 : null) };

        expect(d.ticketPlanButtonY(1, zoomed)).toBe(206); // short SL 1px above Market
        expect(d.ticketPlanButtonY(2, zoomed)).toBe(244); // short TP 1px below Market

        d.dragHandle(2, { time: 10 * HR, price: 31 });
        d.constrainHandleDrag(2);
        expect(d.ticketPlanButtonY(1, zoomed)).toBe(206); // untouched SL remains pinned 1px from Market
        expect(d.ticketPlanButtonY(2, zoomed)).toBe(345); // dragged TP follows its actual price
        expect(d.ticketPlanTargetMoved).toBe(true);
    });

    it('short scenario labels SHORT and computes R:R', () => {
        const d = createDrawing('position', { paneId: 'price', anchors: [{ time: 0, price: 50 }, { time: 5 * HR, price: 60 }, { time: 10 * HR, price: 30 }] })!;
        expect((d as PositionTool).directionLabel()).toBe('SHORT');
        expect((d as PositionTool).rr()).toBeCloseTo(2, 6); // |30−50| / |50−60| = 20/10
    });

    it('grey buttons have no price: 1px from the entry tag at any zoom until clicked or dragged', () => {
        const d = createDrawing('position', { paneId: 'price', anchors: [{ time: 0, price: 50 }, { time: 5 * HR, price: 40 }, { time: 10 * HR, price: 70 }] })! as PositionTool;
        d.dragHandlesOnly = true;
        d.priceLinePrice = 55; // Market y45 on the base projector
        const zoomed: Projector = { ...proj, height: 400, yOf: (price, paneId) => (paneId === 'price' ? 500 - price * 5 : null) };

        // Untouched: pixel-anchored to Market, identical 19px centre offset at every zoom.
        expect(d.ticketPlanLevelActive(1)).toBe(false);
        expect(d.ticketPlanLevelActive(2)).toBe(false);
        expect(d.ticketPlanButtonY(2, proj)).toBe(45 - 19);
        expect(d.ticketPlanButtonY(1, proj)).toBe(45 + 19);
        expect(d.ticketPlanButtonY(2, zoomed)).toBe(225 - 19);
        expect(d.ticketPlanButtonY(1, zoomed)).toBe(225 + 19);

        // Clicked (ticked): takes its real price and follows the chart scale from then on.
        d.ticketPlanTargetActive = true;
        expect(d.ticketPlanButtonY(2, proj)).toBe(26); // TP true y30 is <19px from Market, pushed to 1px min
        expect(d.ticketPlanButtonY(2, zoomed)).toBe(150); // at zoom, true price 500 − 70·5 — spreads with zoom
        expect(d.ticketPlanButtonY(1, zoomed)).toBe(244); // SL still grey, still 1px from entry

        // Dragged: also priced, and keeps the 1px minimum when zoomed back out.
        d.dragHandle(1, { time: 5 * HR, price: 49 });
        d.constrainHandleDrag(1);
        expect(d.ticketPlanLevelActive(1)).toBe(true);
        expect(d.ticketPlanButtonY(1, proj)).toBe(64); // true y51 pushed to 1px below entry row

        // Minus: both flags clear, level returns to the grey button 1px from the entry tag.
        d.ticketPlanStopActive = false;
        d.ticketPlanStopMoved = false;
        expect(d.ticketPlanLevelActive(1)).toBe(false);
        expect(d.ticketPlanButtonY(1, proj)).toBe(64); // idle offset — coincidentally same centre here
        expect(d.ticketPlanButtonY(1, zoomed)).toBe(244); // pixel-anchored again, not at its dragged price
        d.ticketPlanTargetActive = false;
        d.ticketPlanTargetMoved = false;
        expect(d.ticketPlanButtonY(2, zoomed)).toBe(206);
    });

    it('removing a dragged level via minus (flags cleared) restores the idle 1px position', () => {
        const d = createDrawing('position', { paneId: 'price', anchors: [{ time: 0, price: 50 }, { time: 5 * HR, price: 40 }, { time: 10 * HR, price: 70 }] })! as PositionTool;
        d.dragHandlesOnly = true;
        d.priceLinePrice = 55;
        const zoomed: Projector = { ...proj, height: 400, yOf: (price, paneId) => (paneId === 'price' ? 500 - price * 5 : null) };
        d.dragHandle(2, { time: 10 * HR, price: 58 });
        d.constrainHandleDrag(2);
        expect(d.ticketPlanButtonY(2, zoomed)).toBe(206); // priced true y210, pushed to the 1px minimum (206)
        d.ticketPlanTargetActive = false;
        d.ticketPlanTargetMoved = false;
        expect(d.ticketPlanLevelActive(2)).toBe(false);
        expect(d.ticketPlanButtonY(2, zoomed)).toBe(206); // grey again: 1px above entry tag
    });

    it('zoomed out, active TP/SL tags are pushed to a 1px edge gap from Market (entry stays centred)', () => {
        const d = createDrawing('position', { paneId: 'price', anchors: [{ time: 0, price: 50 }, { time: 5 * HR, price: 40 }, { time: 10 * HR, price: 70 }] })! as PositionTool;
        d.dragHandlesOnly = true;
        d.priceLinePrice = 55; // Market y45; true TP y30 and SL y60 are only 15px away
        d.ticketPlanStopActive = true;
        d.ticketPlanTargetActive = true;
        // Entry half-height 9 (badge/minus), tag half-height 9: centres must be >= 19px out.
        expect(d.ticketPlanButtonY(2, proj)).toBe(26); // TP pushed up: 26+9=35, entry top 36 → 1px gap
        expect(d.ticketPlanButtonY(1, proj)).toBe(64); // SL pushed down: 64-9=55, entry bottom 54 → 1px gap
        expect([...d.ticketPlanTagYs(proj).values()].sort((a, b) => a - b)).toEqual([26, 64]);
    });

    it('levels already further than the minimum gap stay at their true prices', () => {
        const d = createDrawing('position', { paneId: 'price', anchors: [{ time: 0, price: 50 }, { time: 5 * HR, price: 40 }, { time: 10 * HR, price: 70 }] })! as PositionTool;
        d.dragHandlesOnly = true;
        d.priceLinePrice = 55;
        d.ticketPlanStopActive = true;
        d.ticketPlanTargetActive = true;
        const far: Projector = { ...proj, yOf: (price, paneId) => (paneId === 'price' ? 200 - price * 2 : null) };
        // Market y90, TP y60, SL y120 — 30px each side, no pushing needed.
        expect(d.ticketPlanButtonY(2, far)).toBe(60);
        expect(d.ticketPlanButtonY(1, far)).toBe(120);
    });

    it('extra TP levels stack 1px beyond the previous row when zoomed out', () => {
        const d = createDrawing('position', { paneId: 'price', anchors: [{ time: 0, price: 50 }, { time: 5 * HR, price: 40 }, { time: 10 * HR, price: 70 }] })! as PositionTool;
        d.dragHandlesOnly = true;
        d.priceLinePrice = 55; // Market y45
        d.ticketPlanTargetActive = true;
        d.ticketPlanExtraTargets = [
            { moved: true, active: true, invalid: false },
            { moved: true, active: true, invalid: false },
        ];
        d.anchors.push({ time: 15 * HR, price: 58 }, { time: 20 * HR, price: 56 });
        // True Ys: TP 30, TP2 42, TP3 44 — all squeezed. Rows stack outward in distance
        // order from Market (45), each 1px beyond the previous: TP3 (nearest) centre 26,
        // TP2 centre 7, TP centre -12. Edge gaps are exactly 1px throughout.
        expect(d.ticketPlanExtraButtonY(1, proj)).toBe(26);
        expect(d.ticketPlanExtraButtonY(0, proj)).toBe(7);
        expect(d.ticketPlanButtonY(2, proj)).toBe(-12);
        // Pure layout: nearer rows keep their true price, farther rows stack beyond them.
        const placements: TicketPlanTagPlacement[] = [
            { key: 'outer', side: -1, desiredY: 10, halfHeight: 9 },
            { key: 'inner', side: -1, desiredY: 20, halfHeight: 9 },
            { key: 'below', side: 1, desiredY: 60, halfHeight: 9 },
        ];
        const ys = ticketPlanDeoverlappedYs(45, 9, placements);
        expect(ys.get('inner')).toBe(20); // nearest row, already clear of the entry: untouched
        expect(ys.get('outer')).toBe(1); // pushed 1px beyond the inner row (edge 11 → bottom edge 10)
        expect(ys.get('below')).toBe(64); // pushed 1px below the entry row
    });

    it('direction is purely geometric — the same tool reads SHORT when the target is below the entry', () => {
        // target (30) below entry (50) → SHORT (one tool covers both directions, by where the stop/target land)
        const d = createDrawing('position', { paneId: 'price', anchors: [{ time: 0, price: 50 }, { time: 5 * HR, price: 60 }, { time: 10 * HR, price: 30 }] })!;
        expect((d as PositionTool).directionLabel()).toBe('SHORT');
    });

    it('dragging the stop across the entry flips the target to the opposite side (never same direction)', () => {
        // long: entry 50, stop 40 (below), target 70 (above)
        const d = createDrawing('position', { paneId: 'price', anchors: [{ time: 0, price: 50 }, { time: 5 * HR, price: 40 }, { time: 10 * HR, price: 70 }] })! as PositionTool;
        d.anchors[1]!.price = 60; // drag the stop UP, past the entry → would be same side as target
        d.constrainHandleDrag(1);
        expect(d.anchors[2]!.price).toBe(30); // target reflected across entry (50): 2·50 − 70 → below
        expect(d.directionLabel()).toBe('SHORT'); // now a short, sides still opposed
    });

    it('dragging the target across the entry flips the stop to the opposite side', () => {
        const d = createDrawing('position', { paneId: 'price', anchors: [{ time: 0, price: 50 }, { time: 5 * HR, price: 40 }, { time: 10 * HR, price: 70 }] })! as PositionTool;
        d.anchors[2]!.price = 45; // drag the target DOWN, below the entry
        d.constrainHandleDrag(2);
        expect(d.anchors[1]!.price).toBe(60); // stop reflected across entry (50): 2·50 − 40 → above
    });

    it('no flip while the stop and target already straddle the entry', () => {
        const d = createDrawing('position', { paneId: 'price', anchors: [{ time: 0, price: 50 }, { time: 5 * HR, price: 40 }, { time: 10 * HR, price: 70 }] })! as PositionTool;
        d.anchors[1]!.price = 45; // still below the entry
        d.constrainHandleDrag(1);
        expect(d.anchors[2]!.price).toBe(70); // target untouched
    });

    it('account risk % + balance drive the loss amount and position size', () => {
        // entry 50, stop 40 → risk 10; 1% of $10_000 = $100 → size 10
        const d = createDrawing('position', { paneId: 'price', anchors: [{ time: 0, price: 50 }, { time: 5 * HR, price: 40 }, { time: 10 * HR, price: 70 }] })! as PositionTool;
        expect(d.riskPercent).toBe(1);
        expect(d.accountBalance).toBe(10_000);
        expect(d.dollarLoss()).toBe(100);
        expect(d.positionSize()).toBeCloseTo(10, 6);
        d.applySettings({ riskPercent: 2, accountBalance: 5_000 });
        expect(d.dollarLoss()).toBe(100); // 2% of 5000
        expect(d.positionSize()).toBeCloseTo(10, 6);
        // The balance has no currency, so the loss reads as a plain number.
        expect(d.lossSizeLabel()).toMatch(/^Loss 100\b/);
    });

    it('live preview treats the second anchor as the profit target (going higher → long)', () => {
        // only entry + target above — stop is derived opposite; direction reads LONG
        const d = createDrawing('position', { paneId: 'price', anchors: [{ time: 0, price: 50 }, { time: 5 * HR, price: 70 }] })! as PositionTool;
        expect(d.directionLabel()).toBe('LONG');
        expect(d.rr()).toBeCloseTo(2, 6); // reward 20 / derived risk 10
        expect(d.layout(proj)?.ty).toBeLessThan(d.layout(proj)!.ey); // target above entry on screen (y down)
    });

    it('price-level settings paths edit the anchors and keep the stop/target opposed', () => {
        const d = createDrawing('position', { paneId: 'price', anchors: [{ time: 0, price: 50 }, { time: 5 * HR, price: 40 }, { time: 10 * HR, price: 70 }] })! as PositionTool;
        d.applySettings({ entryPrice: 52 });
        expect(d.anchors[0]!.price).toBe(52);
        d.applySettings({ targetPrice: 82 });
        expect(d.anchors[2]!.price).toBe(82);
        expect(d.rr()).toBeCloseTo(30 / 12, 6);
        // typing a stop past the entry flips the target to the other side (same rule as a drag)
        d.applySettings({ stopPrice: 60 });
        expect(d.anchors[1]!.price).toBe(60);
        expect(d.anchors[2]!.price).toBeLessThan(52);
        expect(d.directionLabel()).toBe('SHORT');
    });

    it('label toggles: showPrices appends levels; header/loss/size lines are separate strings', () => {
        const d = createDrawing('position', { paneId: 'price', anchors: [{ time: 0, price: 50 }, { time: 5 * HR, price: 40 }, { time: 10 * HR, price: 70 }] })! as PositionTool;
        expect(d.showText).toBe(true);
        expect(d.showLossSize).toBe(true);
        expect(d.showPrices).toBe(false);
        expect(d.headerLabel()).toBe('LONG  ·  R:R 2.00');
        expect(d.targetLabel()).toBe('Target +40.00%');
        expect(d.stopLabel()).toBe('Stop −20.00%');
        d.applySettings({ showPrices: true });
        expect(d.targetLabel()).toBe('Target +40.00%  @ 70.00');
        expect(d.stopLabel()).toBe('Stop −20.00%  @ 40.00');
        d.applySettings({ showText: false, showLossSize: false });
        expect(d.showText).toBe(false);
        expect(d.showLossSize).toBe(false);
    });

    it('the direction setting mirrors the stop and target across the entry (R:R preserved)', () => {
        // long: entry 50, stop 40 (risk 10), target 70 (reward 20)
        const d = createDrawing('position', { paneId: 'price', anchors: [{ time: 0, price: 50 }, { time: 5 * HR, price: 40 }, { time: 10 * HR, price: 70 }] })! as PositionTool;
        expect(d.direction).toBe('long');
        d.applySettings({ direction: 'short' });
        expect(d.direction).toBe('short');
        expect(d.anchors[1]!.price).toBe(60); // stop mirrored above
        expect(d.anchors[2]!.price).toBe(30); // target mirrored below
        expect(d.rr()).toBeCloseTo(2, 6); // distances preserved
        d.applySettings({ direction: 'short' }); // same value → no-op
        expect(d.anchors[1]!.price).toBe(60);
        d.applySettings({ direction: 'long' });
        expect(d.anchors[1]!.price).toBe(40);
        expect(d.anchors[2]!.price).toBe(70);
    });

    it('typing a position size back-solves the risk % (size × stop distance = balance × risk%)', () => {
        // entry 50, stop 40 → distance 10; balance 10_000
        const d = createDrawing('position', { paneId: 'price', anchors: [{ time: 0, price: 50 }, { time: 5 * HR, price: 40 }, { time: 10 * HR, price: 70 }] })! as PositionTool;
        expect(d.quantity).toBeCloseTo(10, 6); // 1% of 10k = $100 / 10
        d.applySettings({ quantity: 20 });
        expect(d.riskPercent).toBeCloseTo(2, 6); // 20 units × $10 = $200 = 2% of $10k
        expect(d.dollarLoss()).toBeCloseTo(200, 6);
        expect(d.positionSize()).toBeCloseTo(20, 6); // round-trips
        d.applySettings({ quantity: -5 }); // invalid → ignored
        expect(d.riskPercent).toBeCloseTo(2, 6);
    });

    it('stop/target convert between price and points around the entry', () => {
        // entry 50, stop 40, target 70
        const d = createDrawing('position', { paneId: 'price', anchors: [{ time: 0, price: 50 }, { time: 5 * HR, price: 40 }, { time: 10 * HR, price: 70 }] })! as PositionTool;
        expect(d.levelDisplayValue('stop', 'price')).toBe(40);
        expect(d.levelDisplayValue('stop', 'points')).toBe(10);
        expect(d.levelDisplayValue('target', 'points')).toBe(20);
        // typed values resolve back to prices on the level's own side of the entry
        expect(d.levelPriceFromDisplay('stop', 'price', 45)).toBe(45);
        expect(d.levelPriceFromDisplay('stop', 'points', 5)).toBe(45); // stop below → entry − 5
        expect(d.levelPriceFromDisplay('target', 'points', 5)).toBe(55); // target above → entry + 5
    });

    it('per-label toggles default on and round-trip through serialize', () => {
        const d = createDrawing('position', { paneId: 'price', anchors: [{ time: 0, price: 50 }, { time: 5 * HR, price: 40 }, { time: 10 * HR, price: 70 }] })! as PositionTool;
        expect(d.showHeader).toBe(true);
        expect(d.showTargetLabel).toBe(true);
        expect(d.showStopLabel).toBe(true);
        d.applySettings({ showHeader: false, showTargetLabel: false, showStopLabel: false });
        const round = deserializeDrawing(d.serialize())! as PositionTool;
        expect(round.showHeader).toBe(false);
        expect(round.showTargetLabel).toBe(false);
        expect(round.showStopLabel).toBe(false);
    });

    it('round-trips risk settings, display toggles, zone colors + text styling through serialize', () => {
        const d = createDrawing('position', { paneId: 'price', anchors: [{ time: 0, price: 50 }, { time: 5 * HR, price: 40 }, { time: 10 * HR, price: 70 }] })! as PositionTool;
        d.dragHandlesOnly = true;
        d.priceLinePrice = 55;
        d.plannedQuantity = 2;
        expect(d.profitColor).toBe('#0ecb81');
        expect(d.lossColor).toBe('#f6465d');
        d.applySettings({
            riskPercent: 1.5,
            accountBalance: 25_000,
            showText: false,
            showPrices: true,
            showLossSize: false,
            profitColor: '#00ff00',
            lossColor: '#ff0000',
            'text.color': '#ffcc00',
            'text.size': 'large',
        });
        const a = d.serialize();
        const round = deserializeDrawing(a)! as PositionTool;
        expect(round.serialize()).toEqual(a);
        expect(round.riskPercent).toBe(1.5);
        expect(round.accountBalance).toBe(25_000);
        expect(round.showText).toBe(false);
        expect(round.showPrices).toBe(true);
        expect(round.showLossSize).toBe(false);
        expect(round.profitColor).toBe('#00ff00');
        expect(round.lossColor).toBe('#ff0000');
        expect(round.dragHandlesOnly).toBe(true);
        expect(round.priceLinePrice).toBe(55);
        expect(round.plannedQuantity).toBe(2);
        expect(round.text?.color).toBe('#ffcc00');
        expect(round.text?.size).toBe('large');
        expect(a.type).toBe('position');
    });

    it('the settings schema drops bold/italic and exposes the new controls', () => {
        const d = createDrawing('position', { paneId: 'price', anchors: [{ time: 0, price: 50 }, { time: 5 * HR, price: 40 }, { time: 10 * HR, price: 70 }] })! as PositionTool;
        const paths = d.schema().fields.map((f) => f.path);
        expect(paths).not.toContain('text.bold');
        expect(paths).not.toContain('text.italic');
        expect(paths).toEqual(expect.arrayContaining([
            'riskPercent', 'accountBalance', 'quantity', 'direction',
            'entryPrice', 'stopPrice', 'targetPrice',
            'showText', 'showHeader', 'showPrices', 'showLossSize', 'showTargetLabel', 'showStopLabel',
            'profitColor', 'lossColor',
            'text.color', 'text.size',
        ]));
        expect(paths).not.toContain('tickSize');
    });
});

describe('formatDuration', () => {
    it('formats spans compactly', () => {
        expect(formatDuration(2 * 86400000 + 4 * HR)).toBe('2d 4h');
        expect(formatDuration(3 * HR + 15 * 60000)).toBe('3h 15m');
        expect(formatDuration(45 * 60000)).toBe('45m');
    });
});
