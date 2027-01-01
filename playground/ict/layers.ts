import {
    msg,
    registerNativeIndicator,
    registerRendererLayer,
    type InputValue,
    type NativeIndicator,
    type NativeIndicatorContext,
    type NativeIndicatorDescriptor,
    type RendererLayerArgs,
    type RendererLayerInstance,
} from '../../src/plugin';
import { candleGeometry } from '../../src/renderers/native/backend/candle-lod';
import { timeframeMs } from '../../src/widget/timeframe';
import { analyzeIct2, ict2London1330MarkerIndices, ict2LondonOpenSignalIndices, type Ict2Analysis, type Ict2Bar, type Ict2Event, type Ict2LevelSegment } from './ict2-analysis';
import { analyzeIct3, trendlinePrice, type Ict3Analysis, type Ict3Event, type Ict3LineKind, type Ict3Trendline } from './ict3-analysis';
import {
    analyzeStructure,
    analyzeReferenceOrderBlocks,
    DEFAULT_REFERENCE_ORDER_BLOCK_SETTINGS,
    detectCandlePatternAt,
    PATTERN_COLOR,
    PATTERN_LABEL,
    type Candle,
    type ReferenceOrderBlock,
    type StructureAnalysis,
} from './ict4-analysis';
import { findConfirmedSwings, type SwingPoint } from './ict1-analysis';
import { analyzeFairValueGaps, type FairValueGap, type FvgBar } from './ict6-analysis';
import {
    analyzeIct7,
    ICT7_DEFAULT_MAX_SWEEP_AGE_CANDLES,
    evaluateIct7Readiness,
    evaluateIct7TimeframeCheck,
    explainIct7NoRoute,
    explainIct7TimeframeUnavailable,
    findIct7HistoricalSweeps,
    findIct7PendingSweep,
    latestIct7StructureDirection,
    type Ict7Direction,
    type Ict7Route,
    type Ict7SignalStatus,
    type Ict7TimeframeCheck,
    type Ict7TimeframeDirections,
} from './ict7-analysis';
import { analyzeIct8, type Ict8Setup } from './ict8-analysis';
import { setIct7ChecklistState } from './ict7-learn-panel';

export const ICT_LAYER_TYPES = {
    base: 'playground.ict.base',
    ict1: 'playground.ict.1',
    ict2: 'playground.ict.2',
    ict3: 'playground.ict.3',
    ict4: 'playground.ict.4',
    ict5: 'playground.ict.5',
    ict6: 'playground.ict.6',
    ict7: 'playground.ict.7',
    ict8: 'playground.ict.8',
} as const;

export type IctLayerType = typeof ICT_LAYER_TYPES[keyof typeof ICT_LAYER_TYPES];

interface IctCandle {
    time: number;
    open: number;
    high: number;
    low: number;
    close: number;
    volume?: number;
}

interface PatternMark {
    index: number;
    name: string;
    color: string;
}

interface CurrentDayRange {
    high: number;
    low: number;
}

type LayerPayload =
    | { kind: 'base'; lastClosedIndex: number }
    | { kind: 'ict1'; swings: SwingPoint[] }
    | { kind: 'ict2'; analysis: Ict2Analysis; currentDay?: CurrentDayRange; goldSignalIndices: number[]; dailyTimeMarkerIndices: number[] }
    | { kind: 'ict3'; analysis: Ict3Analysis }
    | { kind: 'ict4'; patterns: PatternMark[] }
    | { kind: 'ict5'; blocks: ReferenceOrderBlock[]; structure: StructureAnalysis }
    | { kind: 'ict6'; gaps: FairValueGap[] }
    | {
        kind: 'ict7';
        route: Ict7Route | null;
        lastClosedIndex: number;
        timeframeCheck?: Ict7TimeframeCheck | null;
        timeframeLabel?: string;
        timeframeDirections?: Ict7TimeframeDirections | null;
        timeframeCheckEnabled?: boolean;
        timeframeLoading?: boolean;
        noRouteMessage?: string | null;
        historicalSweeps: ReturnType<typeof findIct7HistoricalSweeps>;
        pendingSweep?: ReturnType<typeof findIct7PendingSweep>;
        status: Ict7SignalStatus;
        rewardRiskRatio: number | null;
    }
    | { kind: 'ict8'; setup: Ict8Setup | null };

const ICT2_ALLOWED_INTERVALS = new Set([5 * 60_000, 15 * 60_000, 30 * 60_000, 60 * 60_000]);
const ICT3_ALLOWED_INTERVALS = new Set([5 * 60_000, 15 * 60_000, 60 * 60_000]);
const ICT7_TIMEFRAME_CHECK_INTERVALS = new Set([5 * 60_000, 15 * 60_000, 30 * 60_000]);
const ICT7_TIMEFRAME_REFRESH_MS = 5 * 60_000;
const ICT5_ORDER_BLOCK_SETTINGS = {
    ...DEFAULT_REFERENCE_ORDER_BLOCK_SETTINGS,
    maxOrderBlocks: 5,
    lookbackDays: 7,
    fillOpacityPercent: 17,
    showInternal: true,
    showSwing: false,
};

function intervalFor(timeframe: string): number {
    return timeframeMs(timeframe);
}

export function isIct7TimeframeCheckSupported(timeframe: string): boolean {
    return ICT7_TIMEFRAME_CHECK_INTERVALS.has(intervalFor(timeframe));
}

function closedBars(ctx: NativeIndicatorContext): IctCandle[] {
    const bars = ctx.bars();
    const interval = intervalFor(ctx.timeframe);
    const last = bars[bars.length - 1];
    if (!last) return [];
    if (!Number.isFinite(interval) || interval <= 0 || Date.now() < last.time + interval) {
        return bars.slice(0, -1).map((bar) => ({ ...bar }));
    }
    return bars.map((bar) => ({ ...bar }));
}

function latestUtcDayRange(bars: readonly Ict2Bar[]): CurrentDayRange | undefined {
    const latest = bars[bars.length - 1];
    if (!latest) return undefined;
    const day = new Date(latest.time);
    const start = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate());
    let high = Number.NEGATIVE_INFINITY;
    let low = Number.POSITIVE_INFINITY;
    for (const bar of bars) {
        const date = new Date(bar.time);
        if (Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) !== start) continue;
        high = Math.max(high, bar.high);
        low = Math.min(low, bar.low);
    }
    return Number.isFinite(high) && Number.isFinite(low) ? { high, low } : undefined;
}

function calculate(
    type: IctLayerType,
    ctx: NativeIndicatorContext,
    inputs: Record<string, InputValue> = {},
    ict7TimeframeDirections?: Ict7TimeframeDirections | null,
    ict7TimeframeLoading = false,
): LayerPayload {
    const bars = closedBars(ctx);
    switch (type) {
        case ICT_LAYER_TYPES.base:
            return { kind: 'base', lastClosedIndex: bars.length - 1 };
        case ICT_LAYER_TYPES.ict1:
            return { kind: 'ict1', swings: findConfirmedSwings(bars) };
        case ICT_LAYER_TYPES.ict2: {
            const interval = intervalFor(ctx.timeframe);
            if (!ICT2_ALLOWED_INTERVALS.has(interval)) {
                return { kind: 'ict2', analysis: { levels: [], events: [] }, goldSignalIndices: [], dailyTimeMarkerIndices: [] };
            }
            const analysis = analyzeIct2(bars as Ict2Bar[], { barIntervalMs: interval });
            return {
                kind: 'ict2',
                analysis,
                currentDay: latestUtcDayRange(bars),
                goldSignalIndices: ict2LondonOpenSignalIndices(bars as Ict2Bar[], analysis, interval),
                dailyTimeMarkerIndices: ict2London1330MarkerIndices(ctx.bars() as Ict2Bar[], interval),
            };
        }
        case ICT_LAYER_TYPES.ict3: {
            const interval = intervalFor(ctx.timeframe);
            if (!ICT3_ALLOWED_INTERVALS.has(interval)) return { kind: 'ict3', analysis: { swings: [], events: [], structures: [] } };
            return { kind: 'ict3', analysis: analyzeIct3(bars) };
        }
        case ICT_LAYER_TYPES.ict4: {
            const candles = bars as Candle[];
            const patterns: PatternMark[] = [];
            for (let index = 0; index < candles.length; index += 1) {
                const pattern = detectCandlePatternAt(candles, index).pattern;
                const name = PATTERN_LABEL[pattern];
                const color = PATTERN_COLOR[pattern];
                if (name && color) patterns.push({ index, name, color });
            }
            return { kind: 'ict4', patterns };
        }
        case ICT_LAYER_TYPES.ict5: {
            const candles = bars as Candle[];
            return {
                kind: 'ict5',
                blocks: analyzeReferenceOrderBlocks(candles, ICT5_ORDER_BLOCK_SETTINGS)
                    .slice(-ICT5_ORDER_BLOCK_SETTINGS.maxOrderBlocks),
                structure: analyzeStructure(candles),
            };
        }
        case ICT_LAYER_TYPES.ict6:
            return { kind: 'ict6', gaps: analyzeFairValueGaps(bars as FvgBar[], 60) };
        case ICT_LAYER_TYPES.ict7: {
            const maxSweepAgeCandles = typeof inputs.maxSweepAgeCandles === 'number'
                ? inputs.maxSweepAgeCandles
                : ICT7_DEFAULT_MAX_SWEEP_AGE_CANDLES;
            const timeframeCheckEnabled = inputs.timeframeCheck !== false;
            const interval = intervalFor(ctx.timeframe);
            const timeframeEligible = isIct7TimeframeCheckSupported(ctx.timeframe);
            const showTimeframeCheck = timeframeCheckEnabled && timeframeEligible;
            const timeframeLabel = interval === 5 * 60_000 ? '5m' : interval === 15 * 60_000 ? '15m' : interval === 30 * 60_000 ? '30m' : ctx.timeframe;
            const route = analyzeIct7(bars, { maxSweepAgeCandles });
            const directions = ict7TimeframeDirections ?? { fourHour: null, oneHour: null, daily: null };
            const pendingSweep = route ? null : findIct7PendingSweep(bars, { maxSweepAgeCandles });
            const noRouteMessage = route ? null : explainIct7NoRoute(bars, { maxSweepAgeCandles });
            const check = showTimeframeCheck && route
                ? evaluateIct7TimeframeCheck(route.direction, directions)
                : null;
            const readiness = evaluateIct7Readiness({
                route,
                pendingSweep,
                directions,
                referencePrice: bars[bars.length - 1]?.close ?? null,
                cancelled: noRouteMessage === 'Cancelled',
                loading: timeframeEligible && ict7TimeframeLoading,
            });
            const directionDisagrees = readiness.status === 'SIT OUT';
            const timeframeUnavailableMessage = explainIct7TimeframeUnavailable({
                supported: timeframeEligible,
                loading: ict7TimeframeLoading,
                directions,
            });
            const waitingFor = readiness.status === 'CANCELLED' ? 'Cancelled'
                : timeframeUnavailableMessage ?? (directionDisagrees ? 'Awaiting signal: timeframes disagree'
                    : route ? (route.stage === 2 ? 'Return to the shaded FVG'
                        : readiness.status === 'READY' ? 'Ready: step 3 complete · 4h/1h agree · R:R ≥ 2×'
                            : readiness.rewardRiskRatio !== null && readiness.rewardRiskRatio < 2
                                ? `Waiting: reward/risk below 2× (now ${readiness.rewardRiskRatio.toFixed(1)}×)`
                                : readiness.rewardRiskRatio === null ? 'Reward/risk not available at this price' : 'Waiting for timeframe agreement')
                        : noRouteMessage ?? 'No recent sweep');
            setIct7ChecklistState({
                symbol: ctx.symbol, timeframe: ctx.timeframe,
                bars, route, pendingSweep, directions, waitingFor,
                status: readiness.status,
                rewardRiskRatio: readiness.rewardRiskRatio,
                timeframeLoading: timeframeEligible && ict7TimeframeLoading,
                timeframeSupported: timeframeEligible,
            });
            return {
                kind: 'ict7',
                route,
                lastClosedIndex: bars.length - 1,
                historicalSweeps: findIct7HistoricalSweeps(bars),
                pendingSweep,
                status: readiness.status,
                rewardRiskRatio: readiness.rewardRiskRatio,
                timeframeLoading: timeframeEligible && ict7TimeframeLoading,
                timeframeDirections: directions,
                ...(showTimeframeCheck ? {
                    timeframeCheck: check,
                    timeframeLabel,
                    timeframeCheckEnabled: true,
                } : {}),
                ...(!route ? { noRouteMessage } : {}),
            };
        }
        case ICT_LAYER_TYPES.ict8:
            return { kind: 'ict8', setup: analyzeIct8(bars) };
    }
}

