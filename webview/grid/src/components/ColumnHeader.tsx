import type { CustomHeaderProps } from "ag-grid-react";
import { createContext, useContext } from "react";
import type { Column, ColumnFilter, SortState } from "../types";

export interface HeaderContextValue {
    sort: SortState | null;
    filters: Record<string, ColumnFilter>;
    /** false for results that cannot be filtered/sorted on the server (non-SELECT) */
    queryable: boolean;
    showTypes: boolean;
    onSort: (column: string) => void;
    onOpenFilter: (column: string, anchor: DOMRect) => void;
}

export const HeaderContext = createContext<HeaderContextValue | null>(null);

export function ColumnHeader(props: CustomHeaderProps & { dbColumn: Column }) {
    const ctx = useContext(HeaderContext);
    const column = props.dbColumn;
    const sort = ctx?.sort?.column === column.name ? ctx.sort.dir : null;
    const filtered = !!ctx?.filters[column.name];
    const tooltip = [
        `${column.name} ${column.type}`,
        column.isPk ? "PRIMARY KEY" : column.notNull ? "NOT NULL" : "NULL",
        column.meta?.defaultValue ? `DEFAULT ${column.meta.defaultValue}` : "",
        column.meta?.comment || "",
    ].filter(Boolean).join("\n");

    return (
        <div className="col-header" title={tooltip}>
            <div className="col-header-text">
                <div className="col-name">
                    {column.isPk && <i className="codicon codicon-key pk-icon" />}
                    {!column.isPk && column.notNull && <span className="required">*</span>}
                    <span className="col-name-text">{column.name}</span>
                </div>
                {ctx?.showTypes !== false && <div className="col-type">{column.type}</div>}
            </div>
            {ctx?.queryable && (
                <div className="col-actions">
                    <button className={`icon-button sort-button${sort ? " active" : ""}`} title="Sort" onClick={() => ctx.onSort(column.name)}>
                        <i className={`codicon codicon-triangle-up${sort === "ASC" ? " on" : ""}`} />
                        <i className={`codicon codicon-triangle-down${sort === "DESC" ? " on" : ""}`} />
                    </button>
                    <button
                        className={`icon-button${filtered ? " active" : ""}`}
                        title="Filter"
                        onClick={(event) => ctx.onOpenFilter(column.name, event.currentTarget.getBoundingClientRect())}
                    >
                        <i className={`codicon ${filtered ? "codicon-filter-filled" : "codicon-filter"}`} />
                    </button>
                </div>
            )}
        </div>
    );
}
