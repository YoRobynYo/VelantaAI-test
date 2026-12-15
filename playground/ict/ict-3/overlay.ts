import {
  registerNativeIndicator,
  registerRendererLayer,
  unregisterNativeIndicator,
  unregisterRendererLayer,
  type NativeIndicator,
  type NativeIndicatorContext,
  type NativeIndicatorDescriptor,
  type RendererLayerArgs,
  type RendererLayerInstance,
} from "../../../src/plugin";
import { msg } from "../../../src/core/i18n/message";
import { beginPlotFrame } from "../../../src/renderers/native/core/plotDirection";
import {
  buildOrbSessions,
  DEFAULT_ORB_SETTINGS,
  reachedTargetCount,
  type OrbCandle,
  type OrbSettings,
} from "./orb";

export const ICT_3_TYPE = "ict-3-orb-targets";
export const ICT3_BULLISH = "#20d6a2";
export const ICT3_BEARISH = "#ef476f";

type Ict3Payload = {
  enabled: true;
  settings: OrbSettings;
};

function candleData(args: RendererLayerArgs): OrbCandle[] {
  return args.bars.map((bar) => ({
    time: bar.time,
    open: bar.open,
    high: bar.high,
    low: bar.low,
    close: bar.close,
    volume: bar.volume,
  }));
}

function label(context: CanvasRenderingContext2D, text: string, x: number, y: number, color: string): void {
  context.font = '12px system-ui, -apple-system, "Segoe UI", sans-serif';
  context.textAlign = "left";
  context.textBaseline = "middle";
  context.fillStyle = color;
  context.fillText(text, x, y);
}

function triangle(context: CanvasRenderingContext2D, x: number, y: number, up: boolean, color: string): void {
  const size = 5;
  context.fillStyle = color;
  context.beginPath();
  if (up) {
    context.moveTo(x, y - size);
    context.lineTo(x - size, y + size);
    context.lineTo(x + size, y + size);
  } else {
    context.moveTo(x, y + size);
    context.lineTo(x - size, y - size);
    context.lineTo(x + size, y - size);
  }
  context.closePath();
  context.fill();
}

class Ict3Layer implements RendererLayerInstance {
  private canvas: HTMLCanvasElement | null = null;
  private context: CanvasRenderingContext2D | null = null;

  mount(canvas: HTMLCanvasElement): void {
    this.canvas = canvas;
    this.context = canvas.getContext("2d");
  }