function clearAndBegin(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, dpr: number): void {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.direction = 'ltr';
}

function visibleIndices(args: RendererLayerArgs, count: number): { from: number; to: number } {
    const range = args.coords.visibleLogicalRange();
    return {
        from: Math.max(0, Math.floor(range.from)),
        to: Math.min(count - 1, Math.ceil(range.to)),
    };
}

function priceY(args: RendererLayerArgs, price: number): number {
    return args.coords.priceToY(price, args.scale, args.bounds);
}

function xAt(args: RendererLayerArgs, index: number): number {
    return args.coords.logicalToX(index);
}

function clipPlot(ctx: CanvasRenderingContext2D, args: RendererLayerArgs): void {
    ctx.beginPath();
    ctx.rect(0, args.bounds.top, args.coords.width, args.bounds.height);
    ctx.clip();
}

function drawBase(ctx: CanvasRenderingContext2D, args: RendererLayerArgs, payload: Extract<LayerPayload, { kind: 'base' }>): void {
    const { bars } = args;
    if (bars.length === 0) return;
    const { from, to } = visibleIndices(args, bars.length);
    const index = Math.min(to, payload.lastClosedIndex);
    if (index < from || index < 0) return;
    const bar = bars[index];
    if (!bar) return;
    const label = 'ICT BASE';
    const x = xAt(args, index);
    const highY = priceY(args, bar.high);
    const height = 20;
    ctx.save();
    ctx.font = '600 11px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const width = Math.ceil(ctx.measureText(label).width + 14);
    const left = x - width - 8;
    const top = Math.max(args.bounds.top + 2, highY - height - 6);
    ctx.fillStyle = 'rgba(8,18,14,0.94)';
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 1;
    ctx.fillRect(left, top, width, height);
    ctx.strokeRect(left, top, width, height);
    ctx.fillStyle = '#10b981';
    ctx.fillText(label, left + 7, top + height / 2);
    ctx.restore();
}

function drawIct1(ctx: CanvasRenderingContext2D, args: RendererLayerArgs, payload: Extract<LayerPayload, { kind: 'ict1' }>): void {
    const { from, to } = visibleIndices(args, args.bars.length);
    const points = payload.swings.filter((point) => point.index >= from - 1 && point.index <= to + 1);
    if (points.length < 2) return;
    ctx.save();
    clipPlot(ctx, args);
    ctx.beginPath();
    points.forEach((point, index) => {
        const x = xAt(args, point.index);
        const y = priceY(args, point.price);
        if (index === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
    });
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#39ff14';
    ctx.shadowColor = '#39ff14';
    ctx.shadowBlur = 6;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.font = '700 12px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#39ff14';
    ctx.shadowColor = '#39ff14';
    ctx.shadowBlur = 8;
    for (const point of payload.swings) {
        if (point.index < from || point.index > to) continue;
        ctx.fillText(point.label, xAt(args, point.index), priceY(args, point.price) + (point.kind === 'high' ? -15 : 15));
    }
    ctx.restore();
}

const ICT2_LEVEL_COLORS = { PDH: '#42d8f5', PDL: '#b58cff', CDH: '#f5c451', CDL: '#ff9f68' } as const;
const ICT2_EVENT_COLORS = { bullish: '#21c985', bearish: '#ff6b70', failed: '#f6ad45' } as const;

function drawBadge(
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    color: string,
    bounds: { left: number; right: number; top: number; bottom: number },
    height = 17,
    paddingX = 5,
): void {
    const width = ctx.measureText(text).width + paddingX * 2;
    const left = Math.max(bounds.left, Math.min(x, bounds.right - width));
    const top = Math.max(bounds.top, Math.min(y - height / 2, bounds.bottom - height));
    ctx.fillStyle = 'rgba(10,15,25,0.94)';
    ctx.fillRect(left, top, width, height);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.strokeRect(left + 0.5, top + 0.5, width - 1, height - 1);
    ctx.fillStyle = color;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, left + paddingX, top + height / 2);
}

function ict2EventText(event: Ict2Event): string {
    if (event.event === 'level-broken') return `${event.kind} BRK`;
    if (event.event === 'retest') return `${event.kind} RETEST`;
    if (event.event === 'breakout') return event.direction === 'bearish' ? 'SELL' : '';
    return `${event.kind} FAIL`;
}

function eventsForLevel(events: readonly Ict2Event[], level: Ict2LevelSegment): Ict2Event[] {
    const matching = events.filter((event) => event.activeDate === level.activeDate && event.kind === level.kind);
    const failures = matching.filter((event) => event.event === 'failed');
    const lastFailure = failures[failures.length - 1];
    const attempt = lastFailure ? matching.filter((event) => event.barIndex > lastFailure.barIndex) : matching;
    const broken = [...attempt].reverse().find((event) => event.event === 'level-broken');
    const retest = [...attempt].reverse().find((event) => event.event === 'retest');
    const confirmation = retest
        ? [...attempt].reverse().find((event) => event.event === 'breakout' && event.barIndex > retest.barIndex)
        : undefined;
    return [...failures, ...[broken, retest, confirmation].filter((event): event is Ict2Event => event !== undefined)];
}

function drawIct2(ctx: CanvasRenderingContext2D, args: RendererLayerArgs, payload: Extract<LayerPayload, { kind: 'ict2' }>): void {
    const { bars, coords, bounds } = args;
    const { from, to } = visibleIndices(args, bars.length);
    const plotRight = coords.width;
    const plotBounds = { left: 2, right: plotRight - 2, top: bounds.top + 2, bottom: bounds.top + bounds.height - 2 };
    ctx.save();
    clipPlot(ctx, args);
    ctx.font = '11px system-ui, -apple-system, BlinkMacSystemFont, sans-serif';
    if (payload.currentDay) {
        for (const [label, price, color, offset] of [
            ['CDH', payload.currentDay.high, ICT2_LEVEL_COLORS.CDH, -11],
            ['CDL', payload.currentDay.low, ICT2_LEVEL_COLORS.CDL, 11],
        ] as const) {
            const y = priceY(args, price);
            if (y < bounds.top || y > bounds.top + bounds.height) continue;
            ctx.strokeStyle = color;
            ctx.lineWidth = 1;
            ctx.setLineDash([3, 3]);
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(plotRight, y);
            ctx.stroke();
            ctx.setLineDash([]);
            drawBadge(ctx, label, plotRight - 44, y + offset, color, plotBounds);
        }
    }
    const latestDate = payload.analysis.levels[payload.analysis.levels.length - 1]?.activeDate;
    const levels = payload.analysis.levels.filter((level) => level.activeDate === latestDate);
    for (const level of levels) {
        const y = priceY(args, level.price);
        if (y < bounds.top || y > bounds.top + bounds.height) continue;
        const color = ICT2_LEVEL_COLORS[level.kind];
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.25;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(plotRight, y);
        ctx.stroke();
        ctx.setLineDash([]);
        if (level.phase === 'waiting-breakout' || level.phase === 'completed') {
            const retest = [...payload.analysis.events].reverse().find((event) =>
                event.activeDate === level.activeDate && event.kind === level.kind && event.event === 'retest');
            if (retest) {
                ctx.strokeStyle = level.kind === 'PDH' ? ICT2_EVENT_COLORS.bullish : ICT2_EVENT_COLORS.bearish;
                ctx.lineWidth = 4;
                ctx.lineCap = 'round';
                ctx.beginPath();
                ctx.moveTo(Math.max(0, xAt(args, retest.barIndex)), y);
                ctx.lineTo(plotRight, y);
                ctx.stroke();
            }
        }
        drawBadge(ctx, level.kind, 4, y + (level.kind === 'PDH' ? -11 : 11), color, plotBounds);
        for (const event of eventsForLevel(payload.analysis.events, level)) {
            if (event.barIndex < from || event.barIndex > to) continue;
            if (event.event === 'breakout' && event.direction === 'bullish') continue;
            const eventX = xAt(args, event.barIndex);
            const x = eventX + 8;
            const eventColor = event.event === 'failed' ? ICT2_EVENT_COLORS.failed : ICT2_EVENT_COLORS[event.direction];
            const markerPrice = event.event === 'retest' ? level.price : event.markerPrice;
            const markerY = priceY(args, markerPrice);
            if (event.event === 'level-broken') {
                ctx.strokeStyle = eventColor;
                ctx.lineWidth = 1.5;
                ctx.setLineDash([2, 2]);
                ctx.beginPath();
                ctx.moveTo(eventX, y);
                ctx.lineTo(eventX, markerY);
                ctx.stroke();
                ctx.setLineDash([]);
            }
            if (event.event === 'retest') {
                ctx.save();
                ctx.font = '16px system-ui, -apple-system, BlinkMacSystemFont, sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.lineJoin = 'round';
                ctx.lineWidth = 2;
                ctx.strokeStyle = 'rgba(10,15,25,0.98)';
                ctx.strokeText('★', eventX, markerY);
                ctx.fillStyle = '#f2c94c';
                ctx.fillText('★', eventX, markerY);
                ctx.restore();
            } else if (event.event === 'level-broken' || (event.event === 'breakout' && event.direction === 'bearish')) {
                ctx.beginPath();
                ctx.arc(eventX, markerY, 6, 0, Math.PI * 2);
                ctx.fillStyle = 'rgba(10,15,25,0.96)';
                ctx.fill();
                ctx.strokeStyle = eventColor;
                ctx.lineWidth = 2;
                ctx.stroke();
                ctx.beginPath();
                ctx.arc(eventX, markerY, 2, 0, Math.PI * 2);
                ctx.fillStyle = eventColor;
                ctx.fill();
            }
            const yEvent = event.event === 'retest'
                ? y + (event.direction === 'bullish' ? -14 : 14)
                : priceY(args, event.markerPrice) + (event.direction === 'bullish' ? -14 : 14);
            const eventText = ict2EventText(event);
            if (eventText) drawBadge(ctx, eventText, x, yEvent, eventColor, plotBounds);
        }
    }
    for (const index of payload.dailyTimeMarkerIndices) {
        const bar = bars[index];
        if (!bar || index < from || index > to) continue;
        const x = xAt(args, index);
        const starY = Math.max(bounds.top + 8, priceY(args, bar.high) - 12);
        ctx.save();
        ctx.font = '16px system-ui, -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 2;
        ctx.strokeStyle = 'rgba(10,15,25,0.98)';
        ctx.strokeText('★', x, starY);
        ctx.fillStyle = '#f2c94c';
        ctx.fillText('★', x, starY);
        ctx.restore();
    }
    if (args.priceStyle === 'candles') {
        for (const index of payload.goldSignalIndices) {
            const bar = bars[index];
            if (!bar || index < from || index > to) continue;
            const geometry = candleGeometry(xAt(args, index), coords.bodySpacing(), coords.dpr);
            const highY = priceY(args, bar.high);
            const lowY = priceY(args, bar.low);
            const openY = priceY(args, bar.open);
            const closeY = priceY(args, bar.close);
            const top = Math.min(openY, closeY);
            const height = Math.max(1 / coords.dpr, Math.abs(closeY - openY));
            ctx.strokeStyle = '#f2c94c';
            ctx.fillStyle = '#f2c94c';
            ctx.lineWidth = geometry.wickW;
            ctx.beginPath();
            ctx.moveTo(geometry.center, highY);
            ctx.lineTo(geometry.center, lowY);
            ctx.stroke();
            ctx.fillRect(geometry.bodyX, top, geometry.bodyW, height);
        }
    }
    ctx.restore();
}

