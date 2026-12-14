import { useEffect, useRef, useState, type MouseEvent } from "react";
import type { ColumnFilter, SortState } from "../types";

export interface SavedView {
    name: string;
    filters: Record<string, ColumnFilter>;
    sort: SortState | null;
}

export const AUTO_REFRESH_INTERVALS: [number, string][] = [
    [0, "Off"], [1, "1 second"], [3, "3 seconds"], [5, "5 seconds"], [10, "10 seconds"], [30, "30 seconds"], [60, "1 minute"], [300, "5 minutes"],
];

const shortInterval = (seconds: number) => (seconds >= 60 ? `${seconds / 60}m` : `${seconds}s`);

interface Props {
    search: string;
    onSearch: (text: string) => void;
    editable: boolean;
    readOnlyReason: string;
    changeCount: number;
    saving: boolean;
    costTime: number;
    showCostTime: boolean;
    pageNum: number;
    pageSize: number;
    total: number | null;
    rowCount: number;
    autoRefresh: number;
    viewSettingsOpen: boolean;
    onViewSettings: (anchor: DOMRect) => void;
    onAdd: () => void;
    onInsertDialog: () => void;
    onDuplicate: () => void;
    onDelete: () => void;
    onSave: () => void;
    onRevert: () => void;
    onRefresh: () => void;
    onAutoRefresh: (seconds: number) => void;
    onImport: () => void;
    onExport: () => void;
    onRun: () => void;
    onPage: (pageNum: number) => void;
    /** saved filter + sort combinations of this table (null: not a table query) */
    savedViews: SavedView[] | null;
    activeFilterCount: number;
    sorted: boolean;
    onApplyView: (view: SavedView) => void;
    onSaveView: (name: string) => void;
    onDeleteView: (name: string) => void;
    onClearFilters: () => void;
    onExplain: () => void;
}

function IconButton(props: { icon: string; title: string; onClick: (event: MouseEvent<HTMLButtonElement>) => void; disabled?: boolean; className?: string; label?: string }) {
    return (
        <button className={`icon-button ${props.className ?? ""}`} title={props.title} onClick={props.onClick} disabled={props.disabled}>
            <i className={`codicon codicon-${props.icon}`} />
            {props.label && <span className="icon-button-label">{props.label}</span>}
        </button>
    );
}

function useOutsideClose(open: boolean, close: () => void) {
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!open) return;
        const onDown = (event: globalThis.MouseEvent) => ref.current && !ref.current.contains(event.target as globalThis.Node) && close();
        const onKey = (event: KeyboardEvent) => event.key === "Escape" && close();
        document.addEventListener("mousedown", onDown);
        document.addEventListener("keydown", onKey);
        return () => {
            document.removeEventListener("mousedown", onDown);
            document.removeEventListener("keydown", onKey);
        };
    }, [open, close]);
    return ref;
}

const describeView = (view: SavedView) => [
    ...Object.entries(view.filters).map(([column, f]) => `${column} ${f.op}${f.op === "null" || f.op === "notnull" ? "" : ` ${f.value}`}`),
    ...(view.sort ? [`order by ${view.sort.column} ${view.sort.dir}`] : []),
].join(", ") || "no filters";

function SavedViewsButton(p: Props) {
    const [open, setOpen] = useState(false);
    const [name, setName] = useState("");
    const ref = useOutsideClose(open, () => setOpen(false));
    const views = p.savedViews ?? [];
    const canSave = p.activeFilterCount > 0 || p.sorted;
    const save = () => {
        const trimmed = name.trim();
        if (!trimmed || !canSave) return;
        p.onSaveView(trimmed);
        setName("");
    };
    return (
        <div className="menu-anchor" ref={ref}>
            <IconButton
                icon={views.length ? "bookmark" : "bookmark"}
                title={p.savedViews ? "Saved filters & sorts" : "Saved filters & sorts (table data only)"}
                disabled={!p.savedViews}
                className={p.activeFilterCount || p.sorted ? "active" : ""}
                label={p.activeFilterCount ? String(p.activeFilterCount) : undefined}
                onClick={() => setOpen(!open)}
            />
            {open && (
                <div className="menu saved-views-menu">
                    <div className="menu-title">Saved filters & sorts</div>
                    {views.map((view) => (
                        <div key={view.name} className="saved-view">
                            <button className="menu-item" title={describeView(view)} onClick={() => { p.onApplyView(view); setOpen(false); }}>
                                <i className="codicon codicon-filter" />
                                <span className="saved-view-name">{view.name}</span>
                                <span className="saved-view-desc">{describeView(view)}</span>
                            </button>
                            <button className="icon-button" title="Delete" onClick={() => p.onDeleteView(view.name)}><i className="codicon codicon-trash" /></button>
                        </div>
                    ))}
                    {!views.length && <div className="menu-hint">Nothing saved yet. Filter or sort with the column headers, then save it here.</div>}
                    <div className="ctx-separator" />
                    <div className="saved-view-new">
                        <input
                            className="input"
                            placeholder={canSave ? "Name for current filters & sort" : "Filter or sort first"}
                            disabled={!canSave}
                            value={name}
                            onChange={(event) => setName(event.target.value)}
                            onKeyDown={(event) => event.key === "Enter" && save()}
                        />
                        <button className="button small" disabled={!canSave || !name.trim()} onClick={save}>Save</button>
                    </div>
                    <button className="menu-item" disabled={!canSave} onClick={() => { p.onClearFilters(); setOpen(false); }}>
                        <i className="codicon codicon-clear-all" />Clear filters & sort
                    </button>
                </div>
            )}
        </div>
    );
}

