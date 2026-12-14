import type { CellValue, Column, ColumnMeta, DataResponse, EditorKind, FieldInfo, GridRow } from "./types";

export const NULL_LABEL = "(NULL)";
export const DEFAULT_LABEL = "(DEFAULT)";

let nextRowId = 1;
export const newRowId = () => `r${nextRowId++}`;

function isBuffer(value: unknown): value is { type: "Buffer"; data: number[] } {
    return typeof value === "object" && value !== null && (value as any).type === "Buffer" && Array.isArray((value as any).data);
}

function quoteArrayItem(text: string): string {
    if (text === "" || /[{}",\\\s]/.test(text) || text.toUpperCase() === "NULL") {
        return `"${text.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
    }
    return text;
}

/** Formats a JS array the way PostgreSQL prints array values, so it can be edited and written back. */
function toPgArray(values: unknown[]): string {
    return `{${values.map((item) => {
        if (item === null || item === undefined) return "NULL";
        if (Array.isArray(item)) return toPgArray(item);
        return quoteArrayItem(toCellValue(item) as string);
    }).join(",")}}`;
}

/** Converts a value received from node-postgres into the text shown and edited in the grid. */
export function toCellValue(value: unknown): CellValue {
    if (value === null || value === undefined) return null;
    if (typeof value === "string") return value;
    if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") return String(value);
    if (Array.isArray(value)) return toPgArray(value);
    if (isBuffer(value)) return "\\x" + value.data.map((b) => b.toString(16).padStart(2, "0")).join("");
    return JSON.stringify(value);
}

/** Shortens PostgreSQL `format_type` output: `character varying(128)` -> `varchar(128)` etc. */
export function shortType(type: string): string {
    return type
        .replace(/^character varying/, "varchar")
        .replace(/^character\b/, "char")
        .replace(/^timestamp(\(\d+\))? without time zone/, "timestamp$1")
        .replace(/^timestamp(\(\d+\))? with time zone/, "timestamptz$1")
        .replace(/^time(\(\d+\))? without time zone/, "time$1")
        .replace(/^time(\(\d+\))? with time zone/, "timetz$1")
        .replace(/^double precision/, "float8")
        .replace(/^bit varying/, "varbit");
}

/** Type names for result columns that do not belong to a known table (joins, expressions). */
const OID_TYPES: Record<number, string> = {
    16: "boolean", 17: "bytea", 18: "char", 19: "name", 20: "int8", 21: "int2", 23: "int4", 25: "text", 26: "oid",
    114: "json", 700: "float4", 701: "float8", 790: "money", 869: "inet", 1000: "boolean[]", 1007: "int4[]",
    1009: "text[]", 1015: "varchar[]", 1016: "int8[]", 1042: "bpchar", 1043: "varchar", 1082: "date", 1083: "time",
    1114: "timestamp", 1184: "timestamptz", 1186: "interval", 1266: "timetz", 1700: "numeric", 2950: "uuid", 3802: "jsonb",
};

function parseEnumValues(values: ColumnMeta["enumValues"]): string[] {
    if (!values) return [];
    if (Array.isArray(values)) return values;
    return values.replace(/^\{|\}$/g, "").split(",").filter(Boolean).map((v) => v.replace(/^"|"$/g, ""));
}

function editorFor(simpleType: string, meta: ColumnMeta | undefined, nullable: boolean): { editor: EditorKind; options?: string[] } {
    const nullOption = nullable ? [NULL_LABEL] : [];
    const enumValues = parseEnumValues(meta?.enumValues);
    if (enumValues.length) return { editor: "select", options: [...enumValues, ...nullOption] };
    if (simpleType === "boolean") return { editor: "select", options: ["true", "false", ...nullOption] };
    if (simpleType === "bytea") return { editor: "none" };
    if (/^(text|json|jsonb|xml)$/.test(simpleType)) return { editor: "largeText" };
    return { editor: "text" };
}

function computeWidth(name: string, type: string, rows: Record<string, unknown>[]): number {
    let longest = Math.max(name.length + 4, type.length);
    for (const row of rows.slice(0, 30)) {
        const text = toCellValue(row[name]);
        longest = Math.max(longest, text === null ? NULL_LABEL.length : text.length);
    }
    return Math.round(Math.min(340, Math.max(90, longest * 7.5 + 44)));
}

function parseForeignKey(value: ColumnMeta["foreignKey"]): Column["fk"] {
    if (!value) return null;
    try {
        const fk = typeof value === "string" ? JSON.parse(value) : value;
        return fk && fk.table && fk.column ? { schema: fk.schema || "", table: fk.table, column: fk.column } : null;
    } catch {
        return null;
    }
}

export function buildColumns(res: DataResponse): Column[] {
    const metaByName = new Map((res.columnList || []).map((c) => [c.name, c] as const));
    const pkNames = new Set((res.primaryKeyList || []).map((c) => c.name));
    const fields: FieldInfo[] = res.fields?.length ? res.fields : (res.columnList || []).map((c) => ({ name: c.name }));
    return fields.filter((f) => f && f.name).map((field) => {
        const meta = metaByName.get(field.name);
        const type = meta ? shortType(meta.type || meta.simpleType || "") : (field.dataTypeID != null && OID_TYPES[field.dataTypeID]) || "";
        const simpleType = (meta?.simpleType || type).toLowerCase();
        const nullable = meta ? meta.nullable === "YES" : true;
        const lower = type.toLowerCase();
        return {
            name: field.name,
            type,
            meta,
            numeric: /^(smallint|integer|bigint|int[248]?|numeric|decimal|real|float[48]?|double|money|serial|bigserial|smallserial)\b/.test(lower) && !lower.endsWith("[]"),
            temporal: lower.endsWith("[]") ? null
                : /^timestamptz|^timestamp.*with time zone/.test(lower) ? "timestamptz"
                : /^timestamp/.test(lower) ? "timestamp"
                : /^date$/.test(lower) ? "date"
                : /^time/.test(lower) ? "time" : null,
            isPk: pkNames.has(field.name),
            fk: parseForeignKey(meta?.foreignKey),
            notNull: !!meta && !nullable,
            hasDefault: meta?.defaultValue != null,
            ...editorFor(simpleType, meta, nullable),
            width: computeWidth(field.name, type, res.data || []),
        };
    });
}

export function buildRows(data: Record<string, unknown>[], columns: Column[], pkColumns: string[] = []): GridRow[] {
    const seen = new Set<string>();
    return (data || []).map((record) => {
        const orig: Record<string, CellValue> = {};
        for (const column of columns) orig[column.name] = toCellValue(record[column.name]);
        // a primary key based id keeps selection and scroll position when the page is reloaded
        let id = pkColumns.length && pkColumns.every((pk) => pk in orig) ? `pk:${JSON.stringify(pkColumns.map((pk) => orig[pk]))}` : newRowId();
        if (seen.has(id)) id = newRowId();
        seen.add(id);
        return { id, status: "clean", orig, cur: { ...orig } };
    });
}

export function isCellChanged(row: GridRow, column: string): boolean {
    if (row.status === "new") return row.cur[column] !== undefined;
    if (row.status === "deleted") return false;
    return row.cur[column] !== row.orig[column];
}

export function isRowDirty(row: GridRow, columns: Column[]): boolean {
    return row.status !== "clean" || columns.some((c) => isCellChanged(row, c.name));
}

/** The extension sends html (`<br>`, `&nbsp;`) in messages; show it as plain text. */
export function htmlToText(html: string): string {
    return String(html ?? "")
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<[^>]+>/g, "")
        .replace(/&nbsp;/g, " ")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&amp;/g, "&")
        .replace(/\n\s*\n+/g, "\n")
        .trim();
}
