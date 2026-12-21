/*
 * ICT 5 is an independent TypeScript implementation of selected Smart Money Concepts
 * inspired by the LuxAlgo Smart Money Concepts indicator. Original work © LuxAlgo,
 * CC BY-NC-SA 4.0: https://creativecommons.org/licenses/by-nc-sa/4.0/
 */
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
  buildIct5Analyses,
  DEFAULT_ICT5_SETTINGS,
  filterOverlappingLowerTimeframeDemandZones,
  flattenIct5Events,
  flattenIct5Zones,
  settingsFromInputs,
  type Ict5Bar,
  type Ict5Direction,
  type Ict5Settings,
  type Ict5StructureEvent,
  type Ict5Zone,
} from "./structure";

export const ICT_5_TYPE = "ict-5-smc-structure";

interface Ict5Payload {
  enabled: true;
  settings: Ict5Settings;
}

const COLORS: Record<Ict5Direction, string> = {
  bullish: "#22c55e",
  bearish: "#f23645",
};
const SUPPLY_FILL = "rgba(242, 54, 69, 0.13)";
const DEMAND_FILL = "rgba(34, 197, 94, 0.13)";
const ZONE_BORDER = "rgba(255, 255, 255, 0.32)";

function candleData(args: RendererLayerArgs): Ict5Bar[] {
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
  context.font = '600 10px system-ui, -apple-system, "Segoe UI", sans-serif';
  context.textAlign = "left";
  context.textBaseline = "middle";
  context.fillStyle = color;
  context.fillText(text, x, y);
}

function line(context: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number): void {
  context.beginPath();
  context.moveTo(x1, y1);
  context.lineTo(x2, y2);
  context.stroke();
}

function timeframeWeight(timeframe: Ict5StructureEvent["timeframe"]): number {
  return timeframe === "4h" ? 2.3 : timeframe === "2h" || timeframe === "1h" ? 1.8 : 1.2;
}

function visibleEvent(event: Ict5StructureEvent, settings: Ict5Settings): boolean {
  return event.kind === "BOS" ? settings.showBOS : settings.showCHoCH;
}

function visibleZone(zone: Ict5Zone, settings: Ict5Settings): boolean {
  return zone.direction === "bullish" ? settings.showDemand : settings.showSupply;
}

function drawZone(
  context: CanvasRenderingContext2D,
  zone: Ict5Zone,
  args: RendererLayerArgs,
  from: number,
  to: number,
): void {
  const start = Math.max(from, zone.startIndex);
  const end = Math.min(to, zone.endIndex);
  if (start > end) return;
  const x1 = args.coords.logicalToX(start);
  const x2 = args.coords.logicalToX(end);
  const topY = args.coords.priceToY(zone.high, args.scale, args.bounds);
  const bottomY = args.coords.priceToY(zone.low, args.scale, args.bounds);
  const top = Math.min(topY, bottomY);
  const height = Math.max(2, Math.abs(bottomY - topY));
  const color = COLORS[zone.direction];
  context.fillStyle = zone.direction === "bullish" ? DEMAND_FILL : SUPPLY_FILL;
  context.strokeStyle = ZONE_BORDER;
  context.globalAlpha = 0.5;
  context.lineWidth = 1;
  context.fillRect(x1, top, Math.max(2, x2 - x1), height);
  context.strokeRect(x1, top, Math.max(2, x2 - x1), height);
  context.globalAlpha = 1;
}

function drawEvent(
  context: CanvasRenderingContext2D,
  event: Ict5StructureEvent,
  args: RendererLayerArgs,
  from: number,
  to: number,
  canvasWidth: number,
): void {
  const start = Math.max(from, event.sourceIndex);
  const end = Math.min(to, event.index);
  if (start > end) return;
  const y = args.coords.priceToY(event.level, args.scale, args.bounds);
  const x1 = args.coords.logicalToX(start);
  const x2 = args.coords.logicalToX(end);
  const color = COLORS[event.direction];
  context.strokeStyle = color;
  context.globalAlpha = event.kind === "CHoCH" ? 0.95 : 0.65;
  context.lineWidth = timeframeWeight(event.timeframe);
  context.setLineDash(event.kind === "CHoCH" ? [] : [4, 4]);
  line(context, x1, y, x2, y);
  context.setLineDash([]);
  context.globalAlpha = 1;
  const text = `${event.kind} ${event.timeframe}`;
  context.font = '600 10px system-ui, -apple-system, "Segoe UI", sans-serif';
  const labelX = Math.max(4, Math.min(x2 + 5, canvasWidth - context.measureText(text).width - 4));
  label(context, text, labelX, y, color);
}

class Ict5Layer implements RendererLayerInstance {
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
    const payload = args.data as Ict5Payload | undefined;
    if (payload?.enabled !== true || args.bars.length === 0) return;
    const visible = args.coords.visibleLogicalRange();
    if (visible.to < visible.from) return;
    const from = Math.max(0, Math.floor(visible.from));
    const to = Math.min(args.bars.length - 1, Math.ceil(visible.to));
    const analyses = buildIct5Analyses(candleData(args), payload.settings);
    let events = flattenIct5Events(analyses).filter((event) => visibleEvent(event, payload.settings));
    let zones = filterOverlappingLowerTimeframeDemandZones(flattenIct5Zones(analyses))
      .filter((zone) => visibleZone(zone, payload.settings));
    if (!payload.settings.showHistory) {
      const latestByTimeframe = new Map<string, Ict5StructureEvent>();
      for (const event of events) latestByTimeframe.set(`${event.timeframe}-${event.kind}`, event);
      events = [...latestByTimeframe.values()];
      const latestZones = new Map<string, Ict5Zone>();
      for (const zone of zones) latestZones.set(`${zone.timeframe}-${zone.direction}`, zone);
      zones = [...latestZones.values()];
    }
    if (events.length === 0 && zones.length === 0) return;