const ICT3_LINE_COLORS: Record<Ict3LineKind, string> = { support: '#32d583', resistance: '#ff7b8b' };
const ICT3_EVENT_COLORS = { break: '#f5c451', retest: '#61a8ff', 'structure-valid': '#32d583', exit: '#ff6b70' } as const;

function drawIct3Trendline(ctx: CanvasRenderingContext2D, args: RendererLayerArgs, line: Ict3Trendline, from: number, to: number): void {
    const start = Math.max(from, line.startIndex);
    const end = Math.min(to, line.endIndex);
    if (end < start) return;
    const x1 = xAt(args, start);
    const x2 = xAt(args, end);
    const y1 = priceY(args, trendlinePrice(line, start));
    const y2 = priceY(args, trendlinePrice(line, end));
    if (![x1, x2, y1, y2].every(Number.isFinite)) return;
    const color = ICT3_LINE_COLORS[line.kind];
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.setLineDash(line.kind === 'support' ? [7, 4] : [3, 4]);
    ctx.beginPath();
    ctx.moveTo(Math.max(0, x1), y1);
    ctx.lineTo(Math.min(args.coords.width, x2), y2);
    ctx.stroke();
    ctx.setLineDash([]);
    const labelIndex = Math.max(start, Math.min(end, line.second.index));
    drawBadge(ctx, line.kind === 'support' ? 'SUPPORT' : 'RESISTANCE', xAt(args, labelIndex) + 6,
        priceY(args, trendlinePrice(line, labelIndex)), color,
        { left: 2, right: args.coords.width - 2, top: args.bounds.top + 2, bottom: args.bounds.top + args.bounds.height - 2 }, 18, 6);
}

function drawIct3(ctx: CanvasRenderingContext2D, args: RendererLayerArgs, payload: Extract<LayerPayload, { kind: 'ict3' }>): void {
    const analysis = payload.analysis;
    const { from, to } = visibleIndices(args, args.bars.length);
    ctx.save();
    clipPlot(ctx, args);
    ctx.font = '600 10px system-ui, -apple-system, BlinkMacSystemFont, sans-serif';
    if (analysis.support) drawIct3Trendline(ctx, args, analysis.support, from, to);
    if (analysis.resistance) drawIct3Trendline(ctx, args, analysis.resistance, from, to);
    const used = new Set<number>();
    for (const line of [analysis.support, analysis.resistance]) {
        if (!line) continue;
        used.add(line.first.index);
        used.add(line.second.index);
        for (const touch of line.touches) used.add(touch);
    }
    ctx.fillStyle = '#f5c451';
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 1;
    for (const swing of analysis.swings) {
        if (!used.has(swing.index) || swing.index < from || swing.index > to) continue;
        const x = xAt(args, swing.index);
        const y = priceY(args, swing.price);
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        ctx.beginPath();
        ctx.arc(x, y, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
    }
    for (const event of analysis.events) {
        if (event.barIndex < from || event.barIndex > to) continue;
        const lineY = priceY(args, event.linePrice);
        const y = event.event === 'retest'
            ? lineY - 16
            : priceY(args, event.markerPrice) + (event.direction === 'bullish' ? -18 : 18);
        const label = event.event === 'structure-valid' ? 'STRUCTURE VALID' : event.event.toUpperCase();
        drawBadge(ctx, label, xAt(args, event.barIndex) + 6, y, ICT3_EVENT_COLORS[event.event],
            { left: 2, right: args.coords.width - 2, top: args.bounds.top + 2, bottom: args.bounds.top + args.bounds.height - 2 }, 18, 6);
    }
    ctx.restore();
}

interface LabelRect { left: number; top: number; width: number; height: number }
const PATTERN_FONT = '600 10px system-ui, -apple-system, "Segoe UI", sans-serif';
const LABEL_CLEARANCE = 4;
const PATTERN_LABEL_GAP = 50;

function overlaps(a: LabelRect, b: LabelRect): boolean {
    return a.left < b.left + b.width + LABEL_CLEARANCE &&
        a.left + a.width + LABEL_CLEARANCE > b.left &&
        a.top < b.top + b.height + LABEL_CLEARANCE &&
        a.top + a.height + LABEL_CLEARANCE > b.top;
}

function drawPatternTag(ctx: CanvasRenderingContext2D, text: string, rect: LabelRect, color: string): void {
    const lines = text.split(' ');
    ctx.fillStyle = 'rgba(11,15,22,0.9)';
    ctx.fillRect(rect.left, rect.top, rect.width, rect.height);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.strokeRect(rect.left, rect.top, rect.width, rect.height);
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    lines.forEach((line, index) => {
        const y = rect.top + rect.height / 2 + (index - (lines.length - 1) / 2) * 11;
        ctx.fillText(line, rect.left + rect.width / 2, y);
    });
}

function drawIct4(ctx: CanvasRenderingContext2D, args: RendererLayerArgs, payload: Extract<LayerPayload, { kind: 'ict4' }>): void {
    const { bars } = args;
    const { from, to } = visibleIndices(args, bars.length);
    if (to < from) return;
    ctx.save();
    const occupied: LabelRect[] = [];
    ctx.font = PATTERN_FONT;
    const marks = payload.patterns.filter((item) => item.index >= from && item.index <= to).slice(-36);
    for (const mark of marks) {
        const candle = bars[mark.index];
        if (!candle) continue;
        const x = xAt(args, mark.index);
        const highY = priceY(args, candle.high);
        const lines = mark.name.split(' ');
        const width = Math.ceil(Math.max(...lines.map((line) => ctx.measureText(line).width)) + 10);
        const height = Math.max(17, lines.length * 11 + 6);
        const xOffsets = [0, -1, 1, -1.7, 1.7];
        let placed: LabelRect | undefined;
        for (let lane = 0; lane < xOffsets.length && !placed; lane += 1) {
            const offset = xOffsets[lane]! * Math.max(12, width * 0.55);
            const left = Math.max(2, Math.min(x + offset - width / 2, args.coords.width - width - 2));
            for (let step = 0; step < 6; step += 1) {
                const top = highY - PATTERN_LABEL_GAP - height - step * (height + LABEL_CLEARANCE);
                if (top < 2) continue;
                const candidate = { left, top, width, height };
                if (!occupied.some((other) => overlaps(candidate, other))) {
                    placed = candidate;
                    break;
                }
            }
        }
        if (!placed) continue;
        occupied.push(placed);
        ctx.strokeStyle = mark.color;
        ctx.globalAlpha = 0.8;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, highY - 2);
        ctx.lineTo(Math.max(placed.left + 3, Math.min(x, placed.left + placed.width - 3)), placed.top + placed.height);
        ctx.stroke();
        ctx.globalAlpha = 1;
        drawPatternTag(ctx, mark.name, placed, mark.color);
    }
    ctx.restore();
}

