import type { CellContextMenuEvent, CellFocusedEvent, CellKeyDownEvent, ColDef, GetRowIdParams, GridApi, GridReadyEvent, ICellRendererParams, RowClassRules, RowSelectionOptions, ValueSetterParams } from "ag-grid-community";
import { AgGridReact } from "ag-grid-react";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { ColumnHeader, HeaderContext, type HeaderContextValue } from "./components/ColumnHeader";
import { ExportDialog } from "./components/ExportDialog";
import { FilterPopover } from "./components/FilterPopover";
import { ImportDialog, type ImportOption } from "./components/ImportDialog";
import { InsertDialog } from "./components/InsertDialog";
import { Toolbar, type SavedView } from "./components/Toolbar";
import { ContextMenu, type MenuItem } from "./components/ContextMenu";
import { RowDetail } from "./components/RowDetail";
import { DdlView, ErView, PropertiesView } from "./components/TableInfoViews";
import { ExplainView, type ExplainResult } from "./components/ExplainView";
import { parseTsv, toCsv, toInsert, toJson, toTsv, toUpdate } from "./clipboard";
import type { TableInfo } from "./tableInfo";
import { ViewSettingsPopover } from "./components/ViewSettingsPopover";
import { DEFAULT_SETTINGS, normalizeSettings, widthScaleOf, type GridSettings } from "./settings";
import { buildQuery, buildSaveStatements, countQuery, isSelectQuery, normalizeSql } from "./sql";
import { createRowIds, initialState, reducer, type State } from "./state";
import { createGridTheme, useIsDarkTheme } from "./theme";
import type { CellValue, Column, ColumnFilter, GridRow, SortState } from "./types";
import { DEFAULT_LABEL, htmlToText, isCellChanged, isRowDirty, NULL_LABEL } from "./values";
import { emit, onMessage } from "./vscode";

function CellRenderer(params: ICellRendererParams<GridRow> & { dbColumn: Column; onOpenForeign: (column: Column, value: CellValue) => void }) {
    const value = params.value as CellValue | undefined;
    if (value === undefined) {
        return <span className="cell-null">{params.dbColumn.hasDefault ? DEFAULT_LABEL : NULL_LABEL}</span>;
    }
    if (value === null) return <span className="cell-null">{NULL_LABEL}</span>;
    const fk = params.dbColumn.fk;
    if (fk && params.data?.status !== "new") {
        return (
            <span className="cell-fk">
                <span className="cell-fk-value">{value}</span>
                <button
                    className="fk-link"
                    title={`Open ${fk.table} where ${fk.column} = ${value}`}
                    onMouseDown={(event) => event.stopPropagation()}
                    onClick={(event) => { event.stopPropagation(); params.onOpenForeign(params.dbColumn, value); }}
                >
                    <i className="codicon codicon-link-external" />
                </button>
            </span>
        );
    }
    return <span>{value}</span>;
}

function ExpandRenderer(params: ICellRendererParams<GridRow> & { onExpand: (id: string) => void }) {
    if (!params.data) return null;
    return (
        <button className="expand-button" title="Open the row as a form" onClick={() => params.onExpand(params.data!.id)}>
            <i className="codicon codicon-chevron-right" />
        </button>
    );
}

type Tab = "data" | "properties" | "ddl" | "er";
interface CellPos { row: number; col: number }
const isDataColumn = (colId: string) => !colId.startsWith("__") && colId !== "ag-Grid-SelectionColumn";

function readOnlyReason(state: State, connectionReadOnly: boolean): string {
    const meta = state.meta;
    if (!meta) return "";
    if (connectionReadOnly) return "The connection is read-only (Advanced → Read Only).";
    if (!meta.table || !meta.columnList?.length) return "The result does not come from a single known table.";
    if ((meta.tableCount ?? 0) !== 1) return "Results of queries with several tables (JOIN, subqueries) are read-only.";
    const pks = (meta.primaryKeyList || []).map((c) => c.name);
    if (!pks.length) return `Table ${meta.table} has no primary key, rows cannot be identified for UPDATE/DELETE.`;
    const names = new Set(state.columns.map((c) => c.name));
    const missing = pks.filter((pk) => !names.has(pk));
    if (missing.length) return `The primary key column(s) ${missing.join(", ")} are not in the result.`;
    return "";
}

/** what the next updateSuccess / updateFail answers */
type PendingWrite = "save" | "insert" | null;

const MAX_REVERSE_RECORDS = 100;

