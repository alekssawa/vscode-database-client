import { useEffect, useRef, useState } from "react";
import type { ColumnFilter, FilterOp } from "../types";

const OPERATORS: { op: FilterOp; label: string }[] = [
    { op: "=", label: "=" },
    { op: "<>", label: "≠" },
    { op: ">", label: ">" },
    { op: ">=", label: "≥" },
    { op: "<", label: "<" },
    { op: "<=", label: "≤" },
    { op: "contains", label: "contains" },
    { op: "starts", label: "starts with" },
    { op: "null", label: "is NULL" },
    { op: "notnull", label: "is not NULL" },
];

interface Props {
    column: string;
    anchor: DOMRect;
    current?: ColumnFilter;
    options?: string[];
    onApply: (filter: ColumnFilter | null) => void;
    onClose: () => void;
}

export function FilterPopover({ column, anchor, current, options, onApply, onClose }: Props) {
    const [op, setOp] = useState<FilterOp>(current?.op ?? (options ? "=" : "contains"));
    const [value, setValue] = useState(current?.value ?? "");
    const ref = useRef<HTMLDivElement>(null);
    const needsValue = op !== "null" && op !== "notnull";

    useEffect(() => {
        const onMouseDown = (event: MouseEvent) => {
            if (ref.current && !ref.current.contains(event.target as Node)) onClose();
        };
        document.addEventListener("mousedown", onMouseDown);
        return () => document.removeEventListener("mousedown", onMouseDown);
    }, [onClose]);

    const apply = () => onApply(needsValue && value === "" ? null : { op, value });
    const left = Math.max(8, Math.min(anchor.left - 200, window.innerWidth - 268));

    return (
        <div
            ref={ref}
            className="popover filter-popover"
            style={{ top: anchor.bottom + 6, left }}
            onKeyDown={(event) => {
                if (event.key === "Enter") apply();
                if (event.key === "Escape") onClose();
            }}
        >
            <div className="popover-title">Filter: {column}</div>
            <select className="input" value={op} onChange={(event) => setOp(event.target.value as FilterOp)}>
                {OPERATORS.map((o) => <option key={o.op} value={o.op}>{o.label}</option>)}
            </select>
            {needsValue && (options && (op === "=" || op === "<>") ? (
                <select className="input" value={value} onChange={(event) => setValue(event.target.value)} autoFocus>
                    <option value="" />
                    {options.filter((o) => o !== "(NULL)").map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
            ) : (
                <input className="input" value={value} placeholder="Value" onChange={(event) => setValue(event.target.value)} autoFocus />
            ))}
            <div className="popover-buttons">
                <button className="button secondary" onClick={() => onApply(null)}>Clear</button>
                <button className="button" onClick={apply}>Apply</button>
            </div>
        </div>
    );
}
