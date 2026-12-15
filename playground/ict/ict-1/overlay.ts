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

export const ICT_1_TYPE = "ict-1-neon-swings";
export const ICT1_NEON = "#39ff14";

import { findConfirmedSwings, type IctCandle, type SwingSettings } from "./swings";


class Ict1Layer implements RendererLayerInstance {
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

    const payload = args.data as Ict1Payload | undefined;
    if (payload?.enabled !== true || args.bars.length === 0) return;

    const visible = args.coords.visibleLogicalRange();
    if (visible.to < visible.from) return;

    const from = Math.max(0, Math.floor(visible.from));
    const to = Math.min(args.bars.length - 1, Math.ceil(visible.to));
    const points = findConfirmedSwings(args.bars);
    const visiblePoints = points.filter((point) => point.index >= from - 1 && point.index <= to + 1);
    if (visiblePoints.length === 0) return;

    beginPlotFrame(context, args.coords.dpr);
    context.save();
    context.beginPath();
    for (const [index, point] of visiblePoints.entries()) {
      const x = args.coords.logicalToX(point.index);
      const y = args.coords.priceToY(point.price, args.scale, args.bounds);
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    }
    context.lineJoin = "round";
    context.lineCap = "round";
    context.strokeStyle = ICT1_NEON;
    context.shadowColor = ICT1_NEON;
    context.shadowBlur = 6;
    context.lineWidth = 1;
    context.stroke();
    context.shadowBlur = 0;
    context.lineWidth = 1.5;
    context.stroke();

    context.font = '700 12px system-ui, -apple-system, "Segoe UI", sans-serif';
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillStyle = ICT1_NEON;
    context.shadowColor = ICT1_NEON;
    context.shadowBlur = 8;
    for (const point of points) {
      if (point.index < from || point.index > to) continue;
      const x = args.coords.logicalToX(point.index);
      const y = args.coords.priceToY(point.price, args.scale, args.bounds)
        + (point.kind === "high" ? -15 : 15);
      context.fillText(point.label, x, y);
    }
    context.restore();
  }

  destroy(): void {
    this.canvas = null;
    this.context = null;
  }
}

class Ict1Indicator implements NativeIndicator {
  private context: NativeIndicatorContext | null = null;

  start(context: NativeIndicatorContext): void {
    this.context = context;
    context.emit({});
    context.pushData({ enabled: true } satisfies Ict1Payload);
  }

  onBars(): void {}
  onViewport(): void {}
  setInputs(): void {}

  suspend(): void {
    this.context?.pushData(undefined);
  }

  resume(): void {
    this.context?.emit({});
    this.context?.pushData({ enabled: true } satisfies Ict1Payload);
  }

  stop(): void {
    this.context?.pushData(undefined);
    this.context = null;
  }
}

const descriptor: NativeIndicatorDescriptor = {
  type: ICT_1_TYPE,
  title: msg("playground.ict1.title", "ICT 1 — Neon Swings"),
  paneHint: "price",
  overlay: true,
  legend: false,
  catalog: false,
  inputsSchema: () => [],
  defaultInputs: () => ({}),
  create: () => new Ict1Indicator(),
};

export function registerIct1(): () => void {
  registerRendererLayer({
    id: ICT_1_TYPE,
    placement: "above-data",
    create: () => new Ict1Layer(),
  });
  registerNativeIndicator(descriptor);

  let registered = true;
  return () => {
    if (!registered) return;
    registered = false;
    unregisterNativeIndicator(ICT_1_TYPE);
    unregisterRendererLayer(ICT_1_TYPE);
  };
}
