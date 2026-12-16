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
  DEFAULT_ICT4_SETTINGS,
  detectIct4Patterns,
  settingsFromInputs,
  type Ict4Bar,
  type Ict4Direction,
  type Ict4Pattern,
  type Ict4Settings,
} from "./patterns";

export const ICT_4_TYPE = "ict-4-candle-patterns";

interface Ict4Payload {
  enabled: true;
  settings: Ict4Settings;
}

const COLORS: Record<Ict4Direction, string> = {
  bullish: "#22c55e",
  bearish: "#f23645",
  neutral: "#f59e0b",
};

function candleData(args: RendererLayerArgs): Ict4Bar[] {
  return args.bars.map((bar) => ({
    time: bar.time,
    open: bar.open,
    high: bar.high,
    low: bar.low,
    close: bar.close,
    volume: bar.volume,
  }));
}

function displayLabel(pattern: Ict4Pattern): string[] {
  switch (pattern.name) {
    case "Bullish Engulfing":
    case "Bearish Engulfing":
      return ["Engulfing"];
    case "Morning Star":
      return ["Morning", "Star"];
    case "Evening Star":
      return ["Evening", "Star"];
    case "Hanging Man":
      return ["Hanging", "Man"];
    case "Shooting Star":
      return ["Shooting", "Star"];
    default:
      return [pattern.name];
  }
}

function labelHeight(pattern: Ict4Pattern): number {
  return displayLabel(pattern).length * 13 + 7;
}

function drawLabel(
  context: CanvasRenderingContext2D,
  pattern: Ict4Pattern,
  x: number,
  y: number,
): void {
  const color = COLORS[pattern.direction];
  const lines = displayLabel(pattern);
  context.font = '600 11px system-ui, -apple-system, "Segoe UI", sans-serif';
  context.textAlign = "center";
  context.textBaseline = "middle";
  const width = Math.max(42, ...lines.map((line) => context.measureText(line).width + 12));
  const lineHeight = 13;
  const height = labelHeight(pattern);
  context.fillStyle = "rgba(8, 12, 18, 0.92)";
  context.strokeStyle = color;
  context.lineWidth = 1;
  context.beginPath();
  context.roundRect(x - width / 2, y - height / 2, width, height, 3);
  context.fill();
  context.stroke();
  context.fillStyle = color;
  const firstLineY = y - ((lines.length - 1) * lineHeight) / 2;
  lines.forEach((line, index) => {
    context.fillText(line, x, firstLineY + index * lineHeight);
  });
}

function drawLeader(
  context: CanvasRenderingContext2D,
  pattern: Ict4Pattern,
  x: number,
  candleHighY: number,
  labelCenterY: number,
): void {
  const labelBottomY = labelCenterY + labelHeight(pattern) / 2;
  if (labelBottomY >= candleHighY - 2) return;
  context.strokeStyle = COLORS[pattern.direction];
  context.globalAlpha = 0.8;
  context.lineWidth = 1;
  context.setLineDash([2, 2]);
  context.beginPath();
  context.moveTo(x, candleHighY - 1);
  context.lineTo(x, labelBottomY + 1);
  context.stroke();
  context.setLineDash([]);
  context.globalAlpha = 1;
}

function drawHighlight(
  context: CanvasRenderingContext2D,
  pattern: Ict4Pattern,
  x: number,
  highY: number,
  lowY: number,
): void {
  const color = COLORS[pattern.direction];
  context.fillStyle = `${color}22`;
  context.strokeStyle = `${color}66`;
  context.lineWidth = 1;
  context.fillRect(x - 7, Math.min(highY, lowY), 14, Math.max(1, Math.abs(lowY - highY)));
  context.strokeRect(x - 7, Math.min(highY, lowY), 14, Math.max(1, Math.abs(lowY - highY)));
}

class Ict4Layer implements RendererLayerInstance {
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

    const payload = args.data as Ict4Payload | undefined;
    if (payload?.enabled !== true || args.bars.length === 0) return;
    const visible = args.coords.visibleLogicalRange();
    if (visible.to < visible.from) return;
    const from = Math.max(0, Math.floor(visible.from));
    const to = Math.min(args.bars.length - 1, Math.ceil(visible.to));
    const candles = candleData(args);
    const patterns = detectIct4Patterns(candles, payload.settings).filter(
      (pattern) => pattern.index >= from && pattern.index <= to,
    );
    if (patterns.length === 0) return;

