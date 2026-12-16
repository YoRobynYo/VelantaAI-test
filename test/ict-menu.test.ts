import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildIctMenuItems, registerIctMenu } from "../playground/ict/menu";

const ICT_2_TYPE = "ict-2-opening-range";
const ICT_3_TYPE = "ict-3-orb-targets";
const ICT_4_TYPE = "ict-4-candle-patterns";

const menuHarness = vi.hoisted(() => ({
  action: null as unknown,
  menu: null as unknown,
}));

vi.mock("@luxalgo/vela-ui/dropdown-menu", () => ({
  DropdownMenu: class {
    items: Array<{ id: string; checked?: boolean }>;
    onSelect: (id: string) => void;

    constructor(options: {
      items: Array<{ id: string; checked?: boolean }>;
      onSelect: (id: string) => void;
    }) {
      this.items = options.items;
      this.onSelect = options.onSelect;
      menuHarness.menu = this;
    }

    setItems(items: Array<{ id: string; checked?: boolean }>): void {
      this.items = items;
    }

    open(): void {}
    destroy(): void {}
  },
}));

vi.mock("../src/plugin", () => ({
  registerWidgetAction: (action: unknown) => {
    menuHarness.action = action;
    return () => {};
  },
}));

vi.mock("../playground/ict/base", () => ({
  ICT_BASE_TYPE: "ict-base",
  registerIctBase: () => () => {},
}));
vi.mock("../playground/ict/ict-1/overlay", () => ({
  ICT_1_TYPE: "ict-1-neon-swings",
  registerIct1: () => () => {},
}));
vi.mock("../playground/ict/ict-2/overlay", () => ({
  ICT_2_TYPE: "ict-2-opening-range",
  registerIct2: () => () => {},
}));
vi.mock("../playground/ict/ict-3/overlay", () => ({
  ICT_3_TYPE: "ict-3-orb-targets",
  registerIct3: () => () => {},
}));
vi.mock("../playground/ict/ict-4/overlay", () => ({
  ICT_4_TYPE: "ict-4-candle-patterns",
  registerIct4: () => () => {},
}));

const menuItems = (active: {
  ictBaseActive: boolean;
  ict1Active: boolean;
  ict2Active: boolean;
  ict3Active: boolean;
  ict4Active: boolean;
}) => buildIctMenuItems(null, active);

describe("ICT menu state", () => {
  beforeEach(() => {
    menuHarness.action = null;
    menuHarness.menu = null;
  });

  it("places ICT 2 before ICT 3 and reflects their active states independently", () => {
    const ict2Active = menuItems({
      ictBaseActive: false,
      ict1Active: false,
      ict2Active: true,
      ict3Active: false,
      ict4Active: false,
    });
    const ict3Active = menuItems({
      ictBaseActive: false,
      ict1Active: false,
      ict2Active: false,
      ict3Active: true,
      ict4Active: false,
    });

    expect(ict2Active.findIndex((item) => item.id === ICT_2_TYPE)).toBeLessThan(
      ict2Active.findIndex((item) => item.id === ICT_3_TYPE),
    );
    expect(ict2Active.find((item) => item.id === ICT_2_TYPE)?.checked).toBe(true);
    expect(ict2Active.find((item) => item.id === ICT_3_TYPE)?.checked).toBe(false);
    expect(ict3Active.find((item) => item.id === ICT_2_TYPE)?.checked).toBe(false);
    expect(ict3Active.find((item) => item.id === ICT_3_TYPE)?.checked).toBe(true);
  });

  it("shows ICT 4 as an independent candle-pattern toggle", () => {
    const items = menuItems({
      ictBaseActive: false,
      ict1Active: false,
      ict2Active: true,
      ict3Active: true,
      ict4Active: true,
    });

    expect(items.find((item) => item.id === ICT_4_TYPE)?.checked).toBe(true);
    expect(items.find((item) => item.id === ICT_2_TYPE)?.checked).toBe(true);
    expect(items.find((item) => item.id === ICT_3_TYPE)?.checked).toBe(true);
  });

  it("activates ICT 2 and turns on its switch without changing ICT 3", () => {
    const active = new Set<string>();
    const trigger = {} as HTMLButtonElement;
    const host = {
      querySelector: () => trigger,
    } as unknown as HTMLElement;
    const ctx = {
      host,
      i18n: null,
      chart: {
        presentNativeIndicators: () => [...active],
        indicators: () => [...active].map((nativeType) => ({
          nativeType,
          remove: () => active.delete(nativeType),
        })),
      },
      addNativeIndicator: (type: string) => active.add(type),
    };

    registerIctMenu();
    const action = menuHarness.action as { run: (context: typeof ctx) => void };
    action.run(ctx);
    const menu = menuHarness.menu as {
      items: Array<{ id: string; checked?: boolean }>;
      onSelect: (id: string) => void;
    };

    menu.onSelect(ICT_2_TYPE);

    expect(active.has(ICT_2_TYPE)).toBe(true);
    expect(menu.items.find((item) => item.id === ICT_2_TYPE)?.checked).toBe(true);
    expect(menu.items.find((item) => item.id === ICT_3_TYPE)?.checked).toBe(false);
  });

  it("activates ICT 4 without changing ICT 2 or ICT 3", () => {
    const active = new Set<string>();
    const trigger = {} as HTMLButtonElement;
    const host = { querySelector: () => trigger } as unknown as HTMLElement;
    const ctx = {
      host,
      i18n: null,
      chart: {
        presentNativeIndicators: () => [...active],
        indicators: () => [...active].map((nativeType) => ({
          nativeType,
          remove: () => active.delete(nativeType),
        })),
      },
      addNativeIndicator: (type: string) => active.add(type),
    };

    registerIctMenu();
    const action = menuHarness.action as { run: (context: typeof ctx) => void };
    action.run(ctx);
    const menu = menuHarness.menu as {
      items: Array<{ id: string; checked?: boolean }>;
      onSelect: (id: string) => void;
    };

    menu.onSelect(ICT_4_TYPE);

    expect(active.has(ICT_4_TYPE)).toBe(true);
    expect(menu.items.find((item) => item.id === ICT_4_TYPE)?.checked).toBe(true);
    expect(menu.items.find((item) => item.id === ICT_2_TYPE)?.checked).toBe(false);
    expect(menu.items.find((item) => item.id === ICT_3_TYPE)?.checked).toBe(false);
  });
});
