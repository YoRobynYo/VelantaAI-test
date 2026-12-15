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
import { calculateIct2, type Ict2Range, type Ict2Event } from "./opening-range";

export const ICT_2_TYPE = "ict-2-opening-range";

interface Ict2Payload {
  enabled: true;
  ranges: Ict2Range[];
}

const colors = {
  rangeHigh: "#22c55e",
  rangeLow: "#ef4444",
  prepare: "#f59e0b",
  bullish: "#22c55e",
  bearish: "#ef4444",
  neutral: "#f59e0b",
};

function eventColor(event: Ict2Event): string {
  if (event.side === "bullish") return colors.bullish;
  if (event.side === "bearish") return colors.bearish;
  return colors.neutral;
}

function eventLabel(kind: Ict2Event["kind"]): string {
  if (kind === "P") return "PREP";
  if (kind === "B") return "BRK";
  if (kind === "R") return "RETEST";
  return "CONF";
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
    const ranges = payload.ranges.filter((range) =>
      range.endIndex >= from && range.startIndex <= to,
    );
    if (ranges.length === 0) return;

    beginPlotFrame(context, args.coords.dpr);
    context.save();
    context.font = '700 10px system-ui, -apple-system, "Segoe UI", sans-serif';
    context.textAlign = "center";
    context.textBaseline = "middle";

    for (const range of ranges) {
      const start = Math.max(from, range.startIndex);
      const end = Math.min(to, range.endIndex + 20);
      const x1 = args.coords.logicalToX(start);
      const x2 = args.coords.logicalToX(end);
      const highY = args.coords.priceToY(range.high, args.scale, args.bounds);
      const lowY = args.coords.priceToY(range.low, args.scale, args.bounds);

      context.setLineDash([4, 4]);
      context.lineWidth = 1;
      context.strokeStyle = colors.rangeHigh;
      context.beginPath();
      context.moveTo(x1, highY);
      context.lineTo(x2, highY);
      context.stroke();
      context.strokeStyle = colors.rangeLow;
      context.beginPath();
      context.moveTo(x1, lowY);
      context.lineTo(x2, lowY);
      context.stroke();
      context.setLineDash([]);

      const prepBar = args.bars[range.preparationIndex];
      if (prepBar && range.preparationIndex >= from && range.preparationIndex <= to) {
        const x = args.coords.logicalToX(range.preparationIndex);
        context.strokeStyle = colors.prepare;
        context.setLineDash([2, 3]);
        context.beginPath();
        context.moveTo(x, args.bounds.top);
        context.lineTo(x, args.bounds.top + args.bounds.height);
        context.stroke();
        context.setLineDash([]);
        drawMarker(context, "PREP", x, Math.max(args.bounds.top + 12, args.coords.priceToY(prepBar.high, args.scale, args.bounds) - 18), colors.prepare);
      }

      const laneLastX = new Map<string, number[]>();
      for (const event of range.events) {
        if (event.index < from || event.index > to) continue;
        const x = args.coords.logicalToX(event.index);
        const y = args.coords.priceToY(event.price, args.scale, args.bounds);
        const lane = event.side === "bearish" ? "below" : "above";
        const lanes = laneLastX.get(lane) ?? [];
        let offset = event.side === "bearish" ? 18 : -18;
        let laneIndex = 0;
        while (laneIndex < lanes.length && Math.abs(x - lanes[laneIndex]) < 38) {
          laneIndex += 1;
        }
        lanes[laneIndex] = x;
        laneLastX.set(lane, lanes);
        offset += (event.side === "bearish" ? 1 : -1) * laneIndex * 14;
        drawMarker(context, eventLabel(event.kind), x, y + offset, eventColor(event));
      }
    }
    context.restore();
  }

  destroy(): void {
    this.canvas = null;
    this.context = null;
  }
}

function drawMarker(
  context: CanvasRenderingContext2D,
  label: string,
  x: number,
  y: number,
  color: string,
): void {
  context.fillStyle = "rgba(8, 12, 18, 0.9)";
  context.strokeStyle = color;
  context.lineWidth = 1;
  const width = Math.max(28, context.measureText(label).width + 12);
  context.beginPath();
  context.roundRect(x - width / 2, y - 8, width, 16, 3);
  context.fill();
  context.stroke();
  context.fillStyle = color;
  context.fillText(label, x, y + 0.5);
}

class Ict2Indicator implements NativeIndicator {
  private context: NativeIndicatorContext | null = null;

  start(context: NativeIndicatorContext): void {
    this.context = context;
    this.refresh();
  }

  onBars(): void {
    this.refresh();
  }

  onViewport(): void {}
  setInputs(): void {}

  private refresh(): void {
    if (!this.context) return;
    this.context.emit({});
    this.context.pushData({ enabled: true, ranges: calculateIct2(this.context.bars()) } satisfies Ict2Payload);
  }

  suspend(): void {
    this.context?.pushData(undefined);
  }

  resume(): void {
    this.refresh();
  }

  stop(): void {
    this.context?.pushData(undefined);
    this.context = null;
  }
}

const descriptor: NativeIndicatorDescriptor = {
  type: ICT_2_TYPE,
  title: msg("playground.ict2.title", "ICT 2 — Opening Range Trial"),
  paneHint: "price",
  overlay: true,
  legend: false,
  catalog: false,
  inputsSchema: () => [],
  defaultInputs: () => ({}),
  create: () => new Ict2Indicator(),
};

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
