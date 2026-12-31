import type { SerializedDrawing } from '../src/core/drawings/Drawing';

export const POSITION_PLAN_PREFIX = 'PAPER POSITION PLAN · ';

export function positionPlanLabel(symbol: string): string {
    return `${POSITION_PLAN_PREFIX}${symbol}`;
}

/** Match only the ticket's own position preview, never an ordinary position drawing. */
export function isPositionPlanDrawing(drawing: SerializedDrawing, symbol?: string): boolean {
    const label = drawing.text?.value ?? '';
    const props = drawing.props ?? {};
    const owned = drawing.type === 'position'
        && label.startsWith(POSITION_PLAN_PREFIX)
        && props.dragHandlesOnly === true
        && props.showProgress === false
        && props.showText === false;
    return owned && (symbol === undefined || label === positionPlanLabel(symbol));
}

export function findPositionPlanDrawing(
    items: ReadonlyArray<SerializedDrawing>,
    symbol: string,
    preferredId?: string | null,
): SerializedDrawing | undefined {
    const matches = items.filter((drawing) => isPositionPlanDrawing(drawing, symbol));
    return matches.find((drawing) => drawing.id === preferredId) ?? matches[0];
}

/** Return extra ticket-owned previews to remove, preserving one per symbol. */
export function duplicatePositionPlanIds(
    items: ReadonlyArray<SerializedDrawing>,
    preferredId?: string | null,
): string[] {
    const bySymbol = new Map<string, SerializedDrawing[]>();
    for (const drawing of items) {
        if (!isPositionPlanDrawing(drawing)) continue;
        const symbol = drawing.text!.value!.slice(POSITION_PLAN_PREFIX.length);
        const group = bySymbol.get(symbol) ?? [];
        group.push(drawing);
        bySymbol.set(symbol, group);
    }
    const duplicateIds: string[] = [];
    for (const group of bySymbol.values()) {
        const keep = group.find((drawing) => drawing.id === preferredId) ?? group[0];
        for (const drawing of group) if (drawing !== keep) duplicateIds.push(drawing.id);
    }
    return duplicateIds;
}

/** A user-erased preview stays dismissed only for that chart and symbol. */
export class PositionPlanDismissals {
    private readonly byChart = new WeakMap<object, Set<string>>();

    has(chart: object, symbol: string): boolean {
        return this.byChart.get(chart)?.has(symbol) ?? false;
    }

    dismiss(chart: object, symbol: string): void {
        const symbols = this.byChart.get(chart) ?? new Set<string>();
        symbols.add(symbol);
        this.byChart.set(chart, symbols);
    }

    restore(chart: object, symbol: string): void {
        this.byChart.get(chart)?.delete(symbol);
    }
}