    beginPlotFrame(context, args.coords.dpr);
    context.save();
    const canvasWidth = canvas.width / Math.max(1, args.coords.dpr);
    for (const zone of zones) {
      drawZone(context, zone, args, from, to);
      if (payload.settings.showZoneLabels) {
        const text = `${zone.direction === "bullish" ? "Demand" : "Supply"} ${zone.timeframe}`;
        context.font = '600 10px system-ui, -apple-system, "Segoe UI", sans-serif';
        const startX = args.coords.logicalToX(Math.max(from, zone.startIndex)) + 5;
        const x = Math.max(4, Math.min(startX, canvasWidth - context.measureText(text).width - 4));
        const y = args.coords.priceToY(zone.high, args.scale, args.bounds) + 12;
        label(context, text, x, y, COLORS[zone.direction]);
      }
    }
    for (const event of events) {
      if (event.index < from || event.sourceIndex > to) continue;
      drawEvent(context, event, args, from, to, canvasWidth);
    }
    context.restore();
  }

  destroy(): void {
    this.canvas = null;
    this.context = null;
  }
}

const INPUTS = [
  { key: "showBOS", title: "Show BOS", type: "bool", defval: DEFAULT_ICT5_SETTINGS.showBOS, group: "Structure" },
  { key: "showCHoCH", title: "Show CHoCH", type: "bool", defval: DEFAULT_ICT5_SETTINGS.showCHoCH, group: "Structure" },
  { key: "showSupply", title: "Show Supply Zones", type: "bool", defval: DEFAULT_ICT5_SETTINGS.showSupply, group: "Supply & Demand" },
  { key: "showDemand", title: "Show Demand Zones", type: "bool", defval: DEFAULT_ICT5_SETTINGS.showDemand, group: "Supply & Demand" },
  { key: "showZoneLabels", title: "Show Zone Labels", type: "bool", defval: DEFAULT_ICT5_SETTINGS.showZoneLabels, group: "Supply & Demand" },
  { key: "showHistory", title: "Show Historical Structure", type: "bool", defval: DEFAULT_ICT5_SETTINGS.showHistory, group: "Display" },
  { key: "pivotLength", title: "Structure Sensitivity", type: "int", defval: DEFAULT_ICT5_SETTINGS.pivotLength, min: 1, max: 8, step: 1, group: "Detection" },
  { key: "maxZonesPerSide", title: "Zones Per Side", type: "int", defval: DEFAULT_ICT5_SETTINGS.maxZonesPerSide, min: 1, max: 10, step: 1, group: "Display" },
] as const;

const descriptor: NativeIndicatorDescriptor = {
  type: ICT_5_TYPE,
  title: msg("playground.ict5.title", "ICT 5 — SMC Structure"),
  shortTitle: msg("playground.ict5.shortTitle", "ICT 5 SMC"),
  paneHint: "price",
  overlay: true,
  legend: false,
  catalog: false,
  reactsToViewport: false,
  inputsSchema: () => [...INPUTS],
  defaultInputs: () => ({
    showBOS: DEFAULT_ICT5_SETTINGS.showBOS,
    showCHoCH: DEFAULT_ICT5_SETTINGS.showCHoCH,
    showSupply: DEFAULT_ICT5_SETTINGS.showSupply,
    showDemand: DEFAULT_ICT5_SETTINGS.showDemand,
    showZoneLabels: DEFAULT_ICT5_SETTINGS.showZoneLabels,
    showHistory: DEFAULT_ICT5_SETTINGS.showHistory,
    pivotLength: DEFAULT_ICT5_SETTINGS.pivotLength,
    maxZonesPerSide: DEFAULT_ICT5_SETTINGS.maxZonesPerSide,
  }),
  create: () => new Ict5Indicator(),
};

class Ict5Indicator implements NativeIndicator {
  private context: NativeIndicatorContext | null = null;
  private settings: Ict5Settings = { ...DEFAULT_ICT5_SETTINGS };

  start(context: NativeIndicatorContext, inputs: Record<string, boolean | number | string>): void {
    this.context = context;
    this.settings = settingsFromInputs(inputs);
    context.emit({});
    context.pushData({ enabled: true, settings: this.settings } satisfies Ict5Payload);
  }

  onBars(): void {
    this.context?.pushData({ enabled: true, settings: this.settings } satisfies Ict5Payload);
  }

  onViewport(): void {}

  setInputs(inputs: Record<string, boolean | number | string>): void {
    this.settings = settingsFromInputs(inputs);
    this.context?.pushData({ enabled: true, settings: this.settings } satisfies Ict5Payload);
  }

  suspend(): void {
    this.context?.pushData(undefined);
  }

  resume(): void {
    this.context?.emit({});
    this.context?.pushData({ enabled: true, settings: this.settings } satisfies Ict5Payload);
  }

  stop(): void {
    this.context?.pushData(undefined);
    this.context = null;
  }
}

export function registerIct5(): () => void {
  registerRendererLayer({ id: ICT_5_TYPE, placement: "above-data", create: () => new Ict5Layer() });
  registerNativeIndicator(descriptor);
  let registered = true;
  return () => {
    if (!registered) return;
    registered = false;
    unregisterNativeIndicator(ICT_5_TYPE);
    unregisterRendererLayer(ICT_5_TYPE);
  };
}
