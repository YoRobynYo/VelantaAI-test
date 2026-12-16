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
  calculateIct2,
  DEFAULT_ICT2_SETTINGS,
  type Ict2Bar,
  type Ict2Event,
  type Ict2Range,
  type Ict2Settings,
} from "./opening-range";

export const ICT_2_TYPE = "ict-2-opening-range";
const OR_LEVEL = "#787b86";
const PRIOR_DAY = "#f59e0b";
const BULLISH = "#089981";
const BEARISH = "#f23645";

interface Ict2Payload {
  enabled: true;
  settings: Ict2Settings;
}

function candleData(args: RendererLayerArgs): Ict2Bar[] {
  return args.bars.map((bar) => ({
    time: bar.time,
    open: bar.open,
    high: bar.high,
    low: bar.low,
    close: bar.close,
    volume: bar.volume,
  }));
}

function drawLine(
  context: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): void {
  context.beginPath();
  context.moveTo(x1, y1);
  context.lineTo(x2, y2);
  context.stroke();
}

function drawLabel(
  context: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color: string,
): void {
  context.font = '12px system-ui, -apple-system, "Segoe UI", sans-serif';
  context.textAlign = "left";
  context.textBaseline = "middle";
  context.fillStyle = color;
  context.fillText(text, x, y);
}

function drawMarker(
  context: CanvasRenderingContext2D,
  event: Ict2Event,
  x: number,
  y: number,
): void {
  const color = event.side === "bullish" ? BULLISH : BEARISH;
  const text = event.kind === "B" ? "BRK" : event.kind === "R" ? "RETEST" : "CONF";
  context.font = '700 10px system-ui, -apple-system, "Segoe UI", sans-serif';
  context.textAlign = "center";
  context.textBaseline = "middle";
  const width = Math.max(28, context.measureText(text).width + 12);
  context.fillStyle = "rgba(8, 12, 18, 0.9)";
  context.strokeStyle = color;
  context.lineWidth = 1;
  context.beginPath();
  context.roundRect(x - width / 2, y - 8, width, 16, 3);
  context.fill();
  context.stroke();
  context.fillStyle = color;
  context.fillText(text, x, y + 0.5);
}

class Ict2Layer implements RendererLayerInstance {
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
    const payload = args.data as Ict2Payload | undefined;
    if (payload?.enabled !== true || args.bars.length === 0) return;

    const visible = args.coords.visibleLogicalRange();
    if (visible.to < visible.from) return;
    const from = Math.max(0, Math.floor(visible.from));
    const to = Math.min(args.bars.length - 1, Math.ceil(visible.to));
    const sessions = calculateIct2(candleData(args), payload.settings);
    const currentDate = sessions[sessions.length - 1]?.date;
    const visibleSessions = sessions.filter((session) =>
      session.endIndex >= from && session.startIndex <= to &&
      (payload.settings.showHistory || session.date === currentDate),
    );
    if (visibleSessions.length === 0) return;

    beginPlotFrame(context, args.coords.dpr);
    context.save();
    for (const session of visibleSessions) {
      drawSession(context, args, session, payload.settings, from, to);
    }
    context.restore();
  }

  destroy(): void {
    this.canvas = null;
    this.context = null;
  }
}

