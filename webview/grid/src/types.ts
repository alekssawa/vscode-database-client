/** Column metadata as produced by the PostgreSQL dialect `showColumns` query. */
export interface ColumnMeta {
    name: string;
    type: string;
    simpleType?: string;
    nullable?: string;
    defaultValue?: string | null;
    comment?: string | null;
    key?: string | null;
    enumValues?: string[] | string | null;
    /** JSON {"schema","table","column"} of a single-column foreign key */
    foreignKey?: string | null;
}

export interface ForeignKeyTarget {
    schema: string;
    table: string;
    column: string;
}

export interface FieldInfo {
    name: string;
    dataTypeID?: number;
}

/** Payload of the `DATA` message sent by src/service/result/query.ts. */
export interface DataResponse {
    sql: string;
    costTime: number;
    data: Record<string, unknown>[];
    fields: FieldInfo[];
    columnList: ColumnMeta[];
    primaryKey?: string;
    primaryKeyList?: ColumnMeta[];
    table?: string | null;
    tableCount?: number;
    pageSize: number;
    total?: number;
    dbType: string;
}

/** Every cell is kept as the text PostgreSQL would accept as a literal, or null. */
export type CellValue = string | null;

export type RowStatus = "clean" | "new" | "deleted";

export interface GridRow {
    /** "pk:<values>" for table rows (stable across reloads), generated otherwise */
    id: string;
    status: RowStatus;
    /** values as loaded from the database (empty for new rows) */
    orig: Record<string, CellValue>;
    /** current values; `undefined` in a new row means "use the column default" */
    cur: Record<string, CellValue | undefined>;
}

export type EditorKind = "text" | "largeText" | "select" | "none";

export interface Column {
    name: string;
    type: string;
    meta?: ColumnMeta;
    isPk: boolean;
    notNull: boolean;
    hasDefault: boolean;
    editor: EditorKind;
    options?: string[];
    width: number;
    /** right-aligned when the text alignment is "auto" */
    numeric: boolean;
    /** date/time column: the insert dialog offers "now" */
    temporal: "date" | "time" | "timestamp" | "timestamptz" | null;
    /** the value opens the referenced row */
    fk: ForeignKeyTarget | null;
}

export type FilterOp = "=" | "<>" | ">" | "<" | ">=" | "<=" | "contains" | "starts" | "null" | "notnull";

export interface ColumnFilter {
    op: FilterOp;
    value: string;
}

export interface SortState {
    column: string;
    dir: "ASC" | "DESC";
}
