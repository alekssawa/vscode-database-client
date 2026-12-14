import { useEffect, useRef, useState, type ReactNode } from "react";
import {
    DEFAULT_SETTINGS, FONT_SIZE_MAX, FONT_SIZE_MIN, PAGE_SIZES, ROW_HEIGHT_MAX, ROW_HEIGHT_MIN,
    type BorderStyle, type FontFamily, type GridSettings, type TextAlign, type ViewType,
} from "../settings";

interface Props {
    anchor: DOMRect;
    settings: GridSettings;
    pageSize: number;
    /** columns of the current result, for "Column Config" */
    columns: string[];
    hiddenColumns: string[];
    onChange: (settings: GridSettings) => void;
    onHiddenColumns: (hidden: string[]) => void;
    onPageSize: (pageSize: number) => void;
    onClose: () => void;
}

function Segmented<T extends string>(props: { value: T; options: [T, string][]; onChange: (value: T) => void }) {
    return (
        <div className="segmented">
            {props.options.map(([value, label]) => (
                <button key={value} className={props.value === value ? "active" : ""} onClick={() => props.onChange(value)}>{label}</button>
            ))}
        </div>
    );
}

function Switch(props: { checked: boolean; onChange: (checked: boolean) => void; title?: string }) {
    return (
        <button role="switch" aria-checked={props.checked} title={props.title} className={`switch ${props.checked ? "on" : ""}`} onClick={() => props.onChange(!props.checked)}>
            <span className="switch-knob" />
        </button>
    );
}

function Stepper(props: { value: string; onMinus: () => void; onPlus: () => void; minusDisabled?: boolean; plusDisabled?: boolean }) {
    return (
        <div className="stepper">
            <button className="icon-button" onClick={props.onMinus} disabled={props.minusDisabled}><i className="codicon codicon-remove" /></button>
            <span className="stepper-value">{props.value}</span>
            <button className="icon-button" onClick={props.onPlus} disabled={props.plusDisabled}><i className="codicon codicon-add" /></button>
        </div>
    );
}

function Row(props: { label: string; hint?: string; children: ReactNode }) {
    return (
        <div className="setting">
            <span title={props.hint}>{props.label}</span>
            {props.children}
        </div>
    );
}

