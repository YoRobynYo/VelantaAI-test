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
} from "../../src/plugin";
import { msg } from "../../src/core/i18n/message";
import { beginPlotFrame } from "../../src/renderers/native/core/plotDirection";

export const ICT_BASE_TYPE = "ict-base-layer";

interface IctBasePayload {
  enabled: true;
}

class IctBaseLayer implements RendererLayerInstance {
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

    const payload = args.data as IctBasePayload | undefined;
    if (payload?.enabled !== true || args.bars.length === 0) return;

    const visible = args.coords.visibleLogicalRange();
    if (visible.to < visible.from) return;
    const index = Math.min(Math.floor(visible.to), args.bars.length - 1);
    const bar = args.bars[index];
    if (!bar) return;

    beginPlotFrame(context, args.coords.dpr);
    const label = "ICT BASE";
    const x = args.coords.logicalToX(index);
    const highY = args.coords.priceToY(bar.high, args.scale, args.bounds);
    const boxHeight = 20;

    context.save();
    context.font = '600 11px system-ui, -apple-system, "Segoe UI", sans-serif';
    context.textAlign = "left";
    context.textBaseline = "middle";

    const boxWidth = Math.ceil(context.measureText(label).width + 14);
    const left = x - boxWidth - 8;
    const top = Math.max(args.bounds.top + 2, highY - boxHeight - 6);

    context.fillStyle = "rgba(8, 18, 14, 0.94)";
    context.strokeStyle = "#10b981";
    context.lineWidth = 1;
    context.fillRect(left, top, boxWidth, boxHeight);
    context.strokeRect(left, top, boxWidth, boxHeight);
    context.fillStyle = "#10b981";
    context.fillText(label, left + 7, top + boxHeight / 2);
    context.restore();
  }

  destroy(): void {
    this.canvas = null;
    this.context = null;
  }
}

class IctBaseIndicator implements NativeIndicator {
  private context: NativeIndicatorContext | null = null;

  start(context: NativeIndicatorContext): void {
    this.context = context;
    context.emit({});
    context.pushData({ enabled: true } satisfies IctBasePayload);
  }

  onBars(): void {}

  onViewport(): void {}

  setInputs(): void {}

  suspend(): void {
    this.context?.pushData(undefined);
  }

  resume(): void {
    this.context?.emit({});
    this.context?.pushData({ enabled: true } satisfies IctBasePayload);
  }

  stop(): void {
    this.context?.pushData(undefined);
    this.context = null;
  }
}

const descriptor: NativeIndicatorDescriptor = {
  type: ICT_BASE_TYPE,
  title: msg("playground.ictBase.title", "ICT Base"),
  paneHint: "price",
  overlay: true,
  legend: false,
  catalog: false,
  inputsSchema: () => [],
  defaultInputs: () => ({}),
  create: () => new IctBaseIndicator(),
};

export function registerIctBase(): () => void {
  registerRendererLayer({
    id: ICT_BASE_TYPE,
    placement: "above-data",
    create: () => new IctBaseLayer(),
  });
  registerNativeIndicator(descriptor);

  let registered = true;
  return () => {
    if (!registered) return;
    registered = false;
    unregisterNativeIndicator(ICT_BASE_TYPE);
    unregisterRendererLayer(ICT_BASE_TYPE);
  };
}