  render(args: RendererLayerArgs): void {
    const canvas = this.canvas;
    const context = this.context;
    if (!canvas || !context) return;

    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    const payload = args.data as Ict3Payload | undefined;
    if (payload?.enabled !== true || args.bars.length === 0) return;

    const visible = args.coords.visibleLogicalRange();
    if (visible.to < visible.from) return;
    const from = Math.max(0, Math.floor(visible.from));
    const to = Math.min(args.bars.length - 1, Math.ceil(visible.to));
    const candles = candleData(args);
    const sessions = buildOrbSessions(candles, payload.settings);
    const currentKey = sessions.at(-1)?.key;
    beginPlotFrame(context, args.coords.dpr);
    context.save();

    for (let sessionIndex = 0; sessionIndex < sessions.length; sessionIndex += 1) {
      const session = sessions[sessionIndex];
      if (!session || session.endIndex < from || session.startIndex > to) continue;
      if (!payload.settings.showHistory && session.key !== currentKey) continue;

      const startX = args.coords.logicalToX(Math.max(from, session.startIndex));
      const endX = args.coords.logicalToX(Math.min(to, session.endIndex));
      const highY = args.coords.priceToY(session.high, args.scale, args.bounds);
      const lowY = args.coords.priceToY(session.low, args.scale, args.bounds);
      const midY = args.coords.priceToY(session.midpoint, args.scale, args.bounds);
      const priorMidpoint = sessions[sessionIndex - 1]?.midpoint;
      const color = priorMidpoint === undefined || session.midpoint >= priorMidpoint ? ICT3_BULLISH : ICT3_BEARISH;
      const fill = color === ICT3_BULLISH ? "rgba(32, 214, 162, 0.16)" : "rgba(239, 71, 111, 0.16)";

      context.fillStyle = fill;
      context.fillRect(startX, Math.min(highY, lowY), Math.max(1, endX - startX), Math.abs(lowY - highY));
      context.strokeStyle = color;
      context.globalAlpha = 0.7;
      context.lineWidth = 1;
      context.beginPath();
      context.moveTo(startX, highY); context.lineTo(endX, highY);
      context.moveTo(startX, lowY); context.lineTo(endX, lowY);
      context.stroke();
      context.globalAlpha = 0.55;
      context.setLineDash([4, 4]);
      context.beginPath(); context.moveTo(startX, midY); context.lineTo(endX, midY); context.stroke();
      context.setLineDash([]);
      context.globalAlpha = 1;

      label(context, "ORH", endX + 8, highY, color);
      label(context, "ORL", endX + 8, lowY, color);
      if (session.bullishBreakIndex !== undefined && session.bullishBreakIndex >= from && session.bullishBreakIndex <= to) {
        triangle(context, args.coords.logicalToX(session.bullishBreakIndex), highY - 9, true, ICT3_BULLISH);
      }
      if (session.bearishBreakIndex !== undefined && session.bearishBreakIndex >= from && session.bearishBreakIndex <= to) {
        triangle(context, args.coords.logicalToX(session.bearishBreakIndex), lowY + 9, false, ICT3_BEARISH);
      }

      const bullishReached = reachedTargetCount(candles, session, true, payload.settings.targetSource, to);
      const bearishReached = reachedTargetCount(candles, session, false, payload.settings.targetSource, to);
      for (let targetIndex = 0; targetIndex < bullishReached; targetIndex += 1) {
        const level = session.bullishTargets[targetIndex];
        if (level === undefined) continue;
        const y = args.coords.priceToY(level, args.scale, args.bounds);
        context.strokeStyle = ICT3_BULLISH;
        context.globalAlpha = 0.65;
        context.beginPath(); context.moveTo(endX - 12, y); context.lineTo(endX, y); context.stroke();
        context.globalAlpha = 1;
        label(context, String(targetIndex + 1), endX + 8, y, ICT3_BULLISH);
      }
      for (let targetIndex = 0; targetIndex < bearishReached; targetIndex += 1) {
        const level = session.bearishTargets[targetIndex];
        if (level === undefined) continue;
        const y = args.coords.priceToY(level, args.scale, args.bounds);
        context.strokeStyle = ICT3_BEARISH;
        context.globalAlpha = 0.65;
        context.beginPath(); context.moveTo(endX - 12, y); context.lineTo(endX, y); context.stroke();
        context.globalAlpha = 1;
        label(context, String(targetIndex + 1), endX + 8, y, ICT3_BEARISH);
      }
    }
    context.restore();
  }

  destroy(): void {
    this.canvas = null;
    this.context = null;
  }
}

class Ict3Indicator implements NativeIndicator {
  private context: NativeIndicatorContext | null = null;
  private settings: OrbSettings = { ...DEFAULT_ORB_SETTINGS };

  start(context: NativeIndicatorContext): void {
    this.context = context;
    context.emit({});
    context.pushData({ enabled: true, settings: this.settings } satisfies Ict3Payload);
  }

  onBars(): void {
    this.context?.pushData({ enabled: true, settings: this.settings } satisfies Ict3Payload);
  }

  onViewport(): void {}

  setInputs(): void {
    this.context?.pushData({ enabled: true, settings: this.settings } satisfies Ict3Payload);
  }

  suspend(): void {
    this.context?.pushData(undefined);
  }

  resume(): void {
    this.context?.emit({});
    this.context?.pushData({ enabled: true, settings: this.settings } satisfies Ict3Payload);
  }

  stop(): void {
    this.context?.pushData(undefined);
    this.context = null;
  }
}

const descriptor: NativeIndicatorDescriptor = {
  type: ICT_3_TYPE,
  title: msg("playground.ict3.title", "ICT 3 — ORB & Targets"),
  shortTitle: msg("playground.ict3.shortTitle", "ICT 3 ORB"),
  paneHint: "price",
  overlay: true,
  legend: false,
  catalog: false,
  reactsToViewport: false,
  inputsSchema: () => [],
  defaultInputs: () => ({}),
  create: () => new Ict3Indicator(),
};

export function registerIct3(): () => void {
  registerRendererLayer({
    id: ICT_3_TYPE,
    placement: "above-data",
    create: () => new Ict3Layer(),
  });
  registerNativeIndicator(descriptor);

  let registered = true;
  return () => {
    if (!registered) return;
    registered = false;
    unregisterNativeIndicator(ICT_3_TYPE);
    unregisterRendererLayer(ICT_3_TYPE);
  };
}
