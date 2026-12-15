import { afterEach, describe, expect, it } from 'vitest';
import {
  getNativeIndicator,
  rendererLayers,
  type NativeIndicatorContext,
  type RendererLayerArgs,
} from '../src/plugin';
import { ICT_BASE_TYPE, registerIctBase } from '../playground/ict/base';

describe('ICT Base playground overlay', () => {
  let unregister: (() => void) | undefined;

  afterEach(() => {
    unregister?.();
    unregister = undefined;
  });

  it('registers a legendless native indicator and clears its layer data across lifecycle changes', () => {
    unregister = registerIctBase();
    const descriptor = getNativeIndicator(ICT_BASE_TYPE);
    expect(descriptor).toBeDefined();
    expect(descriptor?.title).toBe('ICT Base');
    expect(descriptor?.legend).toBe(false);
    expect(descriptor?.catalog).toBe(false);
    expect(rendererLayers().some((layer) => layer.id === ICT_BASE_TYPE)).toBe(true);

    const pushed: unknown[] = [];
    let emits = 0;
    const context = {
      emit: () => { emits += 1; },
      pushData: (data: unknown) => { pushed.push(data); },
    } as unknown as NativeIndicatorContext;
    const indicator = descriptor!.create();

    indicator.start(context, {});
    expect(emits).toBe(1);
    expect(pushed).toEqual([{ enabled: true }]);

    indicator.suspend();
    expect(pushed[pushed.length - 1]).toBeUndefined();
    indicator.resume();
    expect(emits).toBe(2);
    expect(pushed[pushed.length - 1]).toEqual({ enabled: true });
    indicator.stop();
    expect(pushed[pushed.length - 1]).toBeUndefined();
  });

  it('paints the ICT BASE plate above the latest visible candle high', () => {
    unregister = registerIctBase();
    const layer = rendererLayers().find((item) => item.id === ICT_BASE_TYPE)?.create();
    expect(layer).toBeDefined();

    const calls: Array<{ name: string; args: unknown[] }> = [];
    const record = (name: string) => (...args: unknown[]): void => { calls.push({ name, args }); };
    const context = {
      setTransform: record('setTransform'),
      clearRect: record('clearRect'),
      save: record('save'),
      restore: record('restore'),
      measureText: () => ({ width: 60 }),
      fillRect: record('fillRect'),
      strokeRect: record('strokeRect'),
      fillText: record('fillText'),
    } as unknown as CanvasRenderingContext2D;
    const canvas = {
      width: 400,
      height: 200,
      getContext: () => context,
    } as unknown as HTMLCanvasElement;
    layer!.mount(canvas);
    layer!.render({
      data: { enabled: true },
      bars: [{ time: 0, open: 1, high: 2, low: 0, close: 1, volume: 1 }],
      coords: {
        visibleLogicalRange: () => ({ from: 0, to: 0 }),
        logicalToX: () => 200,
        priceToY: () => 70,
        dpr: 1,
      },
      scale: { min: 0, max: 2 },
      bounds: { top: 0, height: 100 },
    } as unknown as RendererLayerArgs);

    expect(calls.find((call) => call.name === 'fillRect')?.args).toEqual([118, 44, 74, 20]);
    expect(calls.find((call) => call.name === 'fillText')?.args).toEqual(['ICT BASE', 125, 54]);
    layer!.destroy?.();
  });
});