    beginPlotFrame(context, args.coords.dpr);
    context.save();
    const lanes: number[] = [];
    for (const pattern of patterns) {
      const bar = args.bars[pattern.index];
      if (!bar) continue;
      const x = args.coords.logicalToX(pattern.index);
      const highY = args.coords.priceToY(pattern.high, args.scale, args.bounds);
      const lowY = args.coords.priceToY(pattern.low, args.scale, args.bounds);
      if (payload.settings.highlightCandles) drawHighlight(context, pattern, x, highY, lowY);
      if (!payload.settings.showLabels) continue;

      let lane = 0;
      while (lane < lanes.length && lanes[lane] !== undefined && Math.abs(x - lanes[lane]!) < 78) lane += 1;
      lanes[lane] = x;
      const y = Math.max(args.bounds.top + 18, highY - 22 - lane * 28);
      drawLeader(context, pattern, x, highY, y);
      drawLabel(context, pattern, x, y);
    }
    context.restore();
  }

  destroy(): void {
    this.canvas = null;
    this.context = null;
  }
}

const INPUTS = [
  {
    key: "showLabels",
    title: "Show Pattern Labels",
    type: "bool",
    defval: DEFAULT_ICT4_SETTINGS.showLabels,
    group: "Style",
  },
  {
    key: "highlightCandles",
    title: "Highlight Pattern Candles",
    type: "bool",
    defval: DEFAULT_ICT4_SETTINGS.highlightCandles,
    group: "Style",
  },
  {
    key: "useTrendFilter",
    title: "Use Trend Context",
    type: "bool",
    defval: DEFAULT_ICT4_SETTINGS.useTrendFilter,
    group: "Detection",
  },
] as const;

const descriptor: NativeIndicatorDescriptor = {
  type: ICT_4_TYPE,
  title: msg("playground.ict4.title", "ICT 4 — Candle Patterns"),
  shortTitle: msg("playground.ict4.shortTitle", "ICT 4 Candles"),
  paneHint: "price",
  overlay: true,
  legend: false,
  catalog: false,
  reactsToViewport: false,
  inputsSchema: () => [...INPUTS],
  defaultInputs: () => ({
    showLabels: DEFAULT_ICT4_SETTINGS.showLabels,
    highlightCandles: DEFAULT_ICT4_SETTINGS.highlightCandles,
    useTrendFilter: DEFAULT_ICT4_SETTINGS.useTrendFilter,
  }),
  create: () => new Ict4Indicator(),
};

class Ict4Indicator implements NativeIndicator {
  private context: NativeIndicatorContext | null = null;
  private settings: Ict4Settings = { ...DEFAULT_ICT4_SETTINGS };

  start(context: NativeIndicatorContext, inputs: Record<string, boolean | number | string>): void {
    this.context = context;
    this.settings = settingsFromInputs(inputs);
    context.emit({});
    context.pushData({ enabled: true, settings: this.settings } satisfies Ict4Payload);
  }

  onBars(): void {
    this.context?.pushData({ enabled: true, settings: this.settings } satisfies Ict4Payload);
  }

  onViewport(): void {}

  setInputs(inputs: Record<string, boolean | number | string>): void {
    this.settings = settingsFromInputs(inputs);
    this.context?.pushData({ enabled: true, settings: this.settings } satisfies Ict4Payload);
  }

  suspend(): void {
    this.context?.pushData(undefined);
  }

  resume(): void {
    this.context?.emit({});
    this.context?.pushData({ enabled: true, settings: this.settings } satisfies Ict4Payload);
  }

  stop(): void {
    this.context?.pushData(undefined);
    this.context = null;
  }
}

export function registerIct4(): () => void {
  registerRendererLayer({
    id: ICT_4_TYPE,
    placement: "above-data",
    create: () => new Ict4Layer(),
  });
  registerNativeIndicator(descriptor);

  let registered = true;
  return () => {
    if (!registered) return;
    registered = false;
    unregisterNativeIndicator(ICT_4_TYPE);
    unregisterRendererLayer(ICT_4_TYPE);
  };
}
