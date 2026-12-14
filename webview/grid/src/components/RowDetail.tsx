import type { CellValue, Column, GridRow } from "../types";
import { DEFAULT_LABEL, NULL_LABEL } from "../values";

interface Props {
    row: GridRow;
    /** position in the current page (0-based) and the page size of rows */
    index: number;
    count: number;
    columns: Column[];
    editable: boolean;
    onEdit: (column: string, value: CellValue) => void;
    onNavigate: (delta: number) => void;
    onOpenForeign: (column: Column, value: CellValue) => void;
    onClose: () => void;
}

/** "›" row expansion: the record as a form, edits go to the same pending changes as the grid. */
export function RowDetail(p: Props) {
    const { row } = p;
    const canEdit = p.editable && row.status !== "deleted";
    return (
        <aside className="row-detail" onKeyDown={(event) => {
            if (event.key === "Escape") p.onClose();
            if (event.altKey && event.key === "ArrowDown") { event.preventDefault(); p.onNavigate(1); }
            if (event.altKey && event.key === "ArrowUp") { event.preventDefault(); p.onNavigate(-1); }
        }}>
            <div className="dialog-head row-detail-head">
                <b>{row.status === "new" ? "New row" : `Row ${p.index + 1}`}</b>
                <span className="muted">of {p.count}</span>
                {row.status === "deleted" && <span className="badge readonly">deleted</span>}
                <div className="spacer" />
                <button className="icon-button" title="Previous row (Alt+↑)" disabled={p.index <= 0} onClick={() => p.onNavigate(-1)}><i className="codicon codicon-chevron-up" /></button>
                <button className="icon-button" title="Next row (Alt+↓)" disabled={p.index >= p.count - 1} onClick={() => p.onNavigate(1)}><i className="codicon codicon-chevron-down" /></button>
                <button className="icon-button" title="Close (Esc)" onClick={p.onClose}><i className="codicon codicon-close" /></button>
            </div>
            <div className="row-detail-fields">
                {p.columns.map((column) => {
                    const value = row.cur[column.name];
                    const changed = row.status === "clean" && value !== row.orig[column.name];
                    const isNull = value === null || value === undefined;
                    const placeholder = value === undefined ? (column.hasDefault ? DEFAULT_LABEL : NULL_LABEL) : NULL_LABEL;
                    const disabled = !canEdit || column.editor === "none";
                    return (
                        <div key={column.name} className={`detail-field ${changed ? "changed" : ""}`}>
                            <div className="detail-label">
                                {column.isPk && <i className="codicon codicon-key pk-icon" title="Primary key" />}
                                {column.notNull && !column.isPk && <span className="required">*</span>}
                                <span className="detail-name" title={column.meta?.comment || column.name}>{column.name}</span>
                                <span className="col-type">{column.type}</span>
                                <div className="spacer" />
                                {column.fk && !isNull && (
                                    <button className="icon-button" title={`Open ${column.fk.table}.${column.fk.column} = ${value}`} onClick={() => p.onOpenForeign(column, value ?? null)}>
                                        <i className="codicon codicon-link-external" />
                                    </button>
                                )}
                                {!disabled && !column.notNull && (
                                    <button className={`icon-button null-toggle ${value === null ? "active" : ""}`} title="Set NULL" onClick={() => p.onEdit(column.name, null)}>NULL</button>
                                )}
                            </div>
                            {column.editor === "select" ? (
                                <select className="input" disabled={disabled} value={isNull ? "" : value} onChange={(event) => p.onEdit(column.name, event.target.value === "" ? null : event.target.value)}>
                                    <option value="">{placeholder}</option>
                                    {(column.options ?? []).filter((o) => o !== NULL_LABEL).map((o) => <option key={o} value={o}>{o}</option>)}
                                </select>
                            ) : column.editor === "largeText" || (value?.length ?? 0) > 80 || (value ?? "").includes("\n") ? (
                                <textarea
                                    className="input detail-textarea"
                                    rows={Math.min(10, Math.max(3, (value ?? "").split("\n").length))}
                                    disabled={disabled}
                                    placeholder={placeholder}
                                    value={value ?? ""}
                                    onChange={(event) => p.onEdit(column.name, event.target.value === "" ? null : event.target.value)}
                                />
                            ) : (
                                <input
                                    className="input"
                                    disabled={disabled}
                                    placeholder={placeholder}
                                    value={value ?? ""}
                                    onChange={(event) => p.onEdit(column.name, event.target.value === "" ? null : event.target.value)}
                                />
                            )}
                        </div>
                    );
                })}
            </div>
            {!p.editable && <div className="field-hint">Read-only result.</div>}
        </aside>
    );
}
