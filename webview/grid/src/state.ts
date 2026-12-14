import { splitQuery, type QueryParts } from "./sql";
import type { CellValue, Column, ColumnFilter, DataResponse, GridRow, SortState } from "./types";
import { buildColumns, buildRows, newRowId } from "./values";

export interface Message {
    kind: "error" | "success" | "warning";
    text: string;
}

export interface State {
    meta: DataResponse | null;
    columns: Column[];
    rows: GridRow[];
    /** text in the SQL box */
    sqlText: string;
    /** last executed SELECT (used for paging and refresh) */
    currentSql: string;
    parts: QueryParts;
    filters: Record<string, ColumnFilter>;
    sort: SortState | null;
    pageNum: number;
    pageSize: number;
    /** null while the total is being counted */
    total: number | null;
    costTime: number;
    loading: boolean;
    saving: boolean;
    message: Message | null;
}

export const initialState: State = {
    meta: null,
    columns: [],
    rows: [],
    sqlText: "",
    currentSql: "",
    parts: { base: "", orderBy: null },
    filters: {},
    sort: null,
    pageNum: 1,
    pageSize: 100,
    total: null,
    costTime: 0,
    loading: true,
    saving: false,
    message: null,
};

export type Action =
    | { type: "run"; sql: string }
    | { type: "data"; res: DataResponse; keepQuery: boolean }
    /** `silent`: auto refresh, keeps the text in the SQL box */
    | { type: "page"; sql: string; data: Record<string, unknown>[]; costTime: number; pageNum: number; silent?: boolean }
    | { type: "count"; total: number | null }
    | { type: "pageSize"; pageSize: number }
    | { type: "loading"; keepMessage?: boolean }
    | { type: "saving" }
    | { type: "message"; message: Message | null }
    | { type: "sqlText"; sql: string }
    | { type: "query"; filters: Record<string, ColumnFilter>; sort: SortState | null }
    | { type: "edit"; id: string; column: string; value: CellValue }
    | { type: "addRow"; id: string }
    /** paste / set NULL on a range: several cells, possibly new rows at the end */
    | { type: "editMany"; edits: { id: string; column: string; value: CellValue }[]; newRows?: { id: string; cur: Record<string, CellValue | undefined> }[] }
    | { type: "duplicate"; ids: string[]; newIds: string[] }
    | { type: "toggleDelete"; ids: string[] }
    | { type: "revert" };

const pkNames = (res: DataResponse) => (res.primaryKeyList || []).map((c) => c.name);

function guessTotal(rowCount: number, pageNum: number, pageSize: number): number | null {
    return rowCount < pageSize ? (pageNum - 1) * pageSize + rowCount : null;
}

export function reducer(state: State, action: Action): State {
    switch (action.type) {
        case "run":
            return { ...state, sqlText: action.sql, loading: true };
        case "data": {
            const { res } = action;
            const columns = buildColumns(res);
            const rows = buildRows(res.data, columns, pkNames(res));
            const pageSize = res.pageSize > 0 ? res.pageSize : 100;
            return {
                ...state,
                meta: res,
                columns,
                rows,
                sqlText: res.sql,
                currentSql: res.sql,
                parts: action.keepQuery ? state.parts : splitQuery(res.sql),
                filters: action.keepQuery ? state.filters : {},
                sort: action.keepQuery ? state.sort : null,
                pageNum: 1,
                pageSize,
                total: res.total != null ? Number(res.total) : guessTotal(rows.length, 1, pageSize),
                costTime: res.costTime,
                loading: false,
                saving: false,
                message: null,
            };
        }
        case "page":
            return {
                ...state,
                rows: buildRows(action.data, state.columns, state.meta ? pkNames(state.meta) : []),
                sqlText: action.silent ? state.sqlText : action.sql,
                currentSql: action.sql,
                pageNum: action.pageNum,
                total: state.total ?? guessTotal(action.data.length, action.pageNum, state.pageSize),
                costTime: action.costTime,
                loading: false,
                saving: false,
            };
        case "count":
            return { ...state, total: action.total };
        case "pageSize":
            return { ...state, pageSize: action.pageSize, total: null };
        case "loading":
            return { ...state, loading: true, message: action.keepMessage ? state.message : null };
        case "saving":
            return { ...state, saving: true, message: null };
        case "message": {
            // an error or a result message ends the running request; warnings come from the UI itself
            const finished = !!action.message && action.message.kind !== "warning";
            return {
                ...state,
                message: action.message,
                loading: finished ? false : state.loading,
                saving: action.message?.kind === "error" ? false : state.saving,
            };
        }
        case "sqlText":
            return { ...state, sqlText: action.sql };
        case "query":
            return { ...state, filters: action.filters, sort: action.sort };
        case "edit":
            return {
                ...state,
                rows: state.rows.map((row) => {
                    if (row.id !== action.id || row.status === "deleted") return row;
                    // in a new row an empty value means "leave it to the column default"
                    const value = row.status === "new" && action.value === null ? undefined : action.value;
                    if (row.cur[action.column] === value) return row;
                    return { ...row, cur: { ...row.cur, [action.column]: value } };
                }),
            };
        case "editMany": {
            const byRow = new Map<string, { column: string; value: CellValue }[]>();
            for (const e of action.edits) {
                if (!byRow.has(e.id)) byRow.set(e.id, []);
                byRow.get(e.id)!.push(e);
            }
            const rows = state.rows.map((row) => {
                const edits = byRow.get(row.id);
                if (!edits || row.status === "deleted") return row;
                const cur = { ...row.cur };
                for (const e of edits) cur[e.column] = row.status === "new" && e.value === null ? undefined : e.value;
                return { ...row, cur };
            });
            const added: GridRow[] = (action.newRows || []).map((r) => ({ id: r.id, status: "new", orig: {}, cur: r.cur }));
            return { ...state, rows: [...rows, ...added] };
        }
        case "addRow":
            return { ...state, rows: [{ id: action.id, status: "new", orig: {}, cur: {} }, ...state.rows] };
        case "duplicate": {
            const source = state.rows.filter((row) => action.ids.includes(row.id));
            const copies: GridRow[] = source.map((row, index) => {
                const cur: Record<string, CellValue | undefined> = {};
                for (const column of state.columns) {
                    // primary keys and columns with defaults (serial, uuid) are left to the database
                    cur[column.name] = column.isPk ? undefined : row.cur[column.name];
                }
                return { id: action.newIds[index], status: "new", orig: {}, cur };
            });
            return { ...state, rows: [...copies, ...state.rows] };
        }
        case "toggleDelete":
            return {
                ...state,
                rows: state.rows
                    .filter((row) => !(row.status === "new" && action.ids.includes(row.id)))
                    .map((row) => {
                        if (!action.ids.includes(row.id)) return row;
                        return { ...row, status: row.status === "deleted" ? "clean" : "deleted" };
                    }),
            };
        case "revert":
            return {
                ...state,
                rows: state.rows
                    .filter((row) => row.status !== "new")
                    .map((row) => (row.status === "clean" && Object.keys(row.orig).every((k) => row.cur[k] === row.orig[k]) ? row : { ...row, status: "clean", cur: { ...row.orig } })),
                message: null,
            };
    }
}

export const createRowIds = (count: number) => Array.from({ length: count }, () => newRowId());