function drawIct5(ctx: CanvasRenderingContext2D, args: RendererLayerArgs, payload: Extract<LayerPayload, { kind: 'ict5' }>): void {
    const { bars } = args;
    const { from, to } = visibleIndices(args, bars.length);
    if (to < from) return;
    ctx.save();
    clipPlot(ctx, args);

    for (const block of payload.blocks) {
        if (block.sourceIndex > to || block.breakIndex > to) continue;
        const left = xAt(args, Math.max(block.sourceIndex, from));
        const right = args.coords.width - 1;
        if (right <= left) continue;
        const highY = priceY(args, block.high);
        const lowY = priceY(args, block.low);
        const top = Math.min(highY, lowY);
        const height = Math.max(2, Math.abs(lowY - highY));
        const bullish = block.direction === 'bullish';
        const color = bullish ? '#3179f5' : '#f77c80';
        const fill = bullish ? 'rgba(49,121,245,0.20)' : 'rgba(247,124,128,0.20)';
        ctx.fillStyle = fill;
        ctx.fillRect(left, top, right - left, height);
        ctx.strokeStyle = color;
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = 1;
        ctx.strokeRect(left + 0.5, top + 0.5, Math.max(0, right - left - 1), Math.max(0, height - 1));
        ctx.globalAlpha = 1;
        ctx.font = PATTERN_FONT;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = color;
        ctx.fillText(bullish ? 'DEMAND' : 'SUPPLY', Math.max(left + 4, 4), top + 9);
    }

    ctx.font = PATTERN_FONT;
    for (const level of payload.structure.liquidityPoints) {
        if (level.index > to) continue;
        const y = priceY(args, level.price);
        if (y < args.bounds.top || y > args.bounds.top + args.bounds.height) continue;
        const high = level.label.endsWith('High');
        const color = high ? '#F23645' : '#089981';
        ctx.strokeStyle = color;
        ctx.globalAlpha = 0.65;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(Math.max(0, xAt(args, Math.max(level.index, from))), y);
        ctx.lineTo(args.coords.width, y);
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.textAlign = 'right';
        ctx.textBaseline = high ? 'bottom' : 'top';
        ctx.fillStyle = color;
        ctx.fillText(level.label, args.coords.width - 5, y + (high ? -3 : 3));
    }

    for (const level of payload.structure.equalLevels) {
        if (level.toIndex < from || level.fromIndex > to) continue;
        const y = priceY(args, level.price);
        if (y < args.bounds.top || y > args.bounds.top + args.bounds.height) continue;
        const equalHigh = level.label === 'EQH';
        const color = equalHigh ? '#F23645' : '#089981';
        ctx.strokeStyle = color;
        ctx.globalAlpha = 0.8;
        ctx.setLineDash([2, 3]);
        ctx.beginPath();
        ctx.moveTo(Math.max(0, xAt(args, Math.max(level.fromIndex, from))), y);
        ctx.lineTo(Math.min(args.coords.width, xAt(args, Math.min(level.toIndex, to))), y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
        ctx.textAlign = 'center';
        ctx.textBaseline = equalHigh ? 'bottom' : 'top';
        ctx.fillStyle = color;
        ctx.fillText(level.label, xAt(args, Math.min(level.toIndex, to)), y + (equalHigh ? -3 : 3));
    }

    const labelRects: LabelRect[] = [];
    const labelBounds = {
        left: 2,
        right: args.coords.width - 2,
        top: args.bounds.top + 2,
        bottom: args.bounds.top + args.bounds.height - 2,
    };
    for (const event of payload.structure.breaks.filter((item) => item.index >= from && item.index <= to).slice(-18)) {
        const color = event.direction === 'bullish' ? '#089981' : '#F23645';
        const startX = xAt(args, Math.max(event.pivotIndex, from));
        const endX = xAt(args, event.index);
        const y = priceY(args, event.price);
        if (endX <= startX) continue;
        ctx.strokeStyle = color;
        ctx.globalAlpha = event.kind === 'swing' ? 0.9 : 0.72;
        ctx.lineWidth = event.kind === 'swing' ? 1.3 : 1;
        ctx.setLineDash(event.kind === 'internal' ? [4, 3] : []);
        ctx.beginPath();
        ctx.moveTo(startX, y);
        ctx.lineTo(endX, y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
        const labelWidth = Math.ceil(ctx.measureText(event.label).width) + 2;
        const labelHeight = 12;
        const centerX = (startX + endX) / 2;
        let placed: LabelRect | undefined;
        for (let lane = 0; lane < 7 && !placed; lane += 1) {
            for (const candidateTop of [y - 19 - lane * 13, y + 7 + lane * 13]) {
                const top = Math.max(labelBounds.top, Math.min(candidateTop, labelBounds.bottom - labelHeight));
                const left = Math.max(labelBounds.left, Math.min(centerX - labelWidth / 2, labelBounds.right - labelWidth));
                const candidate = { left, top, width: labelWidth, height: labelHeight };
                if (!labelRects.some((existing) => overlaps(candidate, existing))) {
                    placed = candidate;
                    break;
                }
            }
        }
        if (!placed) continue;
        labelRects.push(placed);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        ctx.fillStyle = color;
        ctx.fillText(event.label, placed.left + placed.width / 2, placed.top + 10);
    }
    ctx.restore();
}

function drawIct6(ctx: CanvasRenderingContext2D, args: RendererLayerArgs, payload: Extract<LayerPayload, { kind: 'ict6' }>): void {
    const { bars } = args;
    const { from, to } = visibleIndices(args, bars.length);
    if (to < from) return;
    ctx.save();
    clipPlot(ctx, args);
    for (const gap of payload.gaps) {
        if (gap.confirmedIndex > to) continue;
        const leftIndex = Math.max(from, gap.startIndex);
        const left = xAt(args, leftIndex);
        const retested = gap.retestIndex !== undefined && gap.retestIndex <= to;
        const right = retested
            ? xAt(args, gap.retestIndex!)
            : args.coords.width - 1;
        if (!Number.isFinite(left) || !Number.isFinite(right) || right <= left) continue;

        const highY = priceY(args, gap.high);
        const lowY = priceY(args, gap.low);
        if (!Number.isFinite(highY) || !Number.isFinite(lowY)) continue;
        const top = Math.min(highY, lowY);
        const height = Math.max(1, Math.abs(lowY - highY));
        const bullish = gap.direction === 'bullish';
        const color = bullish ? '#30c88b' : '#f36f78';
        ctx.fillStyle = bullish ? 'rgba(48,200,139,0.16)' : 'rgba(243,111,120,0.16)';
        ctx.strokeStyle = color;
        ctx.globalAlpha = retested ? 0.48 : 0.9;
        ctx.lineWidth = 1;
        ctx.fillRect(left, top, right - left, height);
        ctx.strokeRect(left + 0.5, top + 0.5, Math.max(0, right - left - 1), Math.max(0, height - 1));
        ctx.globalAlpha = 1;
    }

    const retestedGaps = payload.gaps
        .filter((gap) => gap.retestIndex !== undefined && gap.retestIndex >= from && gap.retestIndex <= to
            && (gap.completedIndex === undefined || gap.completedIndex > to))
        .slice(-12);
    for (const gap of retestedGaps) {
        const index = gap.retestIndex!;
        const x = xAt(args, index);
        const y = priceY(args, gap.direction === 'bullish' ? gap.high : gap.low);
        ctx.save();
        ctx.font = '16px system-ui, -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 2;
        ctx.strokeStyle = 'rgba(10,15,25,0.98)';
        ctx.strokeText('★', x, y);
        ctx.fillStyle = '#f2c94c';
        ctx.fillText('★', x, y);
        ctx.restore();
    }

    const reactedGaps = payload.gaps
        .filter((gap) => gap.reactionIndex !== undefined && gap.reactionIndex >= from && gap.reactionIndex <= to
            && (gap.completedIndex === undefined || gap.completedIndex > to))
        .slice(-12);
    for (const gap of reactedGaps) {
        const index = gap.reactionIndex!;
        const bar = bars[index];
        if (!bar) continue;
        const bullish = gap.direction === 'bullish';
        const color = bullish ? '#30c88b' : '#f36f78';
        const x = xAt(args, index);
        const y = priceY(args, bullish ? bar.high : bar.low) + (bullish ? -14 : 14);
        ctx.save();
        ctx.font = '16px system-ui, -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 2;
        ctx.strokeStyle = 'rgba(10,15,25,0.98)';
        ctx.strokeText('★', x, y);
        ctx.fillStyle = color;
        ctx.fillText('★', x, y);
        ctx.restore();
    }
    ctx.restore();
}

function drawIct7Status(ctx: CanvasRenderingContext2D, args: RendererLayerArgs, payload: Extract<LayerPayload, { kind: 'ict7' }>): void {
    const status = payload.timeframeLoading ? 'WAIT' : payload.status;
    const color = status === 'READY' ? '#30c88b'
        : status === 'SIT OUT' || status === 'CANCELLED' ? '#f36f78' : '#f2c94c';
    ctx.save();
    ctx.font = '600 10px system-ui, -apple-system, BlinkMacSystemFont, sans-serif';
    const text = payload.timeframeLoading ? 'WAIT · Loading' : status === 'SIT OUT' ? 'AWAITING SIGNAL' : status;
    const width = ctx.measureText(text).width + 12;
    const x = Math.max(6, args.coords.width - width - 8);
    const y = args.bounds.top + 10;
    ctx.fillStyle = 'rgba(10,15,25,0.82)';
    ctx.fillRect(x, y, width, 18);
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + width / 2, y + 9);
    ctx.restore();
}

function drawIct7SetupLabel(ctx: CanvasRenderingContext2D, args: RendererLayerArgs, direction: Ict7Direction): void {
    const bullish = direction === 'bullish';
    const color = bullish ? '#30c88b' : '#f36f78';
    ctx.save();
    ctx.font = '700 15px system-ui, -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const x = 17;
    const y = args.bounds.top + 16;
    ctx.fillText(bullish ? '▲' : '▼', x, y);
    ctx.restore();
}

interface Ict7LabelLayout {
    reserveRect(rect: LabelRect): void;
    canPlace(rect: LabelRect): boolean;
    place(text: string, anchorX: number, anchorY: number, color: string): void;
}

function createIct7LabelLayout(ctx: CanvasRenderingContext2D, args: RendererLayerArgs): Ict7LabelLayout {
    const bounds = {
        left: 2,
        right: args.coords.width - 2,
        top: args.bounds.top + 2,
        bottom: args.bounds.top + args.bounds.height - 2,
    };
    const occupied: LabelRect[] = [
        { left: 0, top: args.bounds.top, width: Math.min(210, args.coords.width), height: 64 },
        { left: Math.max(0, args.coords.width - 100), top: args.bounds.top, width: 100, height: 32 },
    ];
    const canPlace = (rect: LabelRect): boolean => rect.left >= bounds.left
        && rect.top >= bounds.top
        && rect.left + rect.width <= bounds.right
        && rect.top + rect.height <= bounds.bottom
        && !occupied.some((other) => overlaps(rect, other));
    return {
        reserveRect(rect) { occupied.push(rect); },
        canPlace,
        place(text, anchorX, anchorY, color) {
            ctx.save();
            ctx.font = '600 10px system-ui, -apple-system, BlinkMacSystemFont, sans-serif';
            const width = Math.ceil(ctx.measureText(text).width) + 10;
            const height = 17;
            let placed: LabelRect | undefined;
            for (let lane = 0; lane < 9 && !placed; lane += 1) {
                const verticalOffsets = lane === 0
                    ? [-height - 4, 4]
                    : [-(height + 4) * (lane + 1), 4 + (height + 4) * lane];
                for (const dx of [8, -width - 8, -width / 2]) {
                    for (const dy of verticalOffsets) {
                        const candidate: LabelRect = {
                            left: Math.max(bounds.left, Math.min(anchorX + dx, bounds.right - width)),
                            top: Math.max(bounds.top, Math.min(anchorY + dy, bounds.bottom - height)),
                            width,
                            height,
                        };
                        if (canPlace(candidate)) {
                            placed = candidate;
                            break;
                        }
                    }
                    if (placed) break;
                }
            }
            if (placed) {
                occupied.push(placed);
                drawBadge(ctx, text, placed.left, placed.top + height / 2, color, bounds, height, 5);
            }
            ctx.restore();
        },
    };
}

function drawIct7StepMarker(
    ctx: CanvasRenderingContext2D,
    layout: Ict7LabelLayout,
    anchorX: number,
    wickY: number,
    side: 'high' | 'low',
    number: string,
    word: string,
    reached: boolean,
    color: string,
): void {
    if (![anchorX, wickY].every(Number.isFinite)) return;
    const radius = 8;
    const outward = side === 'high' ? -1 : 1;
    const xOffsets = [0, 12, -12, 24, -24, 36, -36, 52, -52];
    ctx.save();
    ctx.font = '600 6px system-ui, -apple-system, BlinkMacSystemFont, sans-serif';
    const wordWidth = word ? Math.ceil(ctx.measureText(word).width) + 2 : 0;
    let chosen: { x: number; y: number; marker: LabelRect; word?: LabelRect; line: LabelRect } | null = null;
    for (const distance of [radius + 7, radius + 23, radius + 39, radius + 55]) {
        for (const dx of xOffsets) {
            const x = anchorX + dx;
            const y = wickY + outward * distance;
            const marker = { left: x - radius, top: y - radius, width: radius * 2, height: radius * 2 };
            const wordCenterY = y + outward * (radius + 5);
            const wordRect = word ? { left: x - wordWidth / 2, top: wordCenterY - 4, width: wordWidth, height: 8 } : undefined;
            const lineStartY = y - outward * radius;
            const lineEndY = wickY + outward * 2;
            const line = {
                left: Math.min(x, anchorX) - 0.5,
                top: Math.min(lineStartY, lineEndY) - 0.5,
                width: Math.abs(x - anchorX) + 1,
                height: Math.abs(lineStartY - lineEndY) + 1,
            };
            if (layout.canPlace(marker) && (!wordRect || layout.canPlace(wordRect)) && layout.canPlace(line)) {
                chosen = { x, y, marker, ...(wordRect ? { word: wordRect } : {}), line };
                break;
            }
        }
        if (chosen) break;
    }
    if (!chosen) { ctx.restore(); return; }
    layout.reserveRect(chosen.marker);
    if (chosen.word) layout.reserveRect(chosen.word);
    ctx.strokeStyle = reached ? color : 'rgba(190,198,210,0.38)';
    ctx.globalAlpha = reached ? 0.9 : 0.42;
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(chosen.x, chosen.y - outward * radius);
    ctx.lineTo(anchorX, wickY + outward * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(chosen.x, chosen.y, radius, 0, Math.PI * 2);
    ctx.lineWidth = 1.1;
    ctx.strokeStyle = reached ? color : 'rgba(190,198,210,0.45)';
    if (reached) { ctx.fillStyle = 'rgba(10,15,25,0.92)'; ctx.fill(); }
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.font = '700 7px system-ui, -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = reached ? color : 'rgba(190,198,210,0.55)';
    ctx.fillText(number, chosen.x, chosen.y);
    if (word && chosen.word) {
        ctx.font = '600 6px system-ui, -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.fillStyle = reached ? color : 'rgba(190,198,210,0.48)';
        ctx.fillText(word, chosen.x, chosen.word.top + chosen.word.height / 2);
    }
    ctx.restore();
}

function drawIct7StepGuide(
    ctx: CanvasRenderingContext2D,
    layout: Ict7LabelLayout,
    x: number,
    y: number,
    number: string,
    word: string,
    reached: boolean,
    color: string,
): void {
    if (![x, y].every(Number.isFinite)) return;
    const radius = 8;
    ctx.save();
    ctx.font = '600 6px system-ui, -apple-system, BlinkMacSystemFont, sans-serif';
    const wordWidth = word ? Math.ceil(ctx.measureText(word).width) + 2 : 0;
    let marker: LabelRect | null = null;
    let wordRect: LabelRect | undefined;
    for (const dx of [0, -18, 18, -36, 36]) {
        const candidate = { left: x + dx - radius, top: y - radius, width: radius * 2, height: radius * 2 };
        const label = word ? { left: x + dx - wordWidth / 2, top: y + radius + 2, width: wordWidth, height: 8 } : undefined;
        if (layout.canPlace(candidate) && (!label || layout.canPlace(label))) {
            marker = candidate;
            wordRect = label;
            x += dx;
            break;
        }
    }
    if (!marker) { ctx.restore(); return; }
    layout.reserveRect(marker);
    if (wordRect) layout.reserveRect(wordRect);
    ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.lineWidth = 1;
    ctx.strokeStyle = reached ? color : 'rgba(190,198,210,0.42)';
    if (reached) { ctx.fillStyle = 'rgba(10,15,25,0.82)'; ctx.fill(); }
    ctx.stroke();
    ctx.font = '700 7px system-ui, -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = reached ? color : 'rgba(190,198,210,0.5)';
    ctx.fillText(number, x, y);
    if (word && wordRect) {
        ctx.font = '600 6px system-ui, -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.fillStyle = reached ? color : 'rgba(190,198,210,0.45)';
        ctx.fillText(word, x, wordRect.top + wordRect.height / 2);
    }
    ctx.restore();
}

function drawIct7CandleOutline(ctx: CanvasRenderingContext2D, args: RendererLayerArgs, index: number, color: string, bright = false): void {
    const bar = args.bars[index];
    const x = xAt(args, index);
    if (!bar || !Number.isFinite(x)) return;
    const before = index > 0 ? xAt(args, index - 1) : Number.NaN;
    const after = index + 1 < args.bars.length ? xAt(args, index + 1) : Number.NaN;
    const spacing = Number.isFinite(after) ? Math.abs(after - x)
        : Number.isFinite(before) ? Math.abs(x - before) : 10;
    const width = Math.max(8, Math.min(20, spacing * 0.78));
    const highY = priceY(args, bar.high);
    const lowY = priceY(args, bar.low);
    if (![highY, lowY].every(Number.isFinite)) return;
    const top = Math.min(highY, lowY) - 3;
    const height = Math.max(8, Math.abs(lowY - highY) + 6);
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = bright ? 2.25 : 1.5;
    ctx.shadowColor = color;
    ctx.shadowBlur = bright ? 8 : 2;
    ctx.strokeRect(x - width / 2 + 0.5, top + 0.5, width - 1, height - 1);
    ctx.restore();
}

function drawIct7SweepHighlight(ctx: CanvasRenderingContext2D, args: RendererLayerArgs, index: number, side: 'high' | 'low'): void {
    const bar = args.bars[index];
    const x = xAt(args, index);
    if (!bar || !Number.isFinite(x)) return;
    const before = index > 0 ? xAt(args, index - 1) : Number.NaN;
    const after = index + 1 < args.bars.length ? xAt(args, index + 1) : Number.NaN;
    const spacing = Number.isFinite(after) ? Math.abs(after - x)
        : Number.isFinite(before) ? Math.abs(x - before) : 10;
    const width = Math.max(7, Math.min(18, spacing * 0.72));
    const highY = priceY(args, bar.high);
    const lowY = priceY(args, bar.low);
    if (![highY, lowY].every(Number.isFinite)) return;
    ctx.save();
    const color = side === 'low' ? '#ffe16a' : '#43e5ff';
    ctx.fillStyle = side === 'low' ? 'rgba(255,220,80,0.18)' : 'rgba(67,229,255,0.18)';
    ctx.fillRect(x - width / 2, Math.min(highY, lowY) - 3, width, Math.max(5, Math.abs(lowY - highY) + 6));
    ctx.strokeStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 7;
    ctx.lineWidth = 2;
    ctx.strokeRect(x - width / 2 + 0.5, Math.min(highY, lowY) - 2.5, Math.max(1, width - 1), Math.max(4, Math.abs(lowY - highY) + 5));
    ctx.restore();
}

function drawIct7HistoricalSweeps(ctx: CanvasRenderingContext2D, args: RendererLayerArgs, payload: Extract<LayerPayload, { kind: 'ict7' }>): void {
    const { from, to } = visibleIndices(args, args.bars.length);
    if (to < from) return;
    const firstRecentIndex = Math.max(0, payload.lastClosedIndex - 49);
    const activeSweepIndex = payload.route?.sweepIndex ?? payload.pendingSweep?.sweepIndex;
    ctx.save();
    clipPlot(ctx, args);
    for (const sweep of payload.historicalSweeps) {
        if (sweep.sweepIndex < from || sweep.sweepIndex > to
            || sweep.sweepIndex < firstRecentIndex || sweep.sweepIndex > payload.lastClosedIndex
            || sweep.sweepIndex === activeSweepIndex) continue;
        const candle = args.bars[sweep.sweepIndex];
        if (!candle) continue;
        const x = xAt(args, sweep.sweepIndex);
        if (!Number.isFinite(x)) continue;
        const color = sweep.side === 'low' ? '#ffe16a' : '#43e5ff';
        const dotY = priceY(args, sweep.side === 'low' ? candle.low : candle.high)
            + (sweep.side === 'low' ? 6 : -6);
        if (!Number.isFinite(dotY)) continue;
        ctx.globalAlpha = 0.58;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, dotY, 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
    }
    ctx.restore();
}

function drawIct7HintArrow(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, color: string): void {
    if (![x1, y1, x2, y2].every(Number.isFinite) || Math.hypot(x2 - x1, y2 - y1) < 4) return;
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const head = 6;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.72;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([3, 4]);
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - head * Math.cos(angle - Math.PI / 6), y2 - head * Math.sin(angle - Math.PI / 6));
    ctx.lineTo(x2 - head * Math.cos(angle + Math.PI / 6), y2 - head * Math.sin(angle + Math.PI / 6));
    ctx.closePath(); ctx.fill();
    ctx.restore();
}

function drawIct7(ctx: CanvasRenderingContext2D, args: RendererLayerArgs, payload: Extract<LayerPayload, { kind: 'ict7' }>): void {
    const route = payload.route;
    const { bars } = args;
    drawIct7Status(ctx, args, payload);
    drawIct7HistoricalSweeps(ctx, args, payload);
    const setupDirection = route?.direction ?? payload.pendingSweep?.direction ?? null;
    if (setupDirection) drawIct7SetupLabel(ctx, args, setupDirection);
    if (bars.length === 0) return;
    const visibleLastIndex = bars.length - 1;
    const visibleLastBar = bars[visibleLastIndex];
    if (!visibleLastBar) return;

    if (!route && payload.pendingSweep) {
        const pending = payload.pendingSweep;
        const sweepX = xAt(args, pending.sweepIndex);
        const swingX = xAt(args, pending.swingIndex);
        const turnX = xAt(args, pending.closeLevelIndex);
        const swingY = priceY(args, pending.swingPrice);
        const closeY = priceY(args, pending.closeLevel);
        const endX = args.coords.width - 1;
        if ([sweepX, swingX, turnX, swingY, closeY].every(Number.isFinite)) {
            ctx.save();
            clipPlot(ctx, args);
            const labelLayout = createIct7LabelLayout(ctx, args);
            drawIct7SweepHighlight(ctx, args, pending.sweepIndex, pending.direction === 'bearish' ? 'high' : 'low');
            drawIct7CandleOutline(ctx, args, pending.swingIndex, 'rgba(210,218,230,0.9)');
            drawIct7CandleOutline(ctx, args, pending.closeLevelIndex, '#78aaff');
            drawIct7CandleOutline(ctx, args, pending.sweepIndex, pending.direction === 'bearish' ? '#43e5ff' : '#ffe16a', true);
            // The swept old high/low is shown only from its pivot to the sweep candle.
            ctx.strokeStyle = 'rgba(190,198,210,0.72)';
            ctx.lineWidth = 1;
            ctx.setLineDash([5, 4]);
            ctx.beginPath();
            ctx.moveTo(swingX, swingY);
            ctx.lineTo(sweepX, swingY);
            ctx.stroke();
            ctx.setLineDash([]);
            // Orange stop/cancel level begins at the sweep wick.
            ctx.strokeStyle = '#f2ad4e';
            ctx.setLineDash([6, 4]);
            ctx.beginPath();
            const stopY = priceY(args, pending.sweepPrice);
            ctx.moveTo(sweepX, stopY);
            ctx.lineTo(endX, stopY);
            ctx.stroke();
            ctx.setLineDash([]);
            // Waiting MSS/CHoCH threshold starts at the confirmed swing that
            // supplies its close level, consistently blue.
            ctx.strokeStyle = '#4f8cff';
            ctx.setLineDash([5, 4]);
            ctx.beginPath();
            ctx.moveTo(turnX, closeY);
            ctx.lineTo(endX, closeY);
            ctx.stroke();
            ctx.setLineDash([]);
            const lastX = xAt(args, visibleLastIndex);
            const lastY = priceY(args, visibleLastBar.close);
            drawIct7HintArrow(
                ctx,
                lastX,
                lastY,
                Math.min(endX - 10, lastX + 42),
                closeY + (pending.direction === 'bearish' ? 12 : -12),
                'rgba(120,170,255,0.55)',
            );
            const turnMarkerX = endX - 62;
            const returnMarkerX = endX - 26;
            const returnMarkerY = closeY + 38;
            labelLayout.place(pending.direction === 'bearish' ? 'OLD HIGH' : 'OLD LOW', swingX, swingY, 'rgba(210,218,230,0.95)');
            labelLayout.place('LIQUIDITY CANDLE (sweep)', sweepX, priceY(args, pending.sweepPrice), '#ffe16a');
            labelLayout.place('STOP', endX - 5, stopY, '#f2ad4e');
            labelLayout.place('TURN LEVEL', endX - 5, closeY, '#78aaff');
            drawIct7StepMarker(
                ctx, labelLayout, sweepX, stopY,
                pending.direction === 'bearish' ? 'high' : 'low',
                '1', 'SWEEP', true, '#f2c94c',
            );
            drawIct7StepGuide(ctx, labelLayout, turnMarkerX, closeY, '2', '', false, '#4f8cff');
            drawIct7StepGuide(ctx, labelLayout, returnMarkerX, returnMarkerY, '3', 'RETURN', false, '#30c88b');
            ctx.restore();
        }
    }

    if (!route) return;
    const bullish = route.direction === 'bullish';
    const timeframeCheck = payload.timeframeCheck;
    const filteredOut = timeframeCheck !== undefined
        && timeframeCheck !== null
        && timeframeCheck.agreement !== 'agree';
    const color = filteredOut ? '#9298a3' : bullish ? '#30c88b' : '#f36f78';
    const lastIndex = visibleLastIndex;
    const lastX = xAt(args, lastIndex);
    const endX = args.coords.width - 1;
    const targetY = priceY(args, route.targetPrice);
    const invalidationY = priceY(args, route.invalidationPrice);
    const lastClose = bars[lastIndex]?.close;
    const lastY = lastClose !== undefined && Number.isFinite(lastClose) ? priceY(args, lastClose) : Number.NaN;
    if (![lastX, targetY, invalidationY, lastY].every(Number.isFinite)) return;

    ctx.save();
    clipPlot(ctx, args);
    const labelLayout = createIct7LabelLayout(ctx, args);

    drawIct7SweepHighlight(ctx, args, route.sweepIndex, route.sweepSide);
    if (payload.status === 'READY') {
        const futureWidth = Math.max(0, endX - lastX);
        ctx.fillStyle = 'rgba(243,111,120,0.16)';
        ctx.fillRect(lastX, Math.min(lastY, invalidationY), futureWidth, Math.abs(lastY - invalidationY));
        ctx.fillStyle = 'rgba(48,200,139,0.16)';
        ctx.fillRect(lastX, Math.min(lastY, targetY), futureWidth, Math.abs(lastY - targetY));
    }
    if (route.stage === 2 && route.fvg) {
        const fvgMid = (route.fvg.high + route.fvg.low) / 2;
        drawIct7HintArrow(ctx, lastX, lastY, Math.min(endX - 10, lastX + 42), priceY(args, fvgMid), 'rgba(167,134,216,0.58)');
    } else if (route.stage === 3) {
        drawIct7HintArrow(ctx, lastX, lastY, Math.min(endX - 10, lastX + 42), targetY, 'rgba(120,170,255,0.48)');
    }

    const sweepX = xAt(args, route.sweepIndex);
    const chochX = xAt(args, route.chochIndex);

    // Dashed reference from the old confirmed swing to the sweep candle.
    const swingX = xAt(args, route.swingIndex);
    const swingY = priceY(args, route.swingPrice);
    if ([swingX, sweepX, swingY].every(Number.isFinite)) {
        ctx.strokeStyle = 'rgba(190,198,210,0.72)';
        ctx.lineWidth = 1;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(swingX, swingY);
        ctx.lineTo(sweepX, swingY);
        ctx.stroke();
        ctx.setLineDash([]);
    }

    // Blue MSS/CHoCH line extends right from the candle that broke structure.
    ctx.strokeStyle = '#4f8cff';
    ctx.lineWidth = 1.25;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(chochX, priceY(args, route.chochPrice));
    ctx.lineTo(endX, priceY(args, route.chochPrice));
    ctx.stroke();
    ctx.setLineDash([]);

    // Shade the FVG from the candle that formed it through the waiting area.
    let fvgTwoToOnePrice: number | null = null;
    if (route.fvg) {
        const fvgHighY = priceY(args, route.fvg.high);
        const fvgLowY = priceY(args, route.fvg.low);
        const fvgStartX = xAt(args, route.fvg.startIndex);
        if ([fvgHighY, fvgLowY, fvgStartX].every(Number.isFinite) && endX > fvgStartX) {
            const top = Math.min(fvgHighY, fvgLowY);
            const height = Math.max(1, Math.abs(fvgLowY - fvgHighY));
            ctx.save();
            ctx.fillStyle = route.stage === 2 ? 'rgba(146,103,196,0.32)' : 'rgba(146,103,196,0.12)';
            ctx.fillRect(fvgStartX, top, endX - fvgStartX, height);
            ctx.strokeStyle = '#a786d8';
            ctx.globalAlpha = 0.95;
            ctx.lineWidth = 1.25;
            ctx.beginPath();
            ctx.moveTo(fvgStartX, top + 0.5); ctx.lineTo(endX, top + 0.5);
            ctx.moveTo(fvgStartX, top + height - 0.5); ctx.lineTo(endX, top + height - 0.5);
            ctx.stroke();
            const fvgMidY = priceY(args, (route.fvg.high + route.fvg.low) / 2);
            ctx.globalAlpha = 0.82;
            ctx.strokeStyle = '#dfcff5';
            ctx.lineWidth = 1;
            ctx.setLineDash([3, 4]);
            ctx.beginPath(); ctx.moveTo(fvgStartX, fvgMidY); ctx.lineTo(endX, fvgMidY); ctx.stroke();
            const bracketOrderIsValid = bullish
                ? route.invalidationPrice < route.targetPrice
                : route.invalidationPrice > route.targetPrice;
            const twoToOneEntry = (route.targetPrice + 2 * route.invalidationPrice) / 3;
            const gapLow = Math.min(route.fvg.low, route.fvg.high);
            const gapHigh = Math.max(route.fvg.low, route.fvg.high);
            if (bracketOrderIsValid && Number.isFinite(twoToOneEntry) && twoToOneEntry >= gapLow && twoToOneEntry <= gapHigh) {
                fvgTwoToOnePrice = twoToOneEntry;
                ctx.globalAlpha = 0.96;
                ctx.strokeStyle = '#f2c94c';
                ctx.lineWidth = 1.2;
                ctx.setLineDash([5, 3]);
                const twoToOneY = priceY(args, twoToOneEntry);
                ctx.beginPath(); ctx.moveTo(fvgStartX, twoToOneY); ctx.lineTo(endX, twoToOneY); ctx.stroke();
            }
            ctx.restore();
        }
    }

    // Flat, dashed STOP and TARGET levels. STOP begins at the sweep; TARGET
    // starts at the latest candle. These remain at their analyzed prices.
    ctx.save();
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = '#f2ad4e';
    ctx.beginPath(); ctx.moveTo(sweepX, invalidationY); ctx.lineTo(endX, invalidationY); ctx.stroke();
    ctx.strokeStyle = '#43c7a0';
    ctx.beginPath(); ctx.moveTo(lastX, targetY); ctx.lineTo(endX, targetY); ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // Outline the source candles after fills are drawn so the outlines remain
    // visible, including all three candles that form the FVG.
    drawIct7CandleOutline(ctx, args, route.swingIndex, 'rgba(210,218,230,0.95)');
    drawIct7CandleOutline(ctx, args, route.chochIndex, '#78aaff');
    drawIct7CandleOutline(ctx, args, route.sweepIndex, route.sweepSide === 'low' ? '#ffe16a' : '#43e5ff', true);
    if (route.fvg) {
        for (const index of [route.fvg.startIndex, route.fvg.startIndex + 1, route.fvg.confirmedIndex]) {
            drawIct7CandleOutline(ctx, args, index, '#c6a6f2');
        }
    }

    labelLayout.place(route.sweepSide === 'high' ? 'OLD HIGH' : 'OLD LOW', swingX, swingY, 'rgba(210,218,230,0.95)');
    labelLayout.place('LIQUIDITY CANDLE (sweep)', sweepX, priceY(args, route.sweepWickPrice), '#ffe16a');
    labelLayout.place('TURN LEVEL', endX - 5, priceY(args, route.chochPrice), '#78aaff');
    labelLayout.place('TARGET', endX - 5, targetY, '#43c7a0');
    labelLayout.place('STOP / cancel', endX - 5, invalidationY, '#f2ad4e');
    if (route.fvg) {
        const fvgTop = Math.min(priceY(args, route.fvg.high), priceY(args, route.fvg.low));
        const fvgStartX = xAt(args, route.fvg.startIndex);
        if (Number.isFinite(fvgTop) && Number.isFinite(fvgStartX)) {
            labelLayout.place(route.stage === 2 ? 'FVG - waiting here' : 'FVG', fvgStartX + 4, fvgTop, '#c6a6f2');
        }
    }
    if (fvgTwoToOnePrice !== null) {
        labelLayout.place('2:1 from here', endX - 5, priceY(args, fvgTwoToOnePrice), '#f2c94c');
    }
    if (route.fvg && route.fvgReturnIndex !== undefined) {
        const dipBar = bars[route.fvgReturnIndex];
        const dipX = xAt(args, route.fvgReturnIndex);
        if (dipBar && Number.isFinite(dipX)) {
            const dipY = priceY(args, (dipBar.high + dipBar.low) / 2);
            const beforeX = route.fvgReturnIndex > 0 ? xAt(args, route.fvgReturnIndex - 1) : Number.NaN;
            const afterX = route.fvgReturnIndex + 1 < bars.length ? xAt(args, route.fvgReturnIndex + 1) : Number.NaN;
            const spacings = [Math.abs(dipX - beforeX), Math.abs(afterX - dipX)].filter((value) => Number.isFinite(value) && value > 0);
            const spacing = spacings.length > 0 ? Math.min(...spacings) : 10;
            const offset = Math.max(1, Math.min(6, spacing * 0.4));
            const arrowX = dipX + offset <= endX - 2 ? dipX + offset : dipX - offset;
            drawIct7HintArrow(
                ctx,
                arrowX,
                dipY + (bullish ? 10 : -10),
                arrowX,
                dipY + (bullish ? -10 : 10),
                bullish ? '#30c88b' : '#f36f78',
            );
            labelLayout.place('DIPPED IN', dipX, dipY, bullish ? '#30c88b' : '#f36f78');
        }
    }

    // Compact markers stay attached to their event candles and sit just beyond
    // the wick. The label layout keeps them clear of chart text and one another.
    drawIct7StepMarker(ctx, labelLayout, sweepX, priceY(args, route.sweepWickPrice), route.sweepSide, '1', 'SWEEP', true, '#f2c94c');
    const chochBar = bars[route.chochIndex];
    const chochSide = bullish ? 'high' : 'low';
    if (chochBar) {
        drawIct7StepMarker(ctx, labelLayout, chochX, priceY(args, chochSide === 'high' ? chochBar.high : chochBar.low), chochSide, '2', '', true, '#4f8cff');
    }
    if (route.fvgReturnIndex !== undefined) {
        const returnBar = bars[route.fvgReturnIndex];
        const returnX = xAt(args, route.fvgReturnIndex);
        const returnSide = bullish ? 'low' : 'high';
        if (returnBar) {
            drawIct7StepMarker(ctx, labelLayout, returnX, priceY(args, returnSide === 'high' ? returnBar.high : returnBar.low), returnSide, '3', 'RETURN', true, '#30c88b');
        }
    } else {
        const fvgMid = route.fvg ? (route.fvg.high + route.fvg.low) / 2 : route.chochPrice;
        drawIct7StepGuide(ctx, labelLayout, endX - 26, priceY(args, fvgMid), '3', 'RETURN', false, '#30c88b');
    }

    // Keep chart wording intentionally short; route details remain in the ICT 7 sidebar.

    ctx.restore();
}

function drawIct8(ctx: CanvasRenderingContext2D, args: RendererLayerArgs, payload: Extract<LayerPayload, { kind: 'ict8' }>): void {
    const setup = payload.setup;
    const { bars } = args;
    if (!setup || bars.length === 0) return;
    const bullish = setup.direction === 'bullish';
    const bearish = !bullish;
    const color = bullish ? '#30c88b' : '#f36f78';
    const endX = args.coords.width - 1;
    const lastIndex = bars.length - 1;
    const lastX = xAt(args, lastIndex);
    const sweepX = xAt(args, setup.sweepIndex);
    const chochX = setup.chochIndex !== undefined ? xAt(args, setup.chochIndex) : undefined;
    if (![lastX, sweepX].every(Number.isFinite)) return;

    ctx.save();
    clipPlot(ctx, args);

    // Numbered step markers so each step can be checked on the chart.
    const stepMarker = (index: number, price: number, text: string, above: boolean) => {
        const x = xAt(args, index);
        const y = priceY(args, price);
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;
        ctx.save();
        ctx.beginPath();
        ctx.arc(x, y + (above ? -12 : 12), 8, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(10,15,25,0.92)';
        ctx.fill();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.font = '11px system-ui, -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = color;
        ctx.fillText(text, x, y + (above ? -12 : 12));
        ctx.restore();
    };
    stepMarker(setup.sweepIndex, setup.sweepWickPrice, '1', setup.sweepSide === 'high');
    if (setup.chochIndex !== undefined && setup.chochPrice !== undefined) {
        stepMarker(setup.chochIndex, setup.chochPrice, '2', bullish);
    }
    if (setup.returnIndex !== undefined && setup.conservativeZone) {
        const mid = (setup.conservativeZone.low + setup.conservativeZone.high) / 2;
        stepMarker(setup.returnIndex, mid, '3', bearish);
    }

    // A smaller break that never reached the lead level: no confirmation.
    if (setup.noConfirmationIndex !== undefined && setup.noConfirmationPrice !== undefined) {
        const x = xAt(args, setup.noConfirmationIndex);
        const y = priceY(args, setup.noConfirmationPrice);
        if (Number.isFinite(x) && Number.isFinite(y)) {
            ctx.save();
            ctx.font = '11px system-ui, -apple-system, BlinkMacSystemFont, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = bearish ? 'top' : 'bottom';
            ctx.lineWidth = 3;
            ctx.lineJoin = 'round';
            ctx.strokeStyle = 'rgba(10,15,25,0.9)';
            const text = 'No confirmation';
            const labelY = y + (bearish ? 14 : -14);
            ctx.strokeText(text, x, labelY);
            ctx.fillStyle = '#f2c94c';
            ctx.fillText(text, x, labelY);
            ctx.restore();
        }
    }

    const shadeZone = (zone: { low: number; high: number }, fromX: number, fill: string, label: string) => {
        const topY = priceY(args, zone.high);
        const bottomY = priceY(args, zone.low);
        if (!Number.isFinite(topY) || !Number.isFinite(bottomY) || endX <= fromX) return;
        const top = Math.min(topY, bottomY);
        const height = Math.max(1, Math.abs(bottomY - topY));
        ctx.save();
        ctx.fillStyle = fill;
        ctx.fillRect(fromX, top, endX - fromX, height);
        ctx.strokeStyle = color;
        ctx.globalAlpha = 0.9;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(fromX, top + 0.5);
        ctx.lineTo(endX, top + 0.5);
        ctx.moveTo(fromX, top + height - 0.5);
        ctx.lineTo(endX, top + height - 0.5);
        ctx.stroke();
        ctx.restore();
        ctx.save();
        ctx.font = '11px system-ui, -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'bottom';
        ctx.lineWidth = 3;
        ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(10,15,25,0.9)';
        ctx.strokeText(label, endX - 6, top - 3);
        ctx.fillStyle = color;
        ctx.fillText(label, endX - 6, top - 3);
        ctx.restore();
    };

    // Higher "risky" zone near the top (near the bottom when bullish).
    shadeZone(setup.riskyZone, sweepX, 'rgba(242,201,76,0.12)', 'Risky zone');
    // Conservative zone price returns to in step 3.
    if (setup.conservativeZone && chochX !== undefined && Number.isFinite(chochX)) {
        shadeZone(
            setup.conservativeZone,
            chochX,
            bullish ? 'rgba(48,200,139,0.16)' : 'rgba(243,111,120,0.16)',
            'Conservative zone',
        );
    }

    const flatLine = (price: number, lineColor: string, label: string, dashed = false) => {
        const y = priceY(args, price);
        if (!Number.isFinite(y)) return;
        ctx.save();
        ctx.strokeStyle = lineColor;
        ctx.lineWidth = 1;
        if (dashed) ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(chochX !== undefined && Number.isFinite(chochX) ? chochX : sweepX, y);
        ctx.lineTo(endX, y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.font = '11px system-ui, -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'bottom';
        ctx.lineWidth = 3;
        ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(10,15,25,0.9)';
        ctx.strokeText(label, endX - 6, y - 3);
        ctx.fillStyle = lineColor;
        ctx.fillText(label, endX - 6, y - 3);
        ctx.restore();
    };

    if (setup.stage === 1) {
        // The level a close must break to confirm the CHoCH.
        flatLine(setup.leadPrice, color, bearish ? `Higher low ${setup.leadPrice}` : `Lower high ${setup.leadPrice}`, true);
    } else {
        if (setup.stopPrice !== undefined) flatLine(setup.stopPrice, '#f2994a', `Stop ${setup.stopPrice}`);
        if (setup.partialPrice !== undefined) flatLine(setup.partialPrice, color, `Partial ${setup.partialPrice}`);
        if (setup.finalTargetPrice !== undefined) flatLine(setup.finalTargetPrice, color, `Final target ${setup.finalTargetPrice}`);
    }

    // One sloped dashed route from the last candle toward the target.
    const routeTarget = setup.finalTargetPrice ?? setup.partialPrice;
    const lastClose = bars[lastIndex]?.close;
    if (routeTarget !== undefined && lastClose !== undefined && Number.isFinite(lastClose)) {
        const lastY = priceY(args, lastClose);
        const targetY = priceY(args, routeTarget);
        if (Number.isFinite(lastY) && Number.isFinite(targetY)) {
            const routeEndX = Math.min(endX, Math.max(lastX + 24, endX - 28));
            ctx.save();
            ctx.strokeStyle = color;
            ctx.lineWidth = 1.5;
            ctx.setLineDash([6, 5]);
            ctx.beginPath();
            ctx.moveTo(lastX, lastY);
            ctx.lineTo(routeEndX, targetY);
            ctx.stroke();
            ctx.setLineDash([]);
            if (routeEndX > lastX + 8) {
                const angle = Math.atan2(targetY - lastY, routeEndX - lastX);
                const wing = 10;
                ctx.fillStyle = color;
                ctx.beginPath();
                ctx.moveTo(routeEndX, targetY);
                ctx.lineTo(routeEndX - wing * Math.cos(angle - Math.PI / 6), targetY - wing * Math.sin(angle - Math.PI / 6));
                ctx.lineTo(routeEndX - wing * Math.cos(angle + Math.PI / 6), targetY - wing * Math.sin(angle + Math.PI / 6));
                ctx.closePath();
                ctx.fill();
                ctx.font = '700 12px system-ui, -apple-system, BlinkMacSystemFont, sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'bottom';
                ctx.lineWidth = 3;
                ctx.lineJoin = 'round';
                ctx.strokeStyle = 'rgba(10,15,25,0.9)';
                const word = bullish ? 'UP' : 'DOWN';
                const midX = (lastX + routeEndX) / 2;
                const midY = (lastY + targetY) / 2;
                ctx.strokeText(word, midX, midY - 6);
                ctx.fillStyle = color;
                ctx.fillText(word, midX, midY - 6);
            }
            ctx.restore();
        }
    }

    // Stage title near the last candle, clamped inside the chart.
    const titleYs = [setup.riskyZone.high, setup.riskyZone.low, setup.leadPrice]
        .concat(setup.conservativeZone ? [setup.conservativeZone.high] : [])
        .map((price) => priceY(args, price))
        .filter(Number.isFinite);
    const labelY = Math.max(
        args.bounds.top + 34,
        Math.min(Math.min(...titleYs, args.bounds.top + args.bounds.height - 20) - 14, args.bounds.top + args.bounds.height - 20),
    );
    ctx.save();
    ctx.font = '12px system-ui, -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(10,15,25,0.9)';
    const stageText = `CHoCH confirmation — ${setup.stage} of 3`;
    const stepsText = '1 Sweep · 2 CHoCH close · 3 Return to zone';
    const labelWidth = Math.max(ctx.measureText(stageText).width, ctx.measureText(stepsText).width);
    const titleX = Math.max(6, Math.min(lastX + 6, endX - 6 - labelWidth));
    ctx.strokeText(stageText, titleX, labelY);
    ctx.fillStyle = color;
    ctx.fillText(stageText, titleX, labelY);
    ctx.font = '11px system-ui, -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillStyle = 'rgba(220,228,240,0.85)';
    ctx.strokeText(stepsText, titleX, labelY - 16);
    ctx.fillText(stepsText, titleX, labelY - 16);
    ctx.restore();

    ctx.restore();
}

class IctLayer implements RendererLayerInstance {
    private canvas: HTMLCanvasElement | null = null;
    private context: CanvasRenderingContext2D | null = null;

    constructor(private readonly type: IctLayerType) {}

    mount(canvas: HTMLCanvasElement): void {
        this.canvas = canvas;
        this.context = canvas.getContext('2d');
    }

    render(args: RendererLayerArgs): void {
        const canvas = this.canvas;
        const ctx = this.context;
        if (!canvas || !ctx) return;
        clearAndBegin(ctx, canvas, args.coords.dpr);
        if (!args.data || typeof args.data !== 'object') return;
        const payload = args.data as LayerPayload;
        switch (this.type) {
            case ICT_LAYER_TYPES.base:
                if (payload.kind === 'base') drawBase(ctx, args, payload);
                break;
            case ICT_LAYER_TYPES.ict1:
                if (payload.kind === 'ict1') drawIct1(ctx, args, payload);
                break;
            case ICT_LAYER_TYPES.ict2:
                if (payload.kind === 'ict2') drawIct2(ctx, args, payload);
                break;
            case ICT_LAYER_TYPES.ict3:
                if (payload.kind === 'ict3') drawIct3(ctx, args, payload);
                break;
            case ICT_LAYER_TYPES.ict4:
                if (payload.kind === 'ict4') drawIct4(ctx, args, payload);
                break;
            case ICT_LAYER_TYPES.ict5:
                if (payload.kind === 'ict5') drawIct5(ctx, args, payload);
                break;
            case ICT_LAYER_TYPES.ict6:
                if (payload.kind === 'ict6') drawIct6(ctx, args, payload);
                break;
            case ICT_LAYER_TYPES.ict7:
                if (payload.kind === 'ict7') drawIct7(ctx, args, payload);
                break;
            case ICT_LAYER_TYPES.ict8:
                if (payload.kind === 'ict8') drawIct8(ctx, args, payload);
                break;
        }
    }

    destroy(): void {
        this.canvas = null;
        this.context = null;
    }
}

class IctIndicator implements NativeIndicator {
    private ctx: NativeIndicatorContext | null = null;
    private inputs: Record<string, InputValue> = {};
    private ict7TimeframeDirections: Ict7TimeframeDirections | null = null;
    private ict7TimeframeFetchAt = 0;
    private ict7TimeframeFetch: Promise<void> | null = null;
    private ict7TimeframeLoading = false;

    constructor(private readonly type: IctLayerType) {}

    start(ctx: NativeIndicatorContext, inputs: Record<string, InputValue>): void {
        this.ctx = ctx;
        this.inputs = inputs;
        ctx.emit({});
        this.recompute();
        void this.refreshIct7Timeframes(true);
    }

    onBars(): void {
        this.recompute();
        void this.refreshIct7Timeframes();
    }

    onViewport(): void {}

    setInputs(inputs: Record<string, InputValue>): void {
        this.inputs = inputs;
        this.recompute();
        void this.refreshIct7Timeframes(true);
    }

    suspend(): void {}

    resume(): void {
        this.recompute();
    }

    stop(): void {
        this.ict7TimeframeDirections = null;
        this.ict7TimeframeFetch = null;
        this.ict7TimeframeLoading = false;
        this.ctx?.pushData(null);
        this.ctx = null;
    }

    private refreshIct7Timeframes(force = false): Promise<void> {
        const ctx = this.ctx;
        if (
            this.type !== ICT_LAYER_TYPES.ict7
            || !ctx
            || !isIct7TimeframeCheckSupported(ctx.timeframe)
            || !ctx.fetchSeries
        ) return Promise.resolve();
        if (this.ict7TimeframeFetch) return this.ict7TimeframeFetch;
        if (!force && Date.now() - this.ict7TimeframeFetchAt < ICT7_TIMEFRAME_REFRESH_MS) return Promise.resolve();

        this.ict7TimeframeFetchAt = Date.now();
        this.ict7TimeframeLoading = true;
        const fetchClosed = async (timeframe: string, limit: number): Promise<IctCandle[]> => {
            const interval = intervalFor(timeframe);
            const bars = await ctx.fetchSeries!(ctx.symbol, timeframe, { limit });
            const now = Date.now();
            return bars
                .filter((bar) => Number.isFinite(bar.time) && bar.time + interval <= now)
                .map((bar) => ({
                    time: bar.time,
                    open: bar.open,
                    high: bar.high,
                    low: bar.low,
                    close: bar.close,
                    ...(bar.volume !== undefined ? { volume: bar.volume } : {}),
                }));
        };
        this.ict7TimeframeFetch = Promise.all([
            fetchClosed('240', 500).catch(() => []),
            fetchClosed('60', 500).catch(() => []),
            fetchClosed('1D', 260).catch(() => []),
        ]).then(([fourHourBars, oneHourBars, dailyBars]) => {
            if (this.ctx !== ctx) return;
            this.ict7TimeframeDirections = {
                fourHour: latestIct7StructureDirection(fourHourBars),
                oneHour: latestIct7StructureDirection(oneHourBars),
                daily: latestIct7StructureDirection(dailyBars),
            };
        }).finally(() => {
            this.ict7TimeframeLoading = false;
            this.ict7TimeframeFetch = null;
            if (this.ctx === ctx) this.recompute();
        });
        this.recompute();
        return this.ict7TimeframeFetch;
    }

    private recompute(): void {
        if (!this.ctx) return;
        this.ctx.pushData(calculate(
            this.type,
            this.ctx,
            this.inputs,
            this.ict7TimeframeDirections,
            this.ict7TimeframeLoading,
        ));
    }
}

const TITLES: Record<IctLayerType, [string, string]> = {
    [ICT_LAYER_TYPES.base]: ['playground.ict.base.title', 'ICT Base'],
    [ICT_LAYER_TYPES.ict1]: ['playground.ict.1.title', 'ICT 1 — Neon Swings'],
    [ICT_LAYER_TYPES.ict2]: ['playground.ict.2.title', 'ICT 2 — Previous-Day Break & Retest'],
    [ICT_LAYER_TYPES.ict3]: ['playground.ict.3.title', 'ICT 3 — Automatic Trendlines'],
    [ICT_LAYER_TYPES.ict4]: ['playground.ict.4.title', 'ICT 4 — Candle Names'],
    [ICT_LAYER_TYPES.ict5]: ['playground.ict.5.title', 'ICT 5 — BOS/CHoCH & Supply/Demand'],
    [ICT_LAYER_TYPES.ict6]: ['playground.ict.6.title', 'ICT 6 — Fair Value Gaps'],
    [ICT_LAYER_TYPES.ict7]: ['playground.ict.7.title', 'ICT 7 — Possible Routes (Test)'],
    [ICT_LAYER_TYPES.ict8]: ['playground.ict.8.title', 'ICT 8 — CHoCH Confirmation'],
};

export function registerIctLayers(): void {
    for (const type of Object.values(ICT_LAYER_TYPES)) {
        const [messageId, title] = TITLES[type];
        const descriptor: NativeIndicatorDescriptor = {
            type,
            title: msg(messageId, title),
            shortTitle: msg(`${messageId}.short`, title),
            paneHint: 'price',
            overlay: true,
            legend: false,
            catalog: false,
            inputsSchema: () => type === ICT_LAYER_TYPES.ict7
                ? [{
                    key: 'maxSweepAgeCandles',
                    title: 'Max sweep age (candles)',
                    type: 'int',
                    defval: ICT7_DEFAULT_MAX_SWEEP_AGE_CANDLES,
                    min: 0,
                    max: 500,
                    step: 1,
                }, {
                    key: 'timeframeCheck',
                    title: 'Higher-timeframe check (5m / 15m / 30m)',
                    type: 'bool',
                    defval: true,
                }, {
                    key: 'learnMode',
                    title: 'Learn mode',
                    type: 'bool',
                    defval: false,
                }]
                : [],
            defaultInputs: (): Record<string, InputValue> => type === ICT_LAYER_TYPES.ict7
                ? { maxSweepAgeCandles: ICT7_DEFAULT_MAX_SWEEP_AGE_CANDLES, timeframeCheck: true, learnMode: false }
                : {},
            create: () => new IctIndicator(type),
        };
        registerNativeIndicator(descriptor);
        registerRendererLayer({
            id: type,
            placement: 'above-data',
            create: () => new IctLayer(type),
        });
    }
}