function drawSession(
  context: CanvasRenderingContext2D,
  args: RendererLayerArgs,
  session: Ict2Range,
  settings: Ict2Settings,
  from: number,
  to: number,
): void {
  const boxStart = Math.max(from, session.startIndex);
  const boxEnd = Math.min(to, session.rangeEndIndex);
  const lineStartIndex = Math.max(from, session.rangeEndIndex);
  const lineEndIndex = Math.min(to, session.endIndex);
  const startX = args.coords.logicalToX(boxStart);
  const rangeEndX = args.coords.logicalToX(Math.max(boxStart, boxEnd));
  const lineStartX = args.coords.logicalToX(lineStartIndex);
  const lineEndX = args.coords.logicalToX(lineEndIndex);
  const highY = args.coords.priceToY(session.high, args.scale, args.bounds);
  const lowY = args.coords.priceToY(session.low, args.scale, args.bounds);
  const rangeTop = Math.min(highY, lowY);
  const rangeHeight = Math.abs(lowY - highY);

  context.fillStyle = "rgba(120, 123, 134, 0.16)";
  context.fillRect(startX, rangeTop, Math.max(1, rangeEndX - startX), rangeHeight);

  context.strokeStyle = OR_LEVEL;
  context.globalAlpha = 0.9;
  context.lineWidth = 1;
  drawLine(context, lineStartX, highY, lineEndX, highY);
  drawLine(context, lineStartX, lowY, lineEndX, lowY);
  context.globalAlpha = 1;
  drawLabel(context, "ORH", lineEndX + 7, highY, OR_LEVEL);
  drawLabel(context, "ORL", lineEndX + 7, lowY, OR_LEVEL);

  if (settings.showPreviousDayLevels && session.previousDayHigh !== undefined &&
    session.previousDayLow !== undefined) {
    const previousHighY = args.coords.priceToY(session.previousDayHigh, args.scale, args.bounds);
    const previousLowY = args.coords.priceToY(session.previousDayLow, args.scale, args.bounds);
    context.strokeStyle = PRIOR_DAY;
    context.globalAlpha = 0.8;
    context.setLineDash([3, 3]);
    drawLine(context, startX, previousHighY, lineEndX, previousHighY);
    drawLine(context, startX, previousLowY, lineEndX, previousLowY);
    context.setLineDash([]);
    context.globalAlpha = 1;
    drawLabel(context, "PDH", lineEndX + 7, previousHighY, PRIOR_DAY);
    drawLabel(context, "PDL", lineEndX + 7, previousLowY, PRIOR_DAY);
  }

  if (settings.showSignals) {
    const laneLastX = new Map<string, number[]>();
    for (const event of session.events) {
      if (event.index < from || event.index > to) continue;
      const x = args.coords.logicalToX(event.index);
      const y = args.coords.priceToY(event.price, args.scale, args.bounds);
      const lane = event.side;
      const lanes = laneLastX.get(lane) ?? [];
      let laneIndex = 0;
      while (laneIndex < lanes.length && Math.abs(x - lanes[laneIndex]!) < 48) laneIndex += 1;
      lanes[laneIndex] = x;
      laneLastX.set(lane, lanes);
      const offset = (event.side === "bullish" ? -18 : 18) +
        (event.side === "bullish" ? -1 : 1) * laneIndex * 14;
      drawMarker(context, event, x, y + offset);
    }
  }
}

const INPUTS = [
  {
    key: "showHistory",
    title: "Show Historical Data",
    type: "bool",
    defval: DEFAULT_ICT2_SETTINGS.showHistory,
    group: "Historical Display",
    display: {
      title: msg("playground.ict2.input.showHistory", "Show Historical Data"),
      group: msg("playground.ict2.group.history", "Historical Display"),
    },
  },
  {
    key: "rangeMinutes",
    title: "Opening Range (minutes)",
    type: "int",
    defval: DEFAULT_ICT2_SETTINGS.rangeMinutes,
    min: 1,
    max: 180,
    step: 1,
    group: "Opening Range",
    display: {
      title: msg("playground.ict2.input.rangeMinutes", "Opening Range (minutes)"),
      group: msg("playground.ict2.group.openingRange", "Opening Range"),
    },
  },
  {
    key: "showPreviousDayLevels",
    title: "Show Previous Day High/Low",
    type: "bool",
    defval: DEFAULT_ICT2_SETTINGS.showPreviousDayLevels,
    group: "Reference Levels",
    display: {
      title: msg("playground.ict2.input.previousDay", "Show Previous Day High/Low"),
      group: msg("playground.ict2.group.referenceLevels", "Reference Levels"),
    },
  },
  {
    key: "showSignals",
    title: "Show Break, Retest & Confirmation",
    type: "bool",
    defval: DEFAULT_ICT2_SETTINGS.showSignals,
    group: "Signals",
    display: {
      title: msg("playground.ict2.input.showSignals", "Show Break, Retest & Confirmation"),
      group: msg("playground.ict2.group.signals", "Signals"),
    },
  },
] as const;

