import type { CellValue, Column, ColumnFilter, GridRow, SortState } from "./types";
import { isCellChanged } from "./values";

export const quoteIdent = (name: string) => `"${name.replace(/"/g, '""')}"`;

/** `products`, `public.products`, `"public"."products"` -> `"public"."products"` */
export const quoteTable = (table: string) => table.replace(/"/g, "").split(".").map(quoteIdent).join(".");

/** Every value is sent as a quoted literal; PostgreSQL casts it to the column type. */
export const literal = (value: CellValue) => (value === null ? "NULL" : `'${value.replace(/'/g, "''")}'`);

// ---------------------------------------------------------------- saving

function pkCondition(row: GridRow, pkColumns: string[]): string {
    return pkColumns
        .map((pk) => (row.orig[pk] === null ? `${quoteIdent(pk)} IS NULL` : `${quoteIdent(pk)} = ${literal(row.orig[pk])}`))
        .join(" AND ");
}

/** Builds DELETE, UPDATE and INSERT statements for all pending changes. */
export function buildSaveStatements(rows: GridRow[], columns: Column[], table: string, pkColumns: string[]): string[] {
    const target = quoteTable(table);
    const deletes: string[] = [];
    const updates: string[] = [];
    const inserts: string[] = [];
    for (const row of rows) {
        if (row.status === "deleted") {
            deletes.push(`DELETE FROM ${target} WHERE ${pkCondition(row, pkColumns)};`);
        } else if (row.status === "new") {
            const set = columns.filter((c) => row.cur[c.name] !== undefined);
            inserts.push(set.length
                ? `INSERT INTO ${target} (${set.map((c) => quoteIdent(c.name)).join(", ")}) VALUES (${set.map((c) => literal(row.cur[c.name] as CellValue)).join(", ")});`
                : `INSERT INTO ${target} DEFAULT VALUES;`);
        } else {
            const changed = columns.filter((c) => isCellChanged(row, c.name));
            if (changed.length) {
                const assignments = changed.map((c) => `${quoteIdent(c.name)} = ${literal(row.cur[c.name] as CellValue)}`).join(", ");
                updates.push(`UPDATE ${target} SET ${assignments} WHERE ${pkCondition(row, pkColumns)};`);
            }
        }
    }
    return [...deletes, ...updates, ...inserts];
}

// ---------------------------------------------------------------- filter / sort / limit

/**
 * Replaces string literals, quoted identifiers and everything inside parentheses with spaces,
 * keeping the length, so keyword positions found in the result are valid in the original text.
 */
function maskNested(sql: string): string {
    let out = "";
    let depth = 0;
    let quote: string | null = null;
    for (let i = 0; i < sql.length; i++) {
        const ch = sql[i];
        if (quote) {
            out += " ";
            if (ch === quote) {
                if (sql[i + 1] === quote) { out += " "; i++; } else quote = null;
            }
            continue;
        }
        if (ch === "'" || ch === '"') { quote = ch; out += " "; continue; }
        if (ch === "(") { depth++; out += " "; continue; }
        if (ch === ")") { depth = Math.max(0, depth - 1); out += " "; continue; }
        out += depth > 0 ? " " : ch;
    }
    return out;
}

export interface QueryParts {
    /** the query without trailing ORDER BY / LIMIT / OFFSET */
    base: string;
    orderBy: string | null;
}

export function splitQuery(sql: string): QueryParts {
    let base = sql.trim().replace(/;+\s*$/, "").trim();
    for (let i = 0; i < 2; i++) {
        const tail = maskNested(base).match(/\s(limit\s+\S+|offset\s+\S+(\s+rows?)?)\s*$/i);
        if (tail) base = base.slice(0, tail.index).trimEnd();
    }
    let orderBy: string | null = null;
    const masked = maskNested(base);
    const orderMatches = [...masked.matchAll(/\border\s+by\b/gi)];
    const last = orderMatches[orderMatches.length - 1];
    if (last && last.index !== undefined) {
        orderBy = base.slice(last.index + last[0].length).trim() || null;
        base = base.slice(0, last.index).trimEnd();
    }
    return { base, orderBy };
}

const escapeLike = (text: string) => text.replace(/[\\%_]/g, "\\$&");

function condition(column: string, filter: ColumnFilter): string {
    const col = quoteIdent(column);
    switch (filter.op) {
        case "null": return `${col} IS NULL`;
        case "notnull": return `${col} IS NOT NULL`;
        case "contains": return `${col}::text ILIKE ${literal(`%${escapeLike(filter.value)}%`)}`;
        case "starts": return `${col}::text ILIKE ${literal(`${escapeLike(filter.value)}%`)}`;
        default: return `${col} ${filter.op} ${literal(filter.value)}`;
    }
}

/** The query with the filters applied, without ORDER BY and LIMIT. */
export function filteredQuery(parts: QueryParts, filters: Record<string, ColumnFilter>): string {
    const conditions = Object.entries(filters).map(([column, filter]) => condition(column, filter));
    if (!conditions.length) return parts.base;
    const where = conditions.join(" AND ");
    const masked = maskNested(parts.base);
    if (/\b(group\s+by|having|union|intersect|except|window)\b/i.test(masked)) {
        return `SELECT * FROM (${parts.base}) _q WHERE ${where}`;
    }
    const existing = masked.match(/\bwhere\b/i);
    if (existing && existing.index !== undefined) {
        const end = existing.index + existing[0].length;
        return `${parts.base.slice(0, end)} (${parts.base.slice(end).trim()}) AND ${where}`;
    }
    return `${parts.base} WHERE ${where}`;
}

export function buildQuery(parts: QueryParts, filters: Record<string, ColumnFilter>, sort: SortState | null, pageSize: number): string {
    let sql = filteredQuery(parts, filters);
    const order = sort ? `${quoteIdent(sort.column)} ${sort.dir}` : parts.orderBy;
    if (order) sql += ` ORDER BY ${order}`;
    if (pageSize > 0) sql += ` LIMIT ${pageSize}`;
    return `${sql};`;
}

/** Wrapped so the extension's `SELECT ... FROM` -> `select count(*) count from` rewrite stays valid. */
export const countQuery = (parts: QueryParts, filters: Record<string, ColumnFilter>) => `SELECT * FROM (${filteredQuery(parts, filters)}) _c`;

export const normalizeSql = (sql: string) => (sql || "").trim().replace(/;+\s*$/, "").replace(/\s+/g, " ");

export const isSelectQuery = (sql: string) => /^\s*(select|with|table|values)\b/i.test(sql || "");