export function App() {
    const [state, dispatch] = useReducer(reducer, initialState);
    const stateRef = useRef(state);
    stateRef.current = state;

    const gridApi = useRef<GridApi<GridRow> | null>(null);
    /** last SQL produced by filter/sort, to recognise its result and keep the filters */
    const generatedSql = useRef<string | null>(null);
    const pendingPage = useRef(1);
    const silentPage = useRef(false);
    const focusRowId = useRef<string | null>(null);
    const pendingWrite = useRef<PendingWrite>(null);

    const [search, setSearch] = useState("");
    const [filterUi, setFilterUi] = useState<{ column: string; anchor: DOMRect } | null>(null);
    const [exportState, setExportState] = useState<"closed" | "open" | "exporting">("closed");
    const [settings, setSettings] = useState<GridSettings>(DEFAULT_SETTINGS);
    const settingsRef = useRef(settings);
    settingsRef.current = settings;
    const [settingsAnchor, setSettingsAnchor] = useState<DOMRect | null>(null);
    const [autoRefresh, setAutoRefresh] = useState(0);
    const [insertUi, setInsertUi] = useState<{ inserting: boolean; error: string } | null>(null);
    const [importUi, setImportUi] = useState<{ importing: boolean } | null>(null);
    const [connection, setConnection] = useState({ readOnly: false, remark: "", color: "" });
    const [tab, setTab] = useState<Tab>("data");
    const [tableInfo, setTableInfo] = useState<{ table: string; info?: TableInfo; error?: string } | null>(null);
    const [explain, setExplain] = useState<{ open: boolean; result: ExplainResult | null }>({ open: false, result: null });
    const [savedViews, setSavedViews] = useState<SavedView[] | null>(null);
    const [detailRowId, setDetailRowId] = useState<string | null>(null);
    const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
    /** cell range: displayed row index / index in the displayed data columns */
    const range = useRef<{ anchor: CellPos; focus: CellPos } | null>(null);
    const displayedCols = useRef<string[]>([]);
    const dragging = useRef(false);

    const dark = useIsDarkTheme();
    const theme = useMemo(() => createGridTheme(dark, settings), [dark, settings]);

    const reason = readOnlyReason(state, connection.readOnly);
    const editable = !!state.meta && !reason;
    const table = state.meta?.table ?? "";
    const pkColumns = useMemo(() => (state.meta?.primaryKeyList || []).map((c) => c.name), [state.meta]);
    const changeCount = useMemo(() => state.rows.filter((row) => isRowDirty(row, state.columns)).length, [state.rows, state.columns]);
    const queryable = isSelectQuery(state.parts.base);
    const hiddenColumns = useMemo(() => settings.hiddenColumns[table] ?? [], [settings.hiddenColumns, table]);
    const visibleColumns = useMemo(() => state.columns.filter((c) => !hiddenColumns.includes(c.name)), [state.columns, hiddenColumns]);

    // ------------------------------------------------------------ messages from the extension
    useEffect(() => {
        const dispose = onMessage((type, content) => {
            const current = stateRef.current;
            switch (type) {
                case "gridSettings":
                    setSettings(normalizeSettings(content));
                    break;
                case "connectionInfo":
                    setConnection({ readOnly: !!content?.readOnly, remark: content?.remark || "", color: content?.color || "" });
                    break;
                case "tableInfo":
                    setTableInfo(content);
                    break;
                case "explainResult":
                    setExplain({ open: true, result: content });
                    break;
                case "savedViews":
                    if (content?.table === stateRef.current.meta?.table) setSavedViews(content.views || []);
                    break;
                case "RUN":
                    dispatch({ type: "run", sql: content.sql });
                    break;
                case "DATA": {
                    const keepQuery = generatedSql.current != null && normalizeSql(content.sql) === normalizeSql(generatedSql.current);
                    if (!keepQuery) generatedSql.current = null;
                    dispatch({ type: "data", res: content, keepQuery });
                    if (!keepQuery) {
                        range.current = null;
                        setDetailRowId(null);
                        setExplain({ open: false, result: null });
                    }
                    if (content.table && content.tableCount === 1) {
                        if (current.meta?.table !== content.table) {
                            setSavedViews(null);
                            setTableInfo(null);
                            setTab("data");
                        }
                        emit("loadSavedViews", { table: content.table });
                    } else {
                        setSavedViews(null);
                        setTab("data");
                    }
                    const pageSize = content.pageSize > 0 ? content.pageSize : 100;
                    if (settingsRef.current.autoCount && content.total == null && (content.data?.length ?? 0) >= pageSize && isSelectQuery(content.sql)) {
                        const parts = keepQuery ? current.parts : null;
                        const sql = parts ? countQuery(parts, current.filters) : `SELECT * FROM (${normalizeSql(content.sql).replace(/\s+limit\s+\d+(\s+offset\s+\d+)?$/i, "")}) _c`;
                        emit("count", { sql });
                    }
                    break;
                }
                case "NEXT_PAGE":
                    dispatch({ type: "page", sql: content.sql, data: content.data || [], costTime: content.costTime, pageNum: pendingPage.current, silent: silentPage.current });
                    silentPage.current = false;
                    break;
                case "COUNT":
                    dispatch({ type: "count", total: content.data == null ? null : parseInt(content.data, 10) });
                    break;
                case "DML":
                case "DDL":
                case "MESSAGE_BLOCK":
                    dispatch({ type: "message", message: { kind: "success", text: htmlToText(content.message) } });
                    break;
                case "ERROR":
                    silentPage.current = false;
                    dispatch({ type: "message", message: { kind: "error", text: htmlToText(content.message) } });
                    break;
                case "MESSAGE":
                    if (content.message) dispatch({ type: "message", message: { kind: content.success ? "success" : "error", text: htmlToText(content.message) } });
                    break;
                case "EXPORT_DONE":
                    setExportState("closed");
                    break;
                case "updateSuccess": {
                    const write = pendingWrite.current;
                    pendingWrite.current = null;
                    if (write === "insert") setInsertUi(null);
                    dispatch({ type: "message", message: { kind: "success", text: write === "insert" ? "Row inserted." : "Changes saved." } });
                    pendingPage.current = current.pageNum;
                    dispatch({ type: "loading", keepMessage: true });
                    emit("next", { sql: current.currentSql, pageNum: current.pageNum, pageSize: current.pageSize });
                    break;
                }
                case "updateFail": {
                    const write = pendingWrite.current;
                    pendingWrite.current = null;
                    const text = content?.message ?? "";
                    if (write === "insert") {
                        setInsertUi({ inserting: false, error: text });
                    } else {
                        dispatch({ type: "message", message: { kind: "error", text: `Save failed, nothing was changed:\n${text}` } });
                    }
                    break;
                }
                case "importResult":
                    if (content?.canceled) {
                        setImportUi({ importing: false });
                        break;
                    }
                    setImportUi(null);
                    dispatch({ type: "message", message: { kind: content?.success ? "success" : "error", text: content?.message ?? "" } });
                    if (content?.success) {
                        pendingPage.current = current.pageNum;
                        dispatch({ type: "loading", keepMessage: true });
                        emit("next", { sql: current.currentSql, pageNum: current.pageNum, pageSize: current.pageSize });
                    }
                    break;
            }
        });
        emit("init");
        return dispose;
    }, []);

    // ------------------------------------------------------------ actions
    const blockedByChanges = useCallback(() => {
        const current = stateRef.current;
        if (current.rows.some((row) => isRowDirty(row, current.columns))) {
            dispatch({ type: "message", message: { kind: "warning", text: "There are unsaved changes. Save (✓) or revert them first." } });
            return true;
        }
        return false;
    }, []);

    const execute = useCallback((sql: string) => {
        if (!sql.trim() || blockedByChanges()) return;
        generatedSql.current = null;
        dispatch({ type: "loading" });
        emit("execute", { sql });
    }, [blockedByChanges]);

    const applyQuery = useCallback((filters: Record<string, ColumnFilter>, sort: SortState | null) => {
        if (blockedByChanges()) return;
        const current = stateRef.current;
        const sql = buildQuery(current.parts, filters, sort, current.pageSize);
        generatedSql.current = sql;
        dispatch({ type: "query", filters, sort });
        dispatch({ type: "loading" });
        emit("execute", { sql });
    }, [blockedByChanges]);

    const changePage = useCallback((pageNum: number) => {
        if (pageNum < 1 || blockedByChanges()) return;
        const current = stateRef.current;
        pendingPage.current = pageNum;
        dispatch({ type: "loading" });
        emit("next", { sql: current.currentSql, pageNum, pageSize: current.pageSize });
    }, [blockedByChanges]);

    const refresh = useCallback(() => changePage(stateRef.current.pageNum), [changePage]);

    const changeSettings = useCallback((next: GridSettings) => {
        setSettings(next);
        emit("saveGridSettings", next);
    }, []);

    const changeHiddenColumns = useCallback((hidden: string[]) => {
        const current = settingsRef.current;
        const tableKey = stateRef.current.meta?.table ?? "";
        const hiddenColumns = { ...current.hiddenColumns };
        if (hidden.length) hiddenColumns[tableKey] = hidden; else delete hiddenColumns[tableKey];
        changeSettings({ ...current, hiddenColumns });
    }, [changeSettings]);

    const changePageSize = useCallback((pageSize: number) => {
        // also becomes the default LIMIT of new table queries
        emit("changePageSize", pageSize);
        if (blockedByChanges()) return;
        dispatch({ type: "pageSize", pageSize });
        pendingPage.current = 1;
        dispatch({ type: "loading" });
        emit("next", { sql: stateRef.current.currentSql, pageNum: 1, pageSize });
    }, [blockedByChanges]);

    const save = useCallback(() => {
        gridApi.current?.stopEditing();
        // let the stopped editor commit its value before collecting changes
        setTimeout(() => {
            const current = stateRef.current;
            if (!current.meta?.table || current.saving) return;
            const statements = buildSaveStatements(current.rows, current.columns, current.meta.table, pkColumns);
            if (!statements.length) return;
            pendingWrite.current = "save";
            dispatch({ type: "saving" });
            emit("saveModify", statements.join("\n"));
        });
    }, [pkColumns]);

    const selectedIds = () => (gridApi.current?.getSelectedRows() ?? []).map((row) => row.id);

    const addRow = () => {
        const [id] = createRowIds(1);
        focusRowId.current = id;
        dispatch({ type: "addRow", id });
    };

    const openInsertDialog = () => {
        if (blockedByChanges()) return;
        setInsertUi({ inserting: false, error: "" });
    };

    const insertRow = (values: Record<string, CellValue | undefined>) => {
        const current = stateRef.current;
        if (!current.meta?.table) return;
        const [statement] = buildSaveStatements([{ id: "insert", status: "new", orig: {}, cur: values }], current.columns, current.meta.table, pkColumns);
        pendingWrite.current = "insert";
        setInsertUi({ inserting: true, error: "" });
        emit("saveModify", statement);
    };

    const openImport = () => {
        if (blockedByChanges()) return;
        setImportUi({ importing: false });
    };

    const runImport = (option: ImportOption) => {
        const current = stateRef.current;
        if (!current.meta?.table) return;
        setImportUi({ importing: true });
        emit("import", {
            option,
            table: current.meta.table,
            columns: current.columns.map((c) => c.name),
            primaryKeys: pkColumns,
            temporalColumns: Object.fromEntries(current.columns.filter((c) => c.temporal).map((c) => [c.name, c.temporal])),
        });
    };

    const duplicate = () => {
        let ids = selectedIds();
        const focused = gridApi.current?.getFocusedCell();
        if (!ids.length && focused) {
            const node = gridApi.current?.getDisplayedRowAtIndex(focused.rowIndex);
            if (node?.data) ids = [node.data.id];
        }
        if (!ids.length) {
            dispatch({ type: "message", message: { kind: "warning", text: "Select the rows to duplicate." } });
            return;
        }
        const newIds = createRowIds(ids.length);
        focusRowId.current = newIds[0];
        dispatch({ type: "duplicate", ids, newIds });
    };

    const toggleDelete = () => {
        const ids = selectedIds();
        if (!ids.length) {
            dispatch({ type: "message", message: { kind: "warning", text: settingsRef.current.controllerColumn ? "Select the rows to delete with the checkboxes." : "Select the rows to delete (click, Ctrl/Shift+click)." } });
            return;
        }
        dispatch({ type: "toggleDelete", ids });
        gridApi.current?.deselectAll();
    };

    // ------------------------------------------------------------ foreign keys, explain, saved views, tabs
    const openForeign = useCallback((column: Column, value: CellValue) => {
        if (!column.fk) return;
        emit("openForeign", { ...column.fk, value });
    }, []);
    const openForeignRef = useRef(openForeign);

    const runExplain = useCallback((analyze: boolean) => {
        const current = stateRef.current;
        const sql = (current.currentSql || current.sqlText).trim();
        if (!sql) return;
        setExplain({ open: true, result: null });
        emit("explain", { sql, analyze });
    }, []);

    const storeViews = (views: SavedView[]) => {
        setSavedViews(views);
        emit("saveSavedViews", { table: stateRef.current.meta?.table, views });
    };
    const saveView = (name: string) => {
        const current = stateRef.current;
        const views = (savedViews ?? []).filter((v) => v.name !== name);
        storeViews([...views, { name, filters: current.filters, sort: current.sort }]);
        dispatch({ type: "message", message: { kind: "success", text: `Saved "${name}".` } });
    };

    const switchTab = (next: Tab) => {
        setTab(next);
        const table = stateRef.current.meta?.table;
        if (next !== "data" && table && tableInfo?.table !== table) {
            setTableInfo({ table });
            emit("tableInfo", { table });
        }
    };
    const reloadTableInfo = () => {
        const table = stateRef.current.meta?.table;
        if (!table) return;
        setTableInfo({ table });
        emit("tableInfo", { table });
    };

    // ------------------------------------------------------------ cell range, copy, paste
    const dataColumnsInView = () => (gridApi.current?.getAllDisplayedColumns() ?? []).map((c) => c.getColId()).filter(isDataColumn);

    const setRange = (anchor: CellPos, focus: CellPos) => {
        const prev = range.current;
        range.current = { anchor, focus };
        const multi = (r: typeof prev) => !!r && (r.anchor.row !== r.focus.row || r.anchor.col !== r.focus.col);
        if (multi(prev) || multi(range.current)) {
            displayedCols.current = dataColumnsInView();
            gridApi.current?.refreshCells({ force: true, suppressFlash: true });
        }
    };

    const cellPos = (rowIndex: number | null | undefined, colId: string | undefined): CellPos | null => {
        if (rowIndex == null || !colId || !isDataColumn(colId)) return null;
        const cols = dataColumnsInView();
        displayedCols.current = cols;
        const col = cols.indexOf(colId);
        return col < 0 ? null : { row: rowIndex, col };
    };

    /** the selected block (range, else the focused cell) as rows of grid rows x column names */
    const selectionBlock = (): { rows: GridRow[]; columns: string[] } | null => {
        const api = gridApi.current;
        if (!api) return null;
        let r = range.current;
        if (!r) {
            const focused = api.getFocusedCell();
            const pos = focused ? cellPos(focused.rowIndex, focused.column.getColId()) : null;
            if (!pos) return null;
            r = { anchor: pos, focus: pos };
        }
        const cols = dataColumnsInView();
        const [r1, r2] = [Math.min(r.anchor.row, r.focus.row), Math.max(r.anchor.row, r.focus.row)];
        const [c1, c2] = [Math.min(r.anchor.col, r.focus.col), Math.max(r.anchor.col, r.focus.col)];
        const rows: GridRow[] = [];
        for (let i = r1; i <= r2; i++) {
            const data = api.getDisplayedRowAtIndex(i)?.data;
            if (data) rows.push(data);
        }
        return { rows, columns: cols.slice(c1, c2 + 1) };
    };

    const copyAs = (format: "tsv" | "csv" | "json" | "insert" | "update" | "names" | "value") => {
        const block = selectionBlock();
        if (!block) return;
        const current = stateRef.current;
        const values = block.rows.map((row) => block.columns.map((c) => row.cur[c]));
        const table = current.meta?.table ?? "";
        let text = "";
        switch (format) {
            case "value": text = values[0]?.[0] ?? ""; break;
            case "tsv": text = values.length === 1 && values[0].length === 1 ? values[0][0] ?? "" : toTsv(values); break;
            case "csv": text = toCsv(block.columns, values); break;
            case "json": text = toJson(block.columns, values); break;
            case "insert": text = toInsert(table, block.columns, values); break;
            case "update": text = toUpdate(table, block.columns, values, pkColumns, block.rows.map((row) => pkColumns.map((pk) => row.orig[pk] ?? row.cur[pk]))); break;
            case "names": text = block.columns.join(", "); break;
        }
        emit("copy", text);
        const cells = block.rows.length * block.columns.length;
        if (cells > 1) dispatch({ type: "message", message: { kind: "success", text: `Copied ${block.rows.length} row(s) × ${block.columns.length} column(s) as ${format.toUpperCase()}.` } });
    };

    /** pastes a TSV block (Excel, Sheets, this grid) at the selection; rows beyond the end become new rows */
    const pasteText = (text: string) => {
        const api = gridApi.current;
        const current = stateRef.current;
        if (!api || !text) return;
        if (!editable || settingsRef.current.viewType !== "default") {
            dispatch({ type: "message", message: { kind: "warning", text: reason || "Switch the view type to Default to paste." } });
            return;
        }
        const block = parseTsv(text);
        const r = range.current ?? (() => {
            const focused = api.getFocusedCell();
            const pos = focused ? cellPos(focused.rowIndex, focused.column.getColId()) : null;
            return pos ? { anchor: pos, focus: pos } : null;
        })();
        if (!r) {
            dispatch({ type: "message", message: { kind: "warning", text: "Click a cell first, then paste." } });
            return;
        }
        const cols = dataColumnsInView();
        const top = Math.min(r.anchor.row, r.focus.row);
        const left = Math.min(r.anchor.col, r.focus.col);
        // one value into a larger selection fills the selection (like Excel)
        const single = block.length === 1 && block[0].length === 1;
        const height = single ? Math.abs(r.anchor.row - r.focus.row) + 1 : block.length;
        const width = single ? Math.abs(r.anchor.col - r.focus.col) + 1 : Math.max(...block.map((b) => b.length));
        const byName = new Map(current.columns.map((c) => [c.name, c] as const));
        const edits: { id: string; column: string; value: CellValue }[] = [];
        const newRows: { id: string; cur: Record<string, CellValue | undefined> }[] = [];
        let skipped = 0;
        const toValue = (raw: string): CellValue => (raw === "" || raw === NULL_LABEL ? null : raw);
        for (let i = 0; i < height; i++) {
            const rowIndex = top + i;
            const data = rowIndex < api.getDisplayedRowCount() ? api.getDisplayedRowAtIndex(rowIndex)?.data : undefined;
            const cur: Record<string, CellValue | undefined> = {};
            for (let j = 0; j < width; j++) {
                const colId = cols[left + j];
                const column = colId ? byName.get(colId) : undefined;
                const raw = single ? block[0][0] : block[i]?.[j];
                if (!column || raw === undefined) continue;
                if (column.editor === "none" || data?.status === "deleted") { skipped++; continue; }
                if (data) edits.push({ id: data.id, column: column.name, value: toValue(raw) });
                else if (raw !== "") cur[column.name] = toValue(raw);
            }
            if (!data && Object.keys(cur).length) newRows.push({ id: createRowIds(1)[0], cur });
        }
        if (!edits.length && !newRows.length) return;
        dispatch({ type: "editMany", edits, newRows });
        const parts = [`Pasted ${edits.length + newRows.reduce((n, r) => n + Object.keys(r.cur).length, 0)} cell(s)`];
        if (newRows.length) parts.push(`${newRows.length} new row(s)`);
        if (skipped) parts.push(`${skipped} skipped (deleted rows / binary columns)`);
        dispatch({ type: "message", message: { kind: "success", text: `${parts.join(", ")}. Save with ✓.` } });
    };
    const pasteRef = useRef(pasteText);
    pasteRef.current = pasteText;
    const copyRef = useRef(copyAs);
    copyRef.current = copyAs;

    const setNullInSelection = () => {
        const block = selectionBlock();
        if (!block || !editable) return;
        const byName = new Map(stateRef.current.columns.map((c) => [c.name, c] as const));
        const edits = block.rows.filter((row) => row.status !== "deleted").flatMap((row) => block.columns
            .filter((c) => byName.get(c)?.editor !== "none")
            .map((c) => ({ id: row.id, column: c, value: null as CellValue })));
        dispatch({ type: "editMany", edits });
    };

    // paste anywhere in the data grid (the clipboard API is not available in webviews, the paste event is)
    useEffect(() => {
        const onPaste = (event: ClipboardEvent) => {
            const target = event.target as HTMLElement | null;
            if (!target?.closest?.(".grid-main") || target.closest("input, textarea, select")) return;
            if (gridApi.current?.getEditingCells().length) return;
            const text = event.clipboardData?.getData("text/plain");
            if (!text) return;
            event.preventDefault();
            pasteRef.current(text);
        };
        const onUp = () => { dragging.current = false; };
        document.addEventListener("paste", onPaste);
        // capture phase: the grid stops mouseup from bubbling
        window.addEventListener("mouseup", onUp, true);
        return () => {
            document.removeEventListener("paste", onPaste);
            window.removeEventListener("mouseup", onUp, true);
        };
    }, []);

    // AG Grid delivers cell events asynchronously (after the mouse/keys are released), so the range follows DOM events
    const gridMainRef = useRef<HTMLDivElement>(null);
    const extendOnFocus = useRef(false);
    useEffect(() => {
        const root = gridMainRef.current;
        if (!root) return;
        const posOf = (target: EventTarget | null): CellPos | null => {
            const el = target as HTMLElement | null;
            const cellEl = el?.closest?.(".ag-cell") as HTMLElement | null;
            const rowEl = cellEl?.closest(".ag-row") as HTMLElement | null;
            const rowIndex = rowEl?.getAttribute("row-index");
            return cellEl && rowIndex != null ? cellPos(Number(rowIndex), cellEl.getAttribute("col-id") ?? undefined) : null;
        };
        const onDown = (event: MouseEvent) => {
            if (event.button !== 0 || (event.target as HTMLElement).closest(".fk-link, .expand-button, .ag-cell-inline-editing")) return;
            const pos = posOf(event.target);
            if (!pos) return;
            dragging.current = true;
            if (event.shiftKey && range.current) setRange(range.current.anchor, pos);
            else setRange(pos, pos);
        };
        const onOver = (event: MouseEvent) => {
            if (!dragging.current || !range.current) return;
            if (!(event.buttons & 1)) { dragging.current = false; return; }
            const pos = posOf(event.target);
            if (pos && (pos.row !== range.current.focus.row || pos.col !== range.current.focus.col)) setRange(range.current.anchor, pos);
        };
        const onKey = (event: KeyboardEvent) => {
            if (event.key.startsWith("Arrow") || event.key === "Home" || event.key === "End" || event.key.startsWith("Page")) extendOnFocus.current = event.shiftKey;
        };
        root.addEventListener("mousedown", onDown, true);
        root.addEventListener("mouseover", onOver, true);
        root.addEventListener("keydown", onKey, true);
        return () => {
            root.removeEventListener("mousedown", onDown, true);
            root.removeEventListener("mouseover", onOver, true);
            root.removeEventListener("keydown", onKey, true);
        };
    }, []);

    const onCellFocused = useCallback((event: CellFocusedEvent<GridRow>) => {
        const colId = typeof event.column === "string" ? event.column : event.column?.getColId();
        const pos = cellPos(event.rowIndex, colId ?? undefined);
        if (!pos) return;
        const extend = extendOnFocus.current;
        extendOnFocus.current = false;
        // Shift+arrows extend the range from its anchor; a click already set the range
        if (extend && range.current) setRange(range.current.anchor, pos);
        else if (!range.current || range.current.focus.row !== pos.row || range.current.focus.col !== pos.col) setRange(pos, pos);
    }, []);

    const inRange = (rowIndex: number | null, colId: string | undefined) => {
        const r = range.current;
        if (!r || rowIndex == null || !colId || (r.anchor.row === r.focus.row && r.anchor.col === r.focus.col)) return false;
        const col = displayedCols.current.indexOf(colId);
        return rowIndex >= Math.min(r.anchor.row, r.focus.row) && rowIndex <= Math.max(r.anchor.row, r.focus.row)
            && col >= Math.min(r.anchor.col, r.focus.col) && col <= Math.max(r.anchor.col, r.focus.col);
    };
    const inRangeRef = useRef(inRange);
    inRangeRef.current = inRange;

    const onCellContextMenu = useCallback((event: CellContextMenuEvent<GridRow>) => {
        const mouse = event.event as MouseEvent | undefined;
        if (!mouse) return;
        const colId = event.column.getColId();
        const pos = cellPos(event.rowIndex, colId);
        if (pos && !inRangeRef.current(event.rowIndex, colId)) setRange(pos, pos);
        const current = stateRef.current;
        const column = current.columns.find((c) => c.name === colId);
        const row = event.data;
        const value = row && column ? row.cur[column.name] : undefined;
        const canEdit = editableRef.current;
        const items: MenuItem[] = [
            { label: "Copy", icon: "copy", shortcut: "Ctrl+C", onClick: () => copyRef.current("tsv") },
            {
                label: "Copy as", icon: "files", children: [
                    { label: "CSV (with header)", onClick: () => copyRef.current("csv") },
                    { label: "JSON", onClick: () => copyRef.current("json") },
                    { label: "INSERT statements", onClick: () => copyRef.current("insert") },
                    { label: "UPDATE statements", disabled: !pkColumns.length, onClick: () => copyRef.current("update") },
                    { label: "TSV (Excel)", onClick: () => copyRef.current("tsv") },
                    { label: "Column names", onClick: () => copyRef.current("names") },
                ],
            },
            { label: "Paste", icon: "clippy", shortcut: "Ctrl+V", disabled: !canEdit, onClick: () => dispatch({ type: "message", message: { kind: "warning", text: "Press Ctrl+V in the grid to paste (webviews cannot read the clipboard from a menu)." } }) },
            { label: "Set NULL", icon: "circle-slash", disabled: !canEdit, onClick: setNullInSelectionRef.current },
            ...(column && value !== undefined ? [{
                label: value === null ? `Filter: ${column.name} IS NULL` : `Filter: ${column.name} = ${value.length > 30 ? value.slice(0, 30) + "…" : value}`,
                icon: "filter", separator: true, disabled: !isSelectQuery(current.parts.base),
                onClick: () => applyQuery({ ...stateRef.current.filters, [column.name]: value === null ? { op: "null", value: "" } : { op: "=", value } }, stateRef.current.sort),
            } as MenuItem] : []),
            ...(column?.fk && value != null && row?.status !== "new" ? [{ label: `Open referenced ${column.fk.table}`, icon: "link-external", onClick: () => openForeignRef.current(column, value) } as MenuItem] : []),
            ...(row ? [{ label: "Open row as form", icon: "chevron-right", separator: !column?.fk, onClick: () => setDetailRowId(row.id) } as MenuItem] : []),
            { label: "Duplicate row(s)", icon: "copy", separator: true, disabled: !canEdit, onClick: () => duplicateRowsRef.current() },
            { label: "Delete / restore row(s)", icon: "trash", disabled: !canEdit, onClick: () => deleteRowsRef.current() },
        ];
        setMenu({ x: mouse.clientX, y: mouse.clientY, items });
    }, [applyQuery, pkColumns]);

    const editableRef = useRef(editable);
    editableRef.current = editable && settings.viewType === "default";
    const setNullInSelectionRef = useRef(setNullInSelection);
    setNullInSelectionRef.current = setNullInSelection;
    const blockRowIds = () => (selectionBlock()?.rows ?? []).map((row) => row.id);
    const duplicateRowsRef = useRef(() => {});
    duplicateRowsRef.current = () => {
        const ids = blockRowIds();
        if (!ids.length) return;
        const newIds = createRowIds(ids.length);
        focusRowId.current = newIds[0];
        dispatch({ type: "duplicate", ids, newIds });
    };
    const deleteRowsRef = useRef(() => {});
    deleteRowsRef.current = () => {
        const ids = blockRowIds();
        if (ids.length) dispatch({ type: "toggleDelete", ids });
    };

    // Ctrl+S saves
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
                event.preventDefault();
                save();
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [save]);

    // ------------------------------------------------------------ auto refresh
    const dialogOpen = !!insertUi || !!importUi || exportState !== "closed" || !!filterUi;
    const dialogOpenRef = useRef(dialogOpen);
    dialogOpenRef.current = dialogOpen;
    useEffect(() => {
        if (!autoRefresh) return;
        const timer = setInterval(() => {
            const current = stateRef.current;
            // never throw away the user's work: skip while something is pending, edited or open
            if (document.hidden || current.loading || current.saving || !current.currentSql || dialogOpenRef.current) return;
            if (current.rows.some((row) => isRowDirty(row, current.columns))) return;
            if (gridApi.current?.getEditingCells().length) return;
            silentPage.current = true;
            pendingPage.current = current.pageNum;
            emit("next", { sql: current.currentSql, pageNum: current.pageNum, pageSize: current.pageSize });
        }, autoRefresh * 1000);
        return () => clearInterval(timer);
    }, [autoRefresh]);

    // ------------------------------------------------------------ header (sort / filter)
    const headerContext = useMemo<HeaderContextValue>(() => ({
        sort: state.sort,
        filters: state.filters,
        queryable,
        showTypes: settings.showTypes,
        onSort: (column) => {
            const current = stateRef.current.sort;
            const next: SortState | null = current?.column !== column ? { column, dir: "ASC" } : current.dir === "ASC" ? { column, dir: "DESC" } : null;
            applyQuery(stateRef.current.filters, next);
        },
        onOpenFilter: (column, anchor) => setFilterUi({ column, anchor }),
    }), [state.sort, state.filters, queryable, settings.showTypes, applyQuery]);

    // ------------------------------------------------------------ grid
    const alignOf = useCallback((column: Column) => {
        const align = settings.textAlign === "auto" ? (column.numeric ? "right" : "left") : settings.textAlign;
        return `align-${align}`;
    }, [settings.textAlign]);

    const columnDefs = useMemo<ColDef<GridRow>[]>(() => {
        const defs: ColDef<GridRow>[] = state.columns.map((column) => ({
            colId: column.name,
            headerName: column.name,
            headerComponent: ColumnHeader,
            headerComponentParams: { dbColumn: column },
            hide: hiddenColumns.includes(column.name),
            width: Math.round(column.width * widthScaleOf(settings)),
            resizable: true,
            sortable: false,
            suppressHeaderMenuButton: true,
            valueGetter: (params) => params.data?.cur[column.name],
            valueSetter: (params: ValueSetterParams<GridRow>) => {
                const raw = params.newValue;
                const value: CellValue = raw === undefined || raw === null || raw === "" || raw === NULL_LABEL ? null : String(raw);
                if (params.data) dispatch({ type: "edit", id: params.data.id, column: column.name, value });
                return false;
            },
            editable: (params) => editable && column.editor !== "none" && params.data?.status !== "deleted",
            cellEditor: column.editor === "select" ? "agSelectCellEditor" : column.editor === "largeText" ? "agLargeTextCellEditor" : "agTextCellEditor",
            cellEditorParams: column.editor === "select" ? { values: column.options } : column.editor === "largeText" ? { maxLength: 10_000_000, rows: 10, cols: 60 } : undefined,
            cellEditorPopup: column.editor === "largeText",
            cellRenderer: CellRenderer,
            cellRendererParams: { dbColumn: column, onOpenForeign: (c: Column, v: CellValue) => openForeignRef.current(c, v) },
            cellClass: alignOf(column),
            cellClassRules: {
                "cell-changed": (params) => !!params.data && params.data.status === "clean" && isCellChanged(params.data, column.name),
                "cell-range": (params) => inRangeRef.current(params.rowIndex, column.name),
            },
        }));
        defs.unshift({
            colId: "__expand",
            headerName: "",
            width: 30,
            pinned: "left",
            lockPosition: "left",
            resizable: false,
            sortable: false,
            suppressMovable: true,
            suppressHeaderMenuButton: true,
            suppressNavigable: true,
            cellClass: "expand-cell",
            cellRenderer: ExpandRenderer,
            cellRendererParams: { onExpand: (id: string) => setDetailRowId(id) },
        });
        if (settings.rowNumbers) {
            defs.unshift({
                colId: "__rowNumber",
                headerName: "#",
                width: 56,
                pinned: "left",
                lockPosition: "left",
                resizable: false,
                sortable: false,
                suppressMovable: true,
                suppressHeaderMenuButton: true,
                cellClass: "row-number",
                headerClass: "row-number-header",
                valueGetter: (params) => (params.data?.status === "new" ? "+" : (params.node?.rowIndex ?? 0) + 1 + (stateRef.current.pageNum - 1) * stateRef.current.pageSize),
            });
        }
        return defs;
    }, [state.columns, editable, settings, hiddenColumns, alignOf]);

    const detailIndex = detailRowId ? state.rows.findIndex((row) => row.id === detailRowId) : -1;
    const detailRow = detailIndex >= 0 ? state.rows[detailIndex] : null;
    const isTable = !!state.meta?.table && state.meta.tableCount === 1;

    const rowSelection = useMemo<RowSelectionOptions<GridRow>>(() => (settings.controllerColumn
        ? { mode: "multiRow", checkboxes: true, headerCheckbox: true, enableClickSelection: false }
        : { mode: "multiRow", checkboxes: false, headerCheckbox: false, enableClickSelection: true }), [settings.controllerColumn]);

    const rowClassRules = useMemo<RowClassRules<GridRow>>(() => ({
        "row-new": (params) => params.data?.status === "new",
        "row-deleted": (params) => params.data?.status === "deleted",
    }), []);

    const getRowId = useCallback((params: GetRowIdParams<GridRow>) => params.data.id, []);

    const onRowDataUpdated = useCallback(() => {
        const id = focusRowId.current;
        const api = gridApi.current;
        if (id == null || !api) return;
        focusRowId.current = null;
        const node = api.getRowNode(id);
        const hidden = settingsRef.current.hiddenColumns[stateRef.current.meta?.table ?? ""] ?? [];
        const candidates = stateRef.current.columns.filter((c) => !hidden.includes(c.name));
        const firstEditable = candidates.find((c) => c.editor !== "none" && !c.isPk) ?? candidates[0];
        if (node?.rowIndex != null && firstEditable) {
            api.ensureIndexVisible(node.rowIndex);
            api.setFocusedCell(node.rowIndex, firstEditable.name);
            api.startEditingCell({ rowIndex: node.rowIndex, colKey: firstEditable.name });
        }
    }, []);

    const onCellKeyDown = useCallback((event: CellKeyDownEvent<GridRow>) => {
        const keyboard = event.event as KeyboardEvent | undefined;
        if (!keyboard || event.api.getEditingCells().length) return;
        if ((keyboard.ctrlKey || keyboard.metaKey) && keyboard.key.toLowerCase() === "c") {
            keyboard.preventDefault();
            copyRef.current("tsv");
        }
        // Shift+Space opens the row as a form
        if (keyboard.shiftKey && keyboard.key === " " && event.data) {
            keyboard.preventDefault();
            setDetailRowId(event.data.id);
        }
    }, []);

    // ------------------------------------------------------------ alternative views (read-only)
    const jsonText = useMemo(() => {
        if (settings.viewType !== "json") return "";
        const records = state.rows.filter((row) => row.status !== "new").map((row) => {
            const record: Record<string, CellValue | undefined> = {};
            for (const column of visibleColumns) record[column.name] = row.cur[column.name] ?? null;
            return record;
        });
        return JSON.stringify(records, null, 2);
    }, [settings.viewType, state.rows, visibleColumns]);

    const reverse = useMemo(() => {
        if (settings.viewType !== "reverse") return null;
        const records = state.rows.filter((row) => row.status !== "new").slice(0, MAX_REVERSE_RECORDS);
        const rows = visibleColumns.map((column) => {
            const row: Record<string, unknown> = { __column: column.name, __type: column.type };
            records.forEach((record, index) => { row[`r${index}`] = record.cur[column.name]; });
            return row;
        });
        const defs: ColDef[] = [
            { field: "__column", headerName: "Column", pinned: "left", width: 180, cellClass: "reverse-column", sortable: false, suppressMovable: true },
            ...records.map((_, index): ColDef => ({
                field: `r${index}`,
                headerName: String(index + 1 + (state.pageNum - 1) * state.pageSize),
                width: 160,
                sortable: false,
                cellRenderer: (params: ICellRendererParams) => (params.value == null ? <span className="cell-null">{NULL_LABEL}</span> : <span>{params.value}</span>),
            })),
        ];
        return { rows, defs, truncated: state.rows.length > MAX_REVERSE_RECORDS };
    }, [settings.viewType, state.rows, visibleColumns, state.pageNum, state.pageSize]);

    const filterColumn = filterUi ? state.columns.find((c) => c.name === filterUi.column) : undefined;

    return (
        <div className="app">
            {isTable && (
                <div className="tabs">
                    {(["data", "properties", "ddl", "er"] as Tab[]).map((t) => (
                        <button key={t} className={`tab ${tab === t ? "active" : ""}`} onClick={() => switchTab(t)}>
                            {t === "er" ? "ER DIAGRAM" : t.toUpperCase()}
                        </button>
                    ))}
                    <div className="spacer" />
                    {connection.remark && <span className={`remark remark-${(connection.color || { dev: "green", test: "yellow", prod: "red" }[connection.remark.toLowerCase()] || "")}`}>{connection.remark}</span>}
                    {tab !== "data" && <button className="icon-button" title="Reload" onClick={reloadTableInfo}><i className="codicon codicon-refresh" /></button>}
                </div>
            )}
            {tab !== "data" && (
                <div className="tab-pane">
                    {!tableInfo?.info && !tableInfo?.error && <div className="muted info-empty">Loading {state.meta?.table}…</div>}
                    {tableInfo?.error && <div className="message error"><pre>{tableInfo.error}</pre></div>}
                    {tableInfo?.info && tab === "properties" && <PropertiesView info={tableInfo.info} onOpenTable={(schema, table) => emit("openTable", { schema, table })} />}
                    {tableInfo?.info && tab === "ddl" && (
                        <DdlView ddl={tableInfo.info.ddl} onCopy={() => { emit("copy", tableInfo.info!.ddl); dispatch({ type: "message", message: { kind: "success", text: "DDL copied." } }); }} onOpenInEditor={() => emit("openSql", { sql: tableInfo.info!.ddl })} />
                    )}
                    {tableInfo?.info && tab === "er" && (
                        <ErView info={tableInfo.info} onOpenTable={(schema, table) => emit("openTable", { schema, table })} onCopySvg={(svg) => emit("copy", svg)} />
                    )}
                </div>
            )}
            <div className="tab-pane" style={{ display: tab === "data" ? undefined : "none" }}>
            <textarea
                className="sql-editor"
                spellCheck={false}
                value={state.sqlText}
                rows={Math.min(5, Math.max(1, state.sqlText.split("\n").length))}
                onChange={(event) => dispatch({ type: "sqlText", sql: event.target.value })}
                onKeyDown={(event) => {
                    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
                        event.preventDefault();
                        execute(state.sqlText);
                    }
                }}
            />
            <Toolbar
                search={search}
                onSearch={setSearch}
                editable={editable && settings.viewType === "default"}
                readOnlyReason={settings.viewType !== "default" ? "Switch the view type to Default to edit." : reason}
                changeCount={changeCount}
                saving={state.saving}
                costTime={state.costTime}
                showCostTime={settings.showCostTime}
                pageNum={state.pageNum}
                pageSize={state.pageSize}
                total={state.total}
                rowCount={state.rows.filter((row) => row.status !== "new").length}
                autoRefresh={autoRefresh}
                viewSettingsOpen={!!settingsAnchor}
                onViewSettings={(anchor) => setSettingsAnchor(settingsAnchor ? null : anchor)}
                onAdd={addRow}
                onInsertDialog={openInsertDialog}
                onDuplicate={duplicate}
                onDelete={toggleDelete}
                onSave={save}
                onRevert={() => dispatch({ type: "revert" })}
                onRefresh={refresh}
                onAutoRefresh={setAutoRefresh}
                onImport={openImport}
                onExport={() => setExportState("open")}
                onRun={() => execute(state.sqlText)}
                onPage={changePage}
                savedViews={isTable && queryable ? savedViews ?? [] : null}
                activeFilterCount={Object.keys(state.filters).length}
                sorted={!!state.sort}
                onApplyView={(view) => applyQuery(view.filters, view.sort)}
                onSaveView={saveView}
                onDeleteView={(name) => storeViews((savedViews ?? []).filter((v) => v.name !== name))}
                onClearFilters={() => applyQuery({}, null)}
                onExplain={() => runExplain(true)}
            />
            {state.message && (
                <div className={`message ${state.message.kind}`}>
                    <pre>{state.message.text}</pre>
                    <button className="icon-button" title="Close" onClick={() => dispatch({ type: "message", message: null })}>
                        <i className="codicon codicon-close" />
                    </button>
                </div>
            )}
            {explain.open && (
                <ExplainView
                    result={explain.result}
                    onRerun={runExplain}
                    onCopy={(text) => emit("copy", text)}
                    onClose={() => setExplain({ open: false, result: null })}
                />
            )}
            {settings.viewType === "json" && !explain.open && (
                <div className="json-view">
                    <button className="icon-button json-copy" title="Copy JSON" onClick={() => emit("copy", jsonText)}><i className="codicon codicon-copy" /></button>
                    <pre>{jsonText}</pre>
                </div>
            )}
            {reverse && !explain.open && (
                <div className="grid">
                    {reverse.truncated && <div className="view-note">Showing the first {MAX_REVERSE_RECORDS} rows of this page.</div>}
                    <AgGridReact
                        theme={theme}
                        rowData={reverse.rows}
                        columnDefs={reverse.defs}
                        loading={state.loading}
                        quickFilterText={search}
                        suppressMovableColumns={true}
                        overlayNoRowsTemplate={state.meta ? "No rows" : " "}
                    />
                </div>
            )}
            <div className="grid-row" style={{ display: settings.viewType === "default" && !explain.open ? undefined : "none" }}>
            <div className="grid grid-main" ref={gridMainRef}>
                <HeaderContext.Provider value={headerContext}>
                    <AgGridReact<GridRow>
                        theme={theme}
                        rowData={state.rows}
                        columnDefs={columnDefs}
                        getRowId={getRowId}
                        rowClassRules={rowClassRules}
                        loading={state.loading || state.saving}
                        quickFilterText={search}
                        rowSelection={rowSelection}
                        selectionColumnDef={{ width: 44, pinned: "left" }}
                        suppressMovableColumns={!settings.draggableColumns}
                        singleClickEdit={false}
                        stopEditingWhenCellsLoseFocus={true}
                        enterNavigatesVerticallyAfterEdit={true}
                        suppressColumnVirtualisation={false}
                        animateRows={false}
                        onGridReady={(event: GridReadyEvent<GridRow>) => { gridApi.current = event.api; }}
                        onRowDataUpdated={onRowDataUpdated}
                        onCellKeyDown={onCellKeyDown}
                        onCellFocused={onCellFocused}
                        onCellContextMenu={onCellContextMenu}
                        preventDefaultOnContextMenu={true}
                        onSortChanged={() => { range.current = null; }}
                        overlayNoRowsTemplate={state.meta ? "No rows" : " "}
                    />
                </HeaderContext.Provider>
            </div>
            {detailRow && (
                <RowDetail
                    row={detailRow}
                    index={detailIndex}
                    count={state.rows.length}
                    columns={visibleColumns}
                    editable={editable}
                    onEdit={(column, value) => dispatch({ type: "edit", id: detailRow.id, column, value })}
                    onNavigate={(delta) => {
                        const next = state.rows[detailIndex + delta];
                        if (!next) return;
                        setDetailRowId(next.id);
                        const node = gridApi.current?.getRowNode(next.id);
                        if (node?.rowIndex != null) gridApi.current?.ensureIndexVisible(node.rowIndex);
                    }}
                    onOpenForeign={openForeign}
                    onClose={() => setDetailRowId(null)}
                />
            )}
            </div>
            </div>
            {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
            {filterUi && (
                <FilterPopover
                    column={filterUi.column}
                    anchor={filterUi.anchor}
                    current={state.filters[filterUi.column]}
                    options={filterColumn?.editor === "select" ? filterColumn.options : undefined}
                    onClose={() => setFilterUi(null)}
                    onApply={(filter) => {
                        const filters = { ...stateRef.current.filters };
                        if (filter) filters[filterUi.column] = filter;
                        else delete filters[filterUi.column];
                        setFilterUi(null);
                        applyQuery(filters, stateRef.current.sort);
                    }}
                />
            )}
            {settingsAnchor && (
                <ViewSettingsPopover
                    anchor={settingsAnchor}
                    settings={settings}
                    pageSize={state.pageSize}
                    columns={state.columns.map((c) => c.name)}
                    hiddenColumns={hiddenColumns}
                    onChange={changeSettings}
                    onHiddenColumns={changeHiddenColumns}
                    onPageSize={changePageSize}
                    onClose={() => setSettingsAnchor(null)}
                />
            )}
            {insertUi && (
                <InsertDialog
                    table={table}
                    columns={state.columns}
                    inserting={insertUi.inserting}
                    error={insertUi.error}
                    onInsert={insertRow}
                    onClose={() => setInsertUi(null)}
                />
            )}
            {importUi && (
                <ImportDialog
                    table={table}
                    hasPrimaryKey={pkColumns.length > 0}
                    importing={importUi.importing}
                    onImport={runImport}
                    onClose={() => setImportUi(null)}
                />
            )}
            {exportState !== "closed" && (
                <ExportDialog
                    exporting={exportState === "exporting"}
                    onClose={() => setExportState("closed")}
                    onExport={(option) => {
                        setExportState("exporting");
                        emit("export", { option: { ...option, sql: stateRef.current.currentSql, table: stateRef.current.meta?.table } });
                    }}
                />
            )}
        </div>
    );
}