/** "Eye" panel: how the result is displayed. Changes apply immediately and are remembered. */
export function ViewSettingsPopover(p: Props) {
    const ref = useRef<HTMLDivElement>(null);
    const [columnConfig, setColumnConfig] = useState(false);
    const s = p.settings;
    const set = <K extends keyof GridSettings>(key: K, value: GridSettings[K]) => p.onChange({ ...s, [key]: value });

    useEffect(() => {
        const onDown = (event: MouseEvent) => {
            const target = event.target as Element;
            // the eye button toggles the popover itself
            if (target.closest?.("[data-view-settings-toggle]")) return;
            if (ref.current && !ref.current.contains(target)) p.onClose();
        };
        const onKey = (event: KeyboardEvent) => event.key === "Escape" && p.onClose();
        // registered on the next tick so the click that opened the popover does not close it
        const timer = setTimeout(() => document.addEventListener("mousedown", onDown));
        document.addEventListener("keydown", onKey);
        return () => {
            clearTimeout(timer);
            document.removeEventListener("mousedown", onDown);
            document.removeEventListener("keydown", onKey);
        };
    }, [p.onClose]);

    const left = Math.max(8, Math.min(p.anchor.left, window.innerWidth - 372));
    const fontSize = s.fontSize ?? 13;
    const hidden = new Set(p.hiddenColumns);

    return (
        <div ref={ref} className="popover settings-popover" style={{ top: p.anchor.bottom + 4, left, maxHeight: window.innerHeight - p.anchor.bottom - 16 }}>
            <div className="settings-head">
                <span className="settings-head-label">View Type</span>
                <Segmented<ViewType> value={s.viewType} options={[["json", "JSON"], ["default", "Default"], ["reverse", "Reverse"]]} onChange={(v) => set("viewType", v)} />
                <div className="spacer" />
                <button className="icon-button" title="Reset to defaults" onClick={() => p.onChange({ ...DEFAULT_SETTINGS, hiddenColumns: s.hiddenColumns })}><i className="codicon codicon-discard" /></button>
                <button className="icon-button" title="Close" onClick={p.onClose}><i className="codicon codicon-close" /></button>
            </div>

            {columnConfig ? (
                <div className="settings-section">
                    <div className="settings-section-title">
                        <button className="icon-button" title="Back" onClick={() => setColumnConfig(false)}><i className="codicon codicon-arrow-left" /></button>
                        Column Config
                        <div className="spacer" />
                        <button className="link-button" onClick={() => p.onHiddenColumns([])}>Show all</button>
                    </div>
                    <div className="column-list">
                        {p.columns.map((name) => (
                            <label key={name} className="column-item">
                                <input
                                    type="checkbox"
                                    checked={!hidden.has(name)}
                                    onChange={(event) => {
                                        const next = new Set(hidden);
                                        if (event.target.checked) next.delete(name); else next.add(name);
                                        // at least one column stays visible
                                        if (next.size < p.columns.length) p.onHiddenColumns([...next]);
                                    }}
                                />
                                <span>{name}</span>
                            </label>
                        ))}
                        {!p.columns.length && <span className="muted">No columns.</span>}
                    </div>
                </div>
            ) : (
                <>
                    <div className="settings-section">
                        <div className="settings-section-title">Cell</div>
                        <Row label="Row Number"><Switch checked={s.rowNumbers} onChange={(v) => set("rowNumbers", v)} /></Row>
                        <Row label="Controller Column" hint="Checkbox column for selecting rows. When off, rows are selected by clicking (Ctrl/Shift for several).">
                            <Switch checked={s.controllerColumn} onChange={(v) => set("controllerColumn", v)} />
                        </Row>
                        <Row label="Row Height">
                            <Stepper
                                value={String(s.rowHeight)}
                                onMinus={() => set("rowHeight", Math.max(ROW_HEIGHT_MIN, s.rowHeight - 2))}
                                onPlus={() => set("rowHeight", Math.min(ROW_HEIGHT_MAX, s.rowHeight + 2))}
                                minusDisabled={s.rowHeight <= ROW_HEIGHT_MIN}
                                plusDisabled={s.rowHeight >= ROW_HEIGHT_MAX}
                            />
                        </Row>
                        <Row label="Column Types"><Switch checked={s.showTypes} onChange={(v) => set("showTypes", v)} /></Row>
                        <Row label="Columns">
                            <button className="button secondary small" onClick={() => setColumnConfig(true)}>
                                Column Config{p.hiddenColumns.length ? ` (${p.hiddenColumns.length} hidden)` : ""}
                            </button>
                        </Row>
                    </div>

                    <div className="settings-section">
                        <div className="settings-section-title">Util</div>
                        <Row label="Draggable Columns"><Switch checked={s.draggableColumns} onChange={(v) => set("draggableColumns", v)} /></Row>
                        <Row label="Cost Time"><Switch checked={s.showCostTime} onChange={(v) => set("showCostTime", v)} /></Row>
                        <Row label="Count Total Rows" hint="Run SELECT count(*) when a page is full"><Switch checked={s.autoCount} onChange={(v) => set("autoCount", v)} /></Row>
                        <Row label="Rows per Page">
                            <select className="input compact" value={p.pageSize} onChange={(event) => p.onPageSize(Number(event.target.value))}>
                                {[...new Set([...PAGE_SIZES, p.pageSize])].sort((a, b) => a - b).map((size) => <option key={size} value={size}>{size}</option>)}
                            </select>
                        </Row>
                    </div>

                    <div className="settings-section">
                        <div className="settings-section-title">Style</div>
                        <Row label="Font Size">
                            <Stepper
                                value={s.fontSize == null ? "auto" : String(fontSize)}
                                onMinus={() => set("fontSize", Math.max(FONT_SIZE_MIN, fontSize - 1))}
                                onPlus={() => set("fontSize", Math.min(FONT_SIZE_MAX, fontSize + 1))}
                                minusDisabled={fontSize <= FONT_SIZE_MIN}
                                plusDisabled={fontSize >= FONT_SIZE_MAX}
                            />
                        </Row>
                        <Row label="Font Family">
                            <select className="input compact" value={s.fontFamily} onChange={(event) => set("fontFamily", event.target.value as FontFamily)}>
                                <option value="ui">VS Code UI</option>
                                <option value="editor">Editor font</option>
                                <option value="monospace">Monospace</option>
                            </select>
                        </Row>
                        <Row label="Text Align">
                            <Segmented<TextAlign> value={s.textAlign} options={[["auto", "Auto"], ["left", "Left"], ["center", "Center"], ["right", "Right"]]} onChange={(v) => set("textAlign", v)} />
                        </Row>
                        <Row label="Border">
                            <Segmented<BorderStyle> value={s.border} options={[["none", "None"], ["horizontal", "Horizontal"], ["vertical", "Vertical"], ["all", "All"]]} onChange={(v) => set("border", v)} />
                        </Row>
                    </div>
                </>
            )}
        </div>
    );
}
