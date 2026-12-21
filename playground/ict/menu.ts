import { DropdownMenu, type MenuItemDescriptor } from "@luxalgo/vela-ui/dropdown-menu";
import { msg } from "../../src/core/i18n/message";
import { textOf } from "../../src/core/i18n/text";
import { registerWidgetAction } from "../../src/plugin";
import { registerIctBase, ICT_BASE_TYPE } from "./base";
import { registerIct1, ICT_1_TYPE } from "./ict-1/overlay";
import { registerIct3, ICT_3_TYPE } from "./ict-3/overlay";
import { registerIct2, ICT_2_TYPE } from "./ict-2/overlay";
import { registerIct4, ICT_4_TYPE } from "./ict-4/overlay";
import { registerIct5, ICT_5_TYPE } from "./ict-5/overlay";

export const buildIctMenuItems = (
  i18n: Parameters<typeof textOf>[0],
  active: {
    ictBaseActive: boolean;
    ict1Active: boolean;
    ict2Active: boolean;
    ict3Active: boolean;
    ict4Active: boolean;
    ict5Active: boolean;
  },
): MenuItemDescriptor[] => {
  const { ictBaseActive, ict1Active, ict2Active, ict3Active, ict4Active, ict5Active } = active;
  return [
    {
      id: ICT_BASE_TYPE,
      label: textOf(i18n, msg("playground.ictMenu.base", "ICT Base")),
      toggle: true,
      checked: ictBaseActive,
    },
    {
      id: ICT_1_TYPE,
      label: textOf(i18n, msg("playground.ictMenu.ict1", "ICT 1 — Neon Swings")),
      toggle: true,
      checked: ict1Active,
    },
    {
      id: ICT_2_TYPE,
      label: textOf(i18n, msg("playground.ictMenu.ict2", "ICT 2 — Opening Range Trial")),
      toggle: true,
      checked: ict2Active,
    },
    {
      id: ICT_3_TYPE,
      label: textOf(i18n, msg("playground.ictMenu.ict3", "ICT 3 — ORB & Targets")),
      toggle: true,
      checked: ict3Active,
    },
    {
      id: ICT_4_TYPE,
      label: textOf(i18n, msg("playground.ictMenu.ict4", "ICT 4 — Candle Patterns")),
      toggle: true,
      checked: ict4Active,
    },
    {
      id: ICT_5_TYPE,
      label: textOf(i18n, msg("playground.ictMenu.ict5", "ICT 5 — SMC Structure")),
      toggle: true,
      checked: ict5Active,
    },
  ];
};

export function registerIctMenu(): () => void {
  const unregisterIctBase = registerIctBase();
  const unregisterIct3 = registerIct3();
  const unregisterIct1 = registerIct1();
  const unregisterIct2 = registerIct2();
  const unregisterIct4 = registerIct4();
  const unregisterIct5 = registerIct5();
  const menus = new Map<HTMLButtonElement, DropdownMenu>();
  const unregisterAction = registerWidgetAction({
    id: "velanta.ict-menu",
    target: "topbar",
    align: "left",
    order: 10,
    label: msg("playground.ictMenu.label", "ICT"),
    run(ctx) {
      const trigger = ctx.host.querySelector<HTMLButtonElement>(
        '[data-action-id="velanta.ict-menu"]',
      );
      if (!trigger) return;

      let menu = menus.get(trigger);
      const isIct1Active = (): boolean =>
        ctx.chart.presentNativeIndicators().includes(ICT_1_TYPE);
      const isIct3Active = (): boolean =>
        ctx.chart.presentNativeIndicators().includes(ICT_3_TYPE);
      const isIct2Active = (): boolean =>
        ctx.chart.presentNativeIndicators().includes(ICT_2_TYPE);
      const isIct4Active = (): boolean =>
        ctx.chart.presentNativeIndicators().includes(ICT_4_TYPE);
      const isIct5Active = (): boolean =>
        ctx.chart.presentNativeIndicators().includes(ICT_5_TYPE);
      const isIctBaseActive = (): boolean =>
        ctx.chart.presentNativeIndicators().includes(ICT_BASE_TYPE);
      const menuItems = (): MenuItemDescriptor[] =>
        buildIctMenuItems(ctx.i18n, {
          ictBaseActive: isIctBaseActive(),
          ict1Active: isIct1Active(),
          ict2Active: isIct2Active(),
          ict3Active: isIct3Active(),
          ict4Active: isIct4Active(),
          ict5Active: isIct5Active(),
        });

      const toggleIctBase = (): void => {
        if (isIctBaseActive()) {
          ctx.chart
            .indicators()
            .find((indicator) => indicator.nativeType === ICT_BASE_TYPE)
            ?.remove();
        } else {
          ctx.addNativeIndicator(ICT_BASE_TYPE);
        }
        menu?.setItems(menuItems());
      };

      const toggleIct3 = (): void => {
        if (isIct3Active()) {
          ctx.chart.indicators().find((indicator) => indicator.nativeType === ICT_3_TYPE)?.remove();
        } else {
          ctx.addNativeIndicator(ICT_3_TYPE);
        }
        menu?.setItems(menuItems());
      };

      const toggleIct2 = (): void => {
        if (isIct2Active()) {
          ctx.chart
            .indicators()
            .find((indicator) => indicator.nativeType === ICT_2_TYPE)
            ?.remove();
        } else {
          ctx.addNativeIndicator(ICT_2_TYPE);
        }
        menu?.setItems(menuItems());
      };

      const toggleIct1 = (): void => {
        if (isIct1Active()) {
          ctx.chart
            .indicators()
            .find((indicator) => indicator.nativeType === ICT_1_TYPE)
            ?.remove();
        } else {
          ctx.addNativeIndicator(ICT_1_TYPE);
        }
        menu?.setItems(menuItems());
      };

      const toggleIct4 = (): void => {
        if (isIct4Active()) {
          ctx.chart.indicators().find((indicator) => indicator.nativeType === ICT_4_TYPE)?.remove();
        } else {
          ctx.addNativeIndicator(ICT_4_TYPE);
        }
        menu?.setItems(menuItems());
      };

      const toggleIct5 = (): void => {
        if (isIct5Active()) {
          ctx.chart.indicators().find((indicator) => indicator.nativeType === ICT_5_TYPE)?.remove();
        } else {
          ctx.addNativeIndicator(ICT_5_TYPE);
        }
        menu?.setItems(menuItems());
      };

      if (!menu) {
        menu = new DropdownMenu({
          trigger,
          host: ctx.host,
          i18n: ctx.i18n,
          items: menuItems(),
          onSelect: (id) => {
            if (id === ICT_BASE_TYPE) toggleIctBase();
            if (id === ICT_3_TYPE) toggleIct3();
            if (id === ICT_1_TYPE) toggleIct1();
            if (id === ICT_2_TYPE) toggleIct2();
            if (id === ICT_4_TYPE) toggleIct4();
            if (id === ICT_5_TYPE) toggleIct5();
          },
        });
        menus.set(trigger, menu);
      } else {
        menu.setItems(menuItems());
      }
      menu.open();
    },
  });

  let registered = true;
  return () => {
    if (!registered) return;
    registered = false;
    unregisterAction();
    unregisterIctBase();
    unregisterIct3();
    unregisterIct1();
    unregisterIct2();
    unregisterIct4();
    unregisterIct5();
    for (const menu of menus.values()) menu.destroy();
    menus.clear();
  };
}
