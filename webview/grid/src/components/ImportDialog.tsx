import { useState } from "react";

export type ImportType = "csv" | "xlsx" | "json";

export interface ImportOption {
    type: ImportType;
    mode: "insert" | "upsert";
    skipPrimaryKey: boolean;
    encoding: "utf-8" | "gbk";
}

interface Props {
    table: string;
    hasPrimaryKey: boolean;
    importing: boolean;
    onImport: (option: ImportOption) => void;
    onClose: () => void;
}

/** "Import Option": the file itself is chosen in the VS Code file dialog after "Choose". */
export function ImportDialog(p: Props) {
    const [option, setOption] = useState<ImportOption>({ type: "csv", mode: "insert", skipPrimaryKey: false, encoding: "utf-8" });
    const set = <K extends keyof ImportOption>(key: K, value: ImportOption[K]) => setOption((prev) => ({ ...prev, [key]: value }));
    const segment = <T extends string>(value: T, current: T, label: string, onPick: (v: T) => void, disabled?: boolean, title?: string) => (
        <button key={value} className={current === value ? "active" : ""} disabled={disabled} title={title} onClick={() => onPick(value)}>{label}</button>
    );

    return (
        <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && !p.importing && p.onClose()}>
            <div className="popover modal import-dialog" onKeyDown={(event) => event.key === "Escape" && !p.importing && p.onClose()}>
                <div className="dialog-head">
                    <span>Import Option <span className="muted">→ {p.table}</span></span>
                    <div className="spacer" />
                    <button className="icon-button" title="Close" onClick={p.onClose} disabled={p.importing}><i className="codicon codicon-close" /></button>
                </div>
                <div className="form-grid">
                    <span>Type</span>
                    <div className="segmented">
                        {segment("csv", option.type, "CSV", (v) => set("type", v))}
                        {segment("xlsx", option.type, "XLSX", (v) => set("type", v))}
                        {segment("json", option.type, "JSON", (v) => set("type", v))}
                        <button disabled title="Parquet is not supported yet">Parquet</button>
                    </div>

                    <span>Import Mode</span>
                    <div className="segmented">
                        {segment("insert", option.mode, "Insert Only", (v) => set("mode", v))}
                        {segment("upsert", option.mode, "Insert or Update", (v) => set("mode", v), !p.hasPrimaryKey, p.hasPrimaryKey ? "Rows with an existing primary key are updated" : "The table has no primary key")}
                    </div>

                    <span title="Primary key values from the file are ignored, the database generates them">Skip Primary Key</span>
                    <button
                        role="switch"
                        aria-checked={option.skipPrimaryKey}
                        className={`switch ${option.skipPrimaryKey ? "on" : ""}`}
                        disabled={!p.hasPrimaryKey || option.mode === "upsert"}
                        title={option.mode === "upsert" ? "Insert or Update needs the primary key" : undefined}
                        onClick={() => set("skipPrimaryKey", !option.skipPrimaryKey)}
                    >
                        <span className="switch-knob" />
                    </button>

                    {option.type === "csv" && (
                        <>
                            <span>Encoding</span>
                            <div className="segmented">
                                {segment("utf-8", option.encoding, "UTF8", (v) => set("encoding", v))}
                                {segment("gbk", option.encoding, "GBK", (v) => set("encoding", v))}
                            </div>
                        </>
                    )}
                </div>
                <div className="field-hint">
                    The first row (CSV/XLSX) or the object keys (JSON) must contain column names. Empty CSV cells become NULL.
                    Everything is imported in one transaction.
                </div>
                <div className="popover-buttons">
                    <button className="button secondary" onClick={p.onClose} disabled={p.importing}>Close</button>
                    <button className="button" disabled={p.importing} onClick={() => p.onImport({ ...option, skipPrimaryKey: option.mode === "upsert" ? false : option.skipPrimaryKey })}>
                        {p.importing ? "Importing…" : "Choose"}
                    </button>
                </div>
            </div>
        </div>
    );
}
