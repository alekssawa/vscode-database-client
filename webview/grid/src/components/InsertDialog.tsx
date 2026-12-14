import { useState } from "react";
import type { CellValue, Column } from "../types";
import { NULL_LABEL } from "../values";

interface Props {
    table: string;
    columns: Column[];
    inserting: boolean;
    error: string;
    /** `undefined` = not set, the column default is used */
    onInsert: (values: Record<string, CellValue | undefined>) => void;
    onClose: () => void;
}

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

/** Current local time in the text format PostgreSQL accepts for the column type. */
function nowFor(kind: NonNullable<Column["temporal"]>): string {
    const d = new Date();
    const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const time = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    if (kind === "date") return date;
    if (kind === "time") return time;
    if (kind === "timestamp") return `${date} ${time}`;
    const offset = -d.getTimezoneOffset();
    const sign = offset >= 0 ? "+" : "-";
    return `${date} ${time}${sign}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`;
}

/** A column must be filled when it is NOT NULL without a default. */
const isRequired = (column: Column) => column.notNull && !column.hasDefault;

function describe(column: Column): string {
    const lines = [`${column.name}: ${column.type}`];
    if (column.isPk) lines.push("Primary key");
    lines.push(column.notNull ? "NOT NULL" : "Nullable");
    if (column.meta?.defaultValue) lines.push(`Default: ${column.meta.defaultValue}`);
    if (column.meta?.comment) lines.push(column.meta.comment);
    lines.push(isRequired(column) ? "Required" : "Leave empty to use the default (or NULL)");
    return lines.join("\n");
}

/** "Insert new row by dialog": one field per column, inserted immediately. */
export function InsertDialog(p: Props) {
    const [values, setValues] = useState<Record<string, string>>({});
    const [expanded, setExpanded] = useState<string | null>(null);
    const [touched, setTouched] = useState(false);
    const setValue = (name: string, value: string) => setValues((prev) => ({ ...prev, [name]: value }));

    const missing = p.columns.filter((c) => isRequired(c) && !(values[c.name] ?? "").length);

    const submit = () => {
        setTouched(true);
        if (missing.length || p.inserting) return;
        const result: Record<string, CellValue | undefined> = {};
        for (const column of p.columns) {
            const value = values[column.name];
            if (value === undefined || value === "") continue;
            result[column.name] = value === NULL_LABEL ? null : value;
        }
        p.onInsert(result);
    };

    const expandedColumn = expanded ? p.columns.find((c) => c.name === expanded) : undefined;

    return (
        <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && !p.inserting && p.onClose()}>
            <div className="popover modal insert-dialog" onKeyDown={(event) => {
                if (event.key === "Escape" && !p.inserting) p.onClose();
                if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) submit();
            }}>
                <div className="dialog-head">
                    <span>Insert To table: <b>{p.table}</b></span>
                    <div className="spacer" />
                    <button className="icon-button" title="Close" onClick={p.onClose} disabled={p.inserting}><i className="codicon codicon-close" /></button>
                </div>
                <div className="insert-fields">
                    {p.columns.map((column, index) => {
                        const value = values[column.name] ?? "";
                        const invalid = touched && isRequired(column) && !value.length;
                        const placeholder = column.meta?.defaultValue ?? (column.notNull ? "" : "NULL");
                        return (
                            <div key={column.name} className={`insert-field ${invalid ? "invalid" : ""}`}>
                                <div className="insert-label">
                                    {isRequired(column) && <span className="required">*</span>}
                                    <span className="insert-name">{column.name}</span>
                                    <i className="codicon codicon-info" title={describe(column)} />
                                </div>
                                <div className="insert-input">
                                    {column.editor === "select" ? (
                                        <select className="input" value={value} autoFocus={index === 0} onChange={(event) => setValue(column.name, event.target.value)}>
                                            <option value="">{column.hasDefault ? `(DEFAULT) ${placeholder}` : column.notNull ? "" : "(NULL)"}</option>
                                            {(column.options ?? []).filter((o) => o !== NULL_LABEL).map((option) => <option key={option} value={option}>{option}</option>)}
                                        </select>
                                    ) : (
                                        <input
                                            className="input"
                                            value={value}
                                            placeholder={placeholder}
                                            autoFocus={index === 0}
                                            disabled={column.editor === "none"}
                                            onChange={(event) => setValue(column.name, event.target.value)}
                                        />
                                    )}
                                    {column.temporal && (
                                        <button className="icon-button" title="Now" onClick={() => setValue(column.name, nowFor(column.temporal!))}><i className="codicon codicon-clock" /></button>
                                    )}
                                    {column.editor === "largeText" && (
                                        <button className="icon-button" title="Edit in a larger box" onClick={() => setExpanded(column.name)}><i className="codicon codicon-search" /></button>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
                {p.error && <div className="message error inline"><pre>{p.error}</pre></div>}
                {touched && missing.length > 0 && <div className="field-hint error-text">Required: {missing.map((c) => c.name).join(", ")}</div>}
                <div className="popover-buttons">
                    <button className="button secondary" onClick={p.onClose} disabled={p.inserting}>Cancel</button>
                    <button className="button" onClick={submit} disabled={p.inserting}>{p.inserting ? "Inserting…" : "Insert"}</button>
                </div>
                {expandedColumn && (
                    <div className="modal-backdrop nested" onMouseDown={(event) => event.target === event.currentTarget && setExpanded(null)}>
                        <div className="popover modal large-text">
                            <div className="dialog-head">
                                <span>{expandedColumn.name} <span className="muted">{expandedColumn.type}</span></span>
                                <div className="spacer" />
                                <button className="icon-button" title="Close" onClick={() => setExpanded(null)}><i className="codicon codicon-close" /></button>
                            </div>
                            <textarea className="input" autoFocus rows={14} value={values[expandedColumn.name] ?? ""} onChange={(event) => setValue(expandedColumn.name, event.target.value)} />
                            <div className="popover-buttons"><button className="button" onClick={() => setExpanded(null)}>Done</button></div>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