function AutoRefreshButton({ value, onChange }: { value: number; onChange: (seconds: number) => void }) {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!open) return;
        const onDown = (event: globalThis.MouseEvent) => ref.current && !ref.current.contains(event.target as globalThis.Node) && setOpen(false);
        const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
        document.addEventListener("mousedown", onDown);
        document.addEventListener("keydown", onKey);
        return () => {
            document.removeEventListener("mousedown", onDown);
            document.removeEventListener("keydown", onKey);
        };
    }, [open]);
    return (
        <div className="menu-anchor" ref={ref}>
            <IconButton
                icon="history"
                title={value ? `Auto refresh every ${shortInterval(value)} (click to change)` : "Auto refresh"}
                className={value ? "active auto-refresh-on" : ""}
                label={value ? shortInterval(value) : undefined}
                onClick={() => setOpen(!open)}
            />
            {open && (
                <div className="menu">
                    <div className="menu-title">Auto refresh</div>
                    {AUTO_REFRESH_INTERVALS.map(([seconds, label]) => (
                        <button key={seconds} className={`menu-item ${seconds === value ? "selected" : ""}`} onClick={() => { onChange(seconds); setOpen(false); }}>
                            <i className={`codicon ${seconds === value ? "codicon-check" : "codicon-blank"}`} />
                            {label}
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}

export function Toolbar(p: Props) {
    const lastPage = p.total != null ? Math.max(1, Math.ceil(p.total / p.pageSize)) : null;
    const hasNext = lastPage != null ? p.pageNum < lastPage : p.rowCount >= p.pageSize;
    const dirty = p.changeCount > 0;
    const readOnlyTitle = (title: string) => (p.editable ? title : `${title} — ${p.readOnlyReason || "read-only result"}`);
    return (
        <div className="toolbar">
            <span className="menu-anchor" data-view-settings-toggle>
                <IconButton
                    icon="eye"
                    title="Display settings"
                    className={p.viewSettingsOpen ? "active" : ""}
                    onClick={(event) => p.onViewSettings(event.currentTarget.getBoundingClientRect())}
                />
            </span>
            <div className="search">
                <i className="codicon codicon-search" />
                <input className="input" placeholder="Search results" value={p.search} onChange={(event) => p.onSearch(event.target.value)} />
            </div>
            <div className="separator" />
            <IconButton icon="add" title={readOnlyTitle("Insert new row")} onClick={p.onAdd} disabled={!p.editable} className="tone-teal" />
            <IconButton icon="add" title={readOnlyTitle("Insert new row by dialog")} onClick={p.onInsertDialog} disabled={!p.editable} className="tone-yellow" />
            <IconButton icon="copy" title={readOnlyTitle("Duplicate selected rows")} onClick={p.onDuplicate} disabled={!p.editable} />
            <IconButton icon="trash" title={readOnlyTitle("Delete / restore selected rows")} onClick={p.onDelete} disabled={!p.editable} className="tone-red" />
            <IconButton icon="check" title="Save changes (Ctrl+S)" onClick={p.onSave} disabled={!dirty || p.saving} className={dirty ? "save-ready" : ""} />
            <IconButton icon="discard" title="Revert changes" onClick={p.onRevert} disabled={!dirty || p.saving} />
            <IconButton icon="refresh" title="Refresh" onClick={p.onRefresh} />
            <AutoRefreshButton value={p.autoRefresh} onChange={p.onAutoRefresh} />
            <SavedViewsButton {...p} />
            <div className="separator" />
            <IconButton icon="arrow-up" title={readOnlyTitle("Import data into the table")} onClick={p.onImport} disabled={!p.editable} className="tone-yellow" />
            <button className="outline-button" title="Export" onClick={p.onExport}>
                <i className="codicon codicon-arrow-down" />
                <span>Export</span>
            </button>
            <IconButton icon="play" title="Run (Ctrl+Enter)" onClick={p.onRun} className="run" />
            <IconButton icon="graph" title="Explain query plan" onClick={p.onExplain} />
            {p.showCostTime && <span className="cost">Cost: {p.costTime}ms</span>}
            <div className="pager">
                <IconButton icon="chevron-left" title="Previous page" onClick={() => p.onPage(p.pageNum - 1)} disabled={p.pageNum <= 1} />
                <span className="page-num">{p.pageNum}</span>
                <IconButton icon="chevron-right" title="Next page" onClick={() => p.onPage(p.pageNum + 1)} disabled={!hasNext} />
                <span className="total">Total {p.total ?? "…"}</span>
            </div>
            <div className="spacer" />
            {dirty && <span className="badge changes">{p.changeCount} unsaved</span>}
            {!p.editable && p.readOnlyReason && <span className="badge readonly" title={p.readOnlyReason}><i className="codicon codicon-lock" /> Read-only</span>}
        </div>
    );
}
