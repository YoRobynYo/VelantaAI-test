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
  settingsFromInputs,
  type OrbCandle,
  type OrbSettings,
} from "./orb";

export const ICT_3_TYPE = "ict-3-orb-targets";
export const ICT3_BULLISH = "#089981";
export const ICT3_BEARISH = "#f23645";
const OR_LEVEL = "#787b86";

interface Ict3Payload {
  enabled: true;
  settings: OrbSettings;
}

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

function line(context: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number): void {
  context.beginPath();
  context.moveTo(x1, y1);
  context.lineTo(x2, y2);
  context.stroke();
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

    for (const session of sessions) {
      if (session.endIndex < from || session.startIndex > to) continue;
      if (!payload.settings.showHistory && session.key !== currentKey) continue;

      const boxStart = Math.max(from, session.startIndex);
      const boxEnd = Math.min(to, session.rangeEndIndex);
      const rangeStartX = args.coords.logicalToX(boxStart);
      const rangeEndX = args.coords.logicalToX(Math.max(boxStart, boxEnd));
      const sessionEndX = args.coords.logicalToX(Math.min(to, session.endIndex));
      const highY = args.coords.priceToY(session.high, args.scale, args.bounds);
      const lowY = args.coords.priceToY(session.low, args.scale, args.bounds);
      const midY = args.coords.priceToY(session.midpoint, args.scale, args.bounds);
      const rangeTop = Math.min(highY, lowY);
      const rangeHeight = Math.abs(lowY - highY);

      context.fillStyle = "rgba(120, 123, 134, 0.18)";
      context.fillRect(rangeStartX, rangeTop, Math.max(1, rangeEndX - rangeStartX), rangeHeight);

      const directionalFill = session.dailyBias > 0
        ? "rgba(8, 153, 129, 0.18)"
        : session.dailyBias < 0
          ? "rgba(242, 54, 69, 0.18)"
          : "rgba(0, 0, 0, 0)";
      context.fillStyle = directionalFill;
      const lineStartX = args.coords.logicalToX(Math.max(from, session.rangeEndIndex));
      context.fillRect(lineStartX, rangeTop, Math.max(1, sessionEndX - lineStartX), rangeHeight);

      context.strokeStyle = OR_LEVEL;
      context.globalAlpha = 0.85;
      context.lineWidth = 1;
      line(context, lineStartX, highY, sessionEndX, highY);
      line(context, lineStartX, lowY, sessionEndX, lowY);
      context.globalAlpha = 0.6;
      context.setLineDash([4, 4]);
      line(context, lineStartX, midY, sessionEndX, midY);
      context.setLineDash([]);
      context.globalAlpha = 1;
      label(context, "ORH", sessionEndX + 8, highY, OR_LEVEL);
      label(context, "ORL", sessionEndX + 8, lowY, OR_LEVEL);

      if (payload.settings.showSignals) {
        for (const index of session.bullishSignalIndices) {
          if (index >= from && index <= to) {
            triangle(context, args.coords.logicalToX(index), lowY, true, ICT3_BULLISH);
          }
        }
        for (const index of session.bearishSignalIndices) {
          if (index >= from && index <= to) {
            triangle(context, args.coords.logicalToX(index), highY, false, ICT3_BEARISH);
          }
        }
      }

      if (payload.settings.showTargets) {
        const drawTargets = (targets: typeof session.bullishTargets, bullish: boolean): void => {
          const color = bullish ? ICT3_BULLISH : ICT3_BEARISH;
          for (let targetIndex = 0; targetIndex < targets.length; targetIndex += 1) {
            const target = targets[targetIndex];
            if (!target) continue;
            const startIndex = Math.max(from, target.generatedIndex - 1);
            const naturalEnd = payload.settings.targetDisplay === "Extended"
              ? session.endIndex
              : Math.max(target.generatedIndex, target.lastAdaptiveIndex + 1);
            const endIndex = Math.min(to, naturalEnd);
            if (target.generatedIndex < from && naturalEnd < from) continue;
            if (target.generatedIndex > to || startIndex > endIndex) continue;
            const y = args.coords.priceToY(target.level, args.scale, args.bounds);
            context.strokeStyle = color;
            context.globalAlpha = 0.72;
            context.lineWidth = 1;
            line(context, args.coords.logicalToX(startIndex), y, args.coords.logicalToX(endIndex), y);
            context.globalAlpha = 1;
            const labelIndex = Math.min(to, endIndex + 1);
            label(context, String(targetIndex + 1), args.coords.logicalToX(labelIndex) + 5, y, color);
          }
        };
        drawTargets(session.bullishTargets, true);
        drawTargets(session.bearishTargets, false);
      }

      if (payload.settings.showMovingAverage && session.movingAverage.length > 1) {
        context.strokeStyle = payload.settings.movingAverageColor;
        context.globalAlpha = 0.9;
        context.lineWidth = 1.25;
        context.beginPath();
        let drawing = false;
        for (const point of session.movingAverage) {
          if (point.index < from || point.index > to) continue;
          const x = args.coords.logicalToX(point.index);
          const y = args.coords.priceToY(point.value, args.scale, args.bounds);
          if (!drawing) {
            context.moveTo(x, y);
            drawing = true;
          } else {
            context.lineTo(x, y);
          }
        }
        if (drawing) context.stroke();
        context.globalAlpha = 1;
      }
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
    key: "showHistory",
    title: "Show Historical Data",
    type: "bool",
    defval: DEFAULT_ORB_SETTINGS.showHistory,
    group: "Historical Display",
    display: {
      title: msg("playground.ict3.input.showHistory", "Show Historical Data"),
      group: msg("playground.ict3.group.history", "Historical Display"),
    },
  },
  {
    key: "rangeMinutes",
    title: "Time Period (minutes)",
    type: "int",
    defval: DEFAULT_ORB_SETTINGS.rangeMinutes,
    min: 1,
    max: 180,
    step: 1,
    group: "Opening Range",
    display: {
      title: msg("playground.ict3.input.rangeMinutes", "Time Period (minutes)"),
      group: msg("playground.ict3.group.openingRange", "Opening Range"),
    },
  },
  {
    key: "showSignals",
    title: "Show Breakout Signals",
    type: "bool",
    defval: DEFAULT_ORB_SETTINGS.showSignals,
    group: "Breakout Signals",
    display: {
      title: msg("playground.ict3.input.showSignals", "Show Breakout Signals"),
      group: msg("playground.ict3.group.breakoutSignals", "Breakout Signals"),
    },
  },
  {
    key: "signalBias",
    title: "Signal Bias",
    type: "string",
    defval: DEFAULT_ORB_SETTINGS.signalBias,
    options: ["No Bias", "Daily Bias"],
    group: "Breakout Signals",
    display: {
      title: msg("playground.ict3.input.signalBias", "Signal Bias"),
      options: {
        "No Bias": msg("playground.ict3.option.noBias", "No Bias"),
        "Daily Bias": msg("playground.ict3.option.dailyBias", "Daily Bias"),
      },
    },
  },
  {
    key: "showTargets",
    title: "Show Targets",
    type: "bool",
    defval: DEFAULT_ORB_SETTINGS.showTargets,
    group: "Targets",
    display: {
      title: msg("playground.ict3.input.showTargets", "Show Targets"),
      group: msg("playground.ict3.group.targets", "Targets"),
    },
  },
  {
    key: "targetPercent",
    title: "Target % of Range",
    type: "float",
    defval: DEFAULT_ORB_SETTINGS.targetPercent,
    min: 1,
    max: 500,
    step: 1,
    group: "Targets",
    display: { title: msg("playground.ict3.input.targetPercent", "Target % of Range") },
  },
  {
    key: "targetSource",
    title: "Target Cross Source",
    type: "string",
    defval: DEFAULT_ORB_SETTINGS.targetSource,
    options: ["Close", "Highs/Lows"],
    group: "Targets",
    display: {
      title: msg("playground.ict3.input.targetSource", "Target Cross Source"),
      options: {
        Close: msg("playground.ict3.option.close", "Close"),
        "Highs/Lows": msg("playground.ict3.option.highLow", "Highs/Lows"),
      },
    },
  },
  {
    key: "targetDisplay",
    title: "Target Display",
    type: "string",
    defval: DEFAULT_ORB_SETTINGS.targetDisplay,
    options: ["Adaptive", "Extended"],
    group: "Targets",
    display: {
      title: msg("playground.ict3.input.targetDisplay", "Target Display"),
      options: {
        Adaptive: msg("playground.ict3.option.adaptive", "Adaptive"),
        Extended: msg("playground.ict3.option.extended", "Extended"),
      },
    },
  },
  {
    key: "showMovingAverage",
    title: "Show Session Moving Average",
    type: "bool",
    defval: DEFAULT_ORB_SETTINGS.showMovingAverage,
    group: "Session Moving Average",
    display: {
      title: msg("playground.ict3.input.showMovingAverage", "Show Session Moving Average"),
      group: msg("playground.ict3.group.movingAverage", "Session Moving Average"),
    },
  },
  {
    key: "movingAverageLength",
    title: "Length",
    type: "int",
    defval: DEFAULT_ORB_SETTINGS.movingAverageLength,
    min: 1,
    max: 200,
    step: 1,
    group: "Session Moving Average",
    when: { key: "showMovingAverage", equals: true },
    display: { title: msg("playground.ict3.input.movingAverageLength", "Length") },
  },
  {
    key: "movingAverageType",
    title: "Type",
    type: "string",
    defval: DEFAULT_ORB_SETTINGS.movingAverageType,
    options: ["SMA", "EMA", "RMA", "WMA", "VWMA"],
    group: "Session Moving Average",
    when: { key: "showMovingAverage", equals: true },
    display: { title: msg("playground.ict3.input.movingAverageType", "Type") },
  },
  {
    key: "movingAverageColor",
    title: "Color",
    type: "color",
    defval: DEFAULT_ORB_SETTINGS.movingAverageColor,
    group: "Session Moving Average",
    when: { key: "showMovingAverage", equals: true },
    display: { title: msg("playground.ict3.input.movingAverageColor", "Color") },
  },
] as const;

