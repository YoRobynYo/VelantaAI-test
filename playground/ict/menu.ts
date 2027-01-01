import { DropdownMenu, type MenuItemDescriptor } from '@luxalgo/vela-ui/dropdown-menu';
import { msg, registerWidgetAction } from '../../src/plugin';
import { textOf } from '../../src/core/i18n/text';
import type { WidgetContext } from '../../src/widget/contributions';
import { timeframeMs } from '../../src/widget/timeframe';
import { ICT_LAYER_TYPES, type IctLayerType } from './layers';

const ICT2_INTERVALS = new Set([5 * 60_000, 15 * 60_000, 30 * 60_000, 60 * 60_000]);
const ICT3_INTERVALS = new Set([5 * 60_000, 15 * 60_000, 60 * 60_000]);
const ACTION_ID = 'playground.ict.layers';

interface MenuState {
    menu: DropdownMenu;
    open: boolean;
}

function isEnabled(ctx: WidgetContext, type: IctLayerType): boolean {
    return ctx.chart.presentNativeIndicators().includes(type);
}

function supportedForTimeframe(ctx: WidgetContext, type: IctLayerType): boolean {
    const interval = timeframeMs(ctx.timeframe);
    if (type === ICT_LAYER_TYPES.ict2) return ICT2_INTERVALS.has(interval);
    if (type === ICT_LAYER_TYPES.ict3) return ICT3_INTERVALS.has(interval);
    return true;
}

function menuItems(ctx: WidgetContext): MenuItemDescriptor[] {
    const rows: Array<{ type: IctLayerType; label: string; restricted?: boolean }> = [
        { type: ICT_LAYER_TYPES.base, label: 'ICT Base' },
        { type: ICT_LAYER_TYPES.ict1, label: 'ICT 1 — Neon Swings' },
        { type: ICT_LAYER_TYPES.ict2, label: 'ICT 2 — Previous-Day Break & Retest', restricted: true },
        { type: ICT_LAYER_TYPES.ict3, label: 'ICT 3 — Automatic Trendlines', restricted: true },
        { type: ICT_LAYER_TYPES.ict4, label: 'ICT 4 — Candle Names' },
        { type: ICT_LAYER_TYPES.ict5, label: 'ICT 5 — BOS/CHoCH & Supply/Demand' },
        { type: ICT_LAYER_TYPES.ict6, label: 'ICT 6 — Fair Value Gaps' },
        { type: ICT_LAYER_TYPES.ict7, label: 'ICT 7 — Possible Routes (Test)' },
        { type: ICT_LAYER_TYPES.ict8, label: 'ICT 8 — CHoCH Confirmation' },
    ];
    return rows.map(({ type, label, restricted }) => {
        const checked = isEnabled(ctx, type);
        const unavailable = Boolean(restricted && !supportedForTimeframe(ctx, type) && !checked);
        const title = unavailable
            ? type === ICT_LAYER_TYPES.ict2
                ? textOf(ctx.i18n, msg('playground.ict.layers.ict2TimeframeHint', 'Available on 5-minute, 15-minute, 30-minute, and 1-hour charts.'))
                : textOf(ctx.i18n, msg('playground.ict.layers.ict3TimeframeHint', 'Available on 5-minute, 15-minute, and 1-hour charts.'))
            : undefined;
        return {
            id: type,
            label: textOf(ctx.i18n, msg(`playground.ict.layers.${type}`, label)),
            toggle: true,
            checked,
            ...(unavailable ? { disabled: true, title } : {}),
        };
    });
}

function toggleLayer(ctx: WidgetContext, type: IctLayerType): void {
    if (isEnabled(ctx, type)) {
        ctx.chart.indicators().find((indicator) => indicator.nativeType === type)?.remove();
        return;
    }
    ctx.addNativeIndicator(type);
}

export function registerIctMenu(): () => void {
    const menus = new Map<HTMLButtonElement, MenuState>();
    const unregisterAction = registerWidgetAction({
        id: ACTION_ID,
        target: 'topbar',
        align: 'left',
        order: 10,
        label: msg('playground.ict.layers.button', 'ICT Layers'),
        run(ctx) {
            const trigger = ctx.host.querySelector<HTMLButtonElement>(`[data-action-id="${ACTION_ID}"]`);
            if (!trigger) return;
            const existing = menus.get(trigger);
            if (existing?.open) {
                existing.menu.close();
                existing.open = false;
                return;
            }
            existing?.menu.destroy();
            const state: MenuState = { menu: null as unknown as DropdownMenu, open: false };
            state.menu = new DropdownMenu({
                trigger,
                host: ctx.host,
                i18n: ctx.i18n,
                items: menuItems(ctx),
                onOpenChange: (open) => { state.open = open; },
                onSelect: (id) => {
                    if (!Object.values(ICT_LAYER_TYPES).includes(id as IctLayerType)) return;
                    toggleLayer(ctx, id as IctLayerType);
                    state.menu.setItems(menuItems(ctx));
                },
            });
            menus.set(trigger, state);
            state.menu.open();
        },
    });

    return () => {
        unregisterAction();
        for (const { menu } of menus.values()) menu.destroy();
        menus.clear();
    };
}