function settingsFromInputs(inputs: Record<string, boolean | number | string>): Ict2Settings {
  const rangeMinutes = inputs.rangeMinutes;
  return {
    showHistory: inputs.showHistory === undefined
      ? DEFAULT_ICT2_SETTINGS.showHistory
      : inputs.showHistory === true,
    showSignals: inputs.showSignals === undefined
      ? DEFAULT_ICT2_SETTINGS.showSignals
      : inputs.showSignals === true,
    showPreviousDayLevels: inputs.showPreviousDayLevels === undefined
      ? DEFAULT_ICT2_SETTINGS.showPreviousDayLevels
      : inputs.showPreviousDayLevels === true,
    rangeMinutes: typeof rangeMinutes === "number"
      ? Math.max(1, Math.floor(rangeMinutes))
      : DEFAULT_ICT2_SETTINGS.rangeMinutes,
  };
}

const descriptor: NativeIndicatorDescriptor = {
  type: ICT_2_TYPE,
  title: msg("playground.ict2.title", "ICT 2 — Opening Range Trial"),
  shortTitle: msg("playground.ict2.shortTitle", "ICT 2 ORB"),
  paneHint: "price",
  overlay: true,
  legend: true,
  catalog: false,
  reactsToViewport: false,
  inputsSchema: () => [...INPUTS],
  defaultInputs: () => ({
    showHistory: DEFAULT_ICT2_SETTINGS.showHistory,
    rangeMinutes: DEFAULT_ICT2_SETTINGS.rangeMinutes,
    showPreviousDayLevels: DEFAULT_ICT2_SETTINGS.showPreviousDayLevels,
    showSignals: DEFAULT_ICT2_SETTINGS.showSignals,
  }),
  create: () => new Ict2Indicator(),
};

class Ict2Indicator implements NativeIndicator {
  private context: NativeIndicatorContext | null = null;
  private settings: Ict2Settings = { ...DEFAULT_ICT2_SETTINGS };

  start(context: NativeIndicatorContext, inputs: Record<string, boolean | number | string>): void {
    this.context = context;
    this.settings = settingsFromInputs(inputs);
    context.emit({});
    context.pushData({ enabled: true, settings: this.settings } satisfies Ict2Payload);
  }

  onBars(): void {
    this.context?.pushData({ enabled: true, settings: this.settings } satisfies Ict2Payload);
  }

  onViewport(): void {}

  setInputs(inputs: Record<string, boolean | number | string>): void {
    this.settings = settingsFromInputs(inputs);
    this.context?.pushData({ enabled: true, settings: this.settings } satisfies Ict2Payload);
  }

  suspend(): void {
    this.context?.pushData(undefined);
  }

  resume(): void {
    this.context?.emit({});
    this.context?.pushData({ enabled: true, settings: this.settings } satisfies Ict2Payload);
  }

  stop(): void {
    this.context?.pushData(undefined);
    this.context = null;
  }
}

export function registerIct2(): () => void {
  registerRendererLayer({
    id: ICT_2_TYPE,
    placement: "above-data",
    create: () => new Ict2Layer(),
  });
  registerNativeIndicator(descriptor);

  let registered = true;
  return () => {
    if (!registered) return;
    registered = false;
    unregisterNativeIndicator(ICT_2_TYPE);
    unregisterRendererLayer(ICT_2_TYPE);
  };
}
