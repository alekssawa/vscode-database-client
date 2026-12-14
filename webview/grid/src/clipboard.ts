import { literal, quoteIdent, quoteTable } from "./sql";
import type { CellValue } from "./types";

type Cell = CellValue | undefined;

/** Excel/Sheets: tab separated, cells with tabs/newlines/quotes are quoted; NULL is an empty cell. */
export function toTsv(rows: Cell[][]): string {
    return rows.map((row) => row.map((v) => {
        if (v == null) return "";
        return /[\t\n\r"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
    }).join("\t")).join("\n");
}

export function toCsv(columns: string[], rows: Cell[][]): string {
    const cell = (v: Cell) => (v == null ? "" : /[",\n\r]/.test(v) || v !== v.trim() ? `"${v.replace(/"/g, '""')}"` : v);
    return [columns.map(cell), ...rows.map((r) => r.map(cell))].map((r) => r.join(",")).join("\n");
}

export function toJson(columns: string[], rows: Cell[][]): string {
    return JSON.stringify(rows.map((r) => Object.fromEntries(columns.map((c, i) => [c, r[i] ?? null]))), null, 2);
}

export function toInsert(table: string, columns: string[], rows: Cell[][]): string {
    const target = quoteTable(table || "table_name");
    const head = `INSERT INTO ${target} (${columns.map(quoteIdent).join(", ")}) VALUES`;
    return rows.map((r) => `${head} (${r.map((v) => literal(v ?? null)).join(", ")});`).join("\n");
}

export function toUpdate(table: string, columns: string[], rows: Cell[][], pkColumns: string[], pkValues: Cell[][]): string {
    const target = quoteTable(table || "table_name");
    return rows.map((r, i) => {
        const set = columns.map((c, j) => `${quoteIdent(c)} = ${literal(r[j] ?? null)}`).join(", ");
        const where = pkColumns.length
            ? pkColumns.map((pk, j) => (pkValues[i][j] == null ? `${quoteIdent(pk)} IS NULL` : `${quoteIdent(pk)} = ${literal(pkValues[i][j] as string)}`)).join(" AND ")
            : "/* no primary key */ false";
        return `UPDATE ${target} SET ${set} WHERE ${where};`;
    }).join("\n");
}

/** Parses what Excel, Sheets or this grid put on the clipboard (TSV with optional quoted cells). */
export function parseTsv(text: string): string[][] {
    text = text.replace(/\r\n?/g, "\n");
    if (text.endsWith("\n")) text = text.slice(0, -1);
    const rows: string[][] = [];
    let row: string[] = [];
    let field = "";
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (quoted) {
            if (ch === '"') {
                if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
            } else field += ch;
        } else if (ch === '"' && field === "") {
            quoted = true;
        } else if (ch === "\t") {
            row.push(field); field = "";
        } else if (ch === "\n") {
            row.push(field); field = "";
            rows.push(row); row = [];
        } else field += ch;
    }
    row.push(field);
    rows.push(row);
    return rows;
}
