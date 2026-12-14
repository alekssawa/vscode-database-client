import { useState } from "react";

interface Props {
    exporting: boolean;
    onExport: (option: { type: string; withOutLimit: boolean }) => void;
    onClose: () => void;
}

export function ExportDialog({ exporting, onExport, onClose }: Props) {
    const [type, setType] = useState("xlsx");
    const [withOutLimit, setWithOutLimit] = useState(true);
    return (
        <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
            <div className="popover modal">
                <div className="popover-title">Export</div>
                <label className="field">
                    <span>File type</span>
                    <select className="input" value={type} onChange={(event) => setType(event.target.value)}>
                        <option value="xlsx">Xlsx</option>
                        <option value="csv">Csv</option>
                        <option value="json">Json</option>
                        <option value="sql">Sql</option>
                    </select>
                </label>
                <label className="field checkbox">
                    <input type="checkbox" checked={withOutLimit} onChange={(event) => setWithOutLimit(event.target.checked)} />
                    <span>All rows (remove LIMIT)</span>
                </label>
                <div className="popover-buttons">
                    <button className="button secondary" onClick={onClose}>Cancel</button>
                    <button className="button" disabled={exporting} onClick={() => onExport({ type, withOutLimit })}>
                        {exporting ? "Exporting…" : "Export"}
                    </button>
                </div>
            </div>
        </div>
    );
}