const descriptor: NativeIndicatorDescriptor = {
  type: ICT_3_TYPE,
  title: msg("playground.ict3.title", "ICT 3 — ORB & Targets"),
  shortTitle: msg("playground.ict3.shortTitle", "ICT 3 ORB"),
  paneHint: "price",
  overlay: true,
  legend: true,
  catalog: false,
  reactsToViewport: false,
  inputsSchema: () => [...INPUTS],
  defaultInputs: () => ({
    showHistory: DEFAULT_ORB_SETTINGS.showHistory,
    rangeMinutes: DEFAULT_ORB_SETTINGS.rangeMinutes,
    showSignals: DEFAULT_ORB_SETTINGS.showSignals,
    signalBias: DEFAULT_ORB_SETTINGS.signalBias,
    showTargets: DEFAULT_ORB_SETTINGS.showTargets,
    targetPercent: DEFAULT_ORB_SETTINGS.targetPercent,
    targetSource: DEFAULT_ORB_SETTINGS.targetSource,
    targetDisplay: DEFAULT_ORB_SETTINGS.targetDisplay,
    showMovingAverage: DEFAULT_ORB_SETTINGS.showMovingAverage,
    movingAverageLength: DEFAULT_ORB_SETTINGS.movingAverageLength,
    movingAverageType: DEFAULT_ORB_SETTINGS.movingAverageType,
    movingAverageColor: DEFAULT_ORB_SETTINGS.movingAverageColor,
  }),
  create: () => new Ict3Indicator(),
};

class Ict3Indicator implements NativeIndicator {
  private context: NativeIndicatorContext | null = null;
  private settings: OrbSettings = { ...DEFAULT_ORB_SETTINGS };

  start(context: NativeIndicatorContext, inputs: Record<string, boolean | number | string>): void {
    this.context = context;
    this.settings = settingsFromInputs(inputs);
    context.emit({});
    context.pushData({ enabled: true, settings: this.settings } satisfies Ict3Payload);
  }

  onBars(): void {
    this.context?.pushData({ enabled: true, settings: this.settings } satisfies Ict3Payload);
  }

  onViewport(): void {}

  setInputs(inputs: Record<string, boolean | number | string>): void {
    this.settings = settingsFromInputs(inputs);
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
