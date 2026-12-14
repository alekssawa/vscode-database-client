export type ViewType = "default" | "json" | "reverse";
export type FontFamily = "ui" | "editor" | "monospace";
export type TextAlign = "auto" | "left" | "center" | "right";
export type BorderStyle = "none" | "horizontal" | "vertical" | "all";

/** Display settings of the grid ("eye" panel), stored by the extension and shared by all result panels. */
export interface GridSettings {
    viewType: ViewType;
    rowNumbers: boolean;
    /** checkbox column; without it rows are selected by clicking */
    controllerColumn: boolean;
    rowHeight: number;
    showTypes: boolean;
    draggableColumns: boolean;
    showCostTime: boolean;
    /** fetch the total row count when a page is full */
    autoCount: boolean;
    /** null = follow VS Code (13px) */
    fontSize: number | null;
    fontFamily: FontFamily;
    textAlign: TextAlign;
    border: BorderStyle;
    /** hidden columns per table */
    hiddenColumns: Record<string, string[]>;
}

export const DEFAULT_SETTINGS: GridSettings = {
    viewType: "default",
    rowNumbers: false,
    controllerColumn: true,
    rowHeight: 30,
    showTypes: true,
    draggableColumns: true,
    showCostTime: true,
    autoCount: true,
    fontSize: null,
    fontFamily: "ui",
    textAlign: "auto",
    border: "horizontal",
    hiddenColumns: {},
};

export const FONT_SIZE_MIN = 10;
export const FONT_SIZE_MAX = 20;
export const ROW_HEIGHT_MIN = 20;
export const ROW_HEIGHT_MAX = 60;
export const PAGE_SIZES = [50, 100, 200, 500, 1000];
const DEFAULT_FONT_SIZE = 13;

const oneOf = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(value as T) ? (value as T) : fallback);
const bool = (value: unknown, fallback: boolean) => (typeof value === "boolean" ? value : fallback);
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(value)));

export function normalizeSettings(value: unknown): GridSettings {
    const raw = (value && typeof value === "object" ? value : {}) as Record<string, any>;
    const d = DEFAULT_SETTINGS;
    const fontSize = Number(raw.fontSize);
    const rowHeight = Number(raw.rowHeight);
    const hidden: Record<string, string[]> = {};
    if (raw.hiddenColumns && typeof raw.hiddenColumns === "object") {
        for (const [table, columns] of Object.entries(raw.hiddenColumns)) {
            if (Array.isArray(columns)) hidden[table] = columns.filter((c): c is string => typeof c === "string");
        }
    }
    return {
        viewType: oneOf(raw.viewType, ["default", "json", "reverse"] as const, d.viewType),
        rowNumbers: bool(raw.rowNumbers, d.rowNumbers),
        controllerColumn: bool(raw.controllerColumn, d.controllerColumn),
        rowHeight: Number.isFinite(rowHeight) && rowHeight > 0 ? clamp(rowHeight, ROW_HEIGHT_MIN, ROW_HEIGHT_MAX) : d.rowHeight,
        showTypes: bool(raw.showTypes, d.showTypes),
        draggableColumns: bool(raw.draggableColumns, d.draggableColumns),
        showCostTime: bool(raw.showCostTime, d.showCostTime),
        autoCount: bool(raw.autoCount, d.autoCount),
        fontSize: raw.fontSize == null || !Number.isFinite(fontSize) ? null : clamp(fontSize, FONT_SIZE_MIN, FONT_SIZE_MAX),
        fontFamily: oneOf(raw.fontFamily, ["ui", "editor", "monospace"] as const, d.fontFamily),
        textAlign: oneOf(raw.textAlign, ["auto", "left", "center", "right"] as const, d.textAlign),
        border: oneOf(raw.border, ["none", "horizontal", "vertical", "all"] as const, d.border),
        hiddenColumns: hidden,
    };
}

export const fontSizeOf = (s: GridSettings) => s.fontSize ?? DEFAULT_FONT_SIZE;

export const headerHeightOf = (s: GridSettings) => Math.max(s.rowHeight, s.showTypes ? Math.round(fontSizeOf(s) * 2.5 + 14) : s.rowHeight + 6);

/** column widths were computed for 13px text */
export const widthScaleOf = (s: GridSettings) => fontSizeOf(s) / DEFAULT_FONT_SIZE;

export const fontFamilyCss = (family: FontFamily) =>
    family === "editor" ? "var(--vscode-editor-font-family, monospace)"
        : family === "monospace" ? "ui-monospace, 'Cascadia Code', 'JetBrains Mono', Consolas, 'DejaVu Sans Mono', monospace"
            : "var(--vscode-font-family)";
