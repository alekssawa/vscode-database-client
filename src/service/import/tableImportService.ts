import { readFileSync } from "fs";
import { basename } from "path";
import { TextDecoder } from "util";

export interface TableImportOption {
    type: "csv" | "xlsx" | "json";
    mode: "insert" | "upsert";
    skipPrimaryKey: boolean;
    encoding: "utf-8" | "gbk";
}

export interface TableImportRequest {
    option: TableImportOption;
    table: string;
    /** columns of the table (from the result view) */
    columns: string[];
    primaryKeys: string[];
    /** date/time columns: Excel stores them as serial numbers */
    temporalColumns?: Record<string, "date" | "time" | "timestamp" | "timestamptz">;
}

export interface ImportPlan {
    sql: string;
    rowCount: number;
    /** headers of the file that are not columns of the table */
    ignored: string[];
}

type Value = string | null;

const BATCH_SIZE = 500;

const quoteIdent = (name: string) => `"${name.replace(/"/g, '""')}"`;
const quoteTable = (table: string) => table.replace(/"/g, "").split(".").map(quoteIdent).join(".");
// PostgreSQL text cannot contain NUL characters
const literal = (value: Value) => (value === null ? "NULL" : `'${value.replace(/\u0000/g, "").replace(/'/g, "''")}'`);

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * Excel serial date (days since 1899-12-30, fraction = time of day) as text. Computed with UTC math:
 * the date conversion of the xlsx library applies historical timezone offsets and loses seconds.
 */
export function excelSerialToText(serial: number, kind: "date" | "time" | "timestamp" | "timestamptz"): string {
    const ms = Math.round((serial - 25569) * 86400) * 1000;
    const d = new Date(ms);
    const date = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
    const time = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
    if (kind === "date") return date;
    if (kind === "time") return time;
    return `${date} ${time}`;
}

function toValue(value: unknown): Value {
    if (value === null || value === undefined) return null;
    if (value instanceof Date) {
        if (isNaN(value.getTime())) return null;
        const date = `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
        const time = `${pad(value.getHours())}:${pad(value.getMinutes())}:${pad(value.getSeconds())}`;
        return time === "00:00:00" ? date : `${date} ${time}`;
    }
    if (typeof value === "object") return JSON.stringify(value);
    return String(value);
}

/** RFC 4180 CSV: quoted fields, "" escapes, line breaks inside quotes. The delimiter is guessed from the header line. */
export function parseCsv(text: string): string[][] {
    text = text.replace(/^﻿/, "");
    const firstLine = text.slice(0, text.search(/\r?\n|$/));
    const delimiter = [",", ";", "\t", "|"]
        .map((d) => ({ d, count: firstLine.split(d).length - 1 }))
        .sort((a, b) => b.count - a.count)[0];
    const sep = delimiter.count > 0 ? delimiter.d : ",";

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
        } else if (ch === sep) {
            row.push(field); field = "";
        } else if (ch === "\n" || ch === "\r") {
            if (ch === "\r" && text[i + 1] === "\n") i++;
            row.push(field); field = "";
            rows.push(row); row = [];
        } else field += ch;
    }
    if (field !== "" || row.length) { row.push(field); rows.push(row); }
    return rows;
}

/** Reads the file into a header row and data rows. */
export function readTable(file: string, option: TableImportOption): { headers: string[]; rows: unknown[][] } {
    const buffer = readFileSync(file);
    if (option.type === "csv") {
        let text: string;
        try {
            text = new TextDecoder(option.encoding).decode(buffer);
        } catch (error) {
            throw new Error(`The encoding ${option.encoding} is not supported here: ${error?.message || error}`);
        }
        const [headers = [], ...rows] = parseCsv(text);
        // an empty CSV cell means NULL
        return { headers, rows: rows.map((r) => r.map((v) => (v === "" ? null : v))) };
    }
    if (option.type === "xlsx") {
        const nodeXlsx = require("@/bin/node-xlsx");
        // raw values: dates stay serial numbers and are converted per column in planImport
        const sheets: { name: string; data: unknown[][] }[] = nodeXlsx.parse(buffer);
        const sheet = sheets.find((s) => s.data?.length) || sheets[0];
        if (!sheet) throw new Error("The workbook has no sheets.");
        const [headers = [], ...rows] = sheet.data;
        const width = headers.length;
        return {
            headers: headers.map((h) => toValue(h) ?? ""),
            rows: rows.map((r) => Array.from({ length: width }, (_, i) => r?.[i] ?? null)),
        };
    }
    let data: unknown;
    try {
        data = JSON.parse(buffer.toString("utf8").replace(/^﻿/, ""));
    } catch (error) {
        throw new Error(`The file is not valid JSON: ${error?.message || error}`);
    }
    if (!Array.isArray(data)) throw new Error("The JSON file must contain an array of objects, e.g. [{\"id\": 1, \"name\": \"a\"}].");
    const headers: string[] = [];
    for (const item of data) {
        if (item && typeof item === "object" && !Array.isArray(item)) {
            for (const key of Object.keys(item)) if (!headers.includes(key)) headers.push(key);
        }
    }
    // a key missing in an object means "not given" -> NULL like an empty CSV cell
    return { headers, rows: data.filter((item) => item && typeof item === "object").map((item) => headers.map((h) => item[h] ?? null)) };
}

/** Builds the INSERT statements (sent as one multi-statement query = one transaction). */
export function planImport(file: string, request: TableImportRequest): ImportPlan {
    const { option } = request;
    const { headers, rows } = readTable(file, option);
    if (!headers.length) throw new Error(`${basename(file)} has no header row.`);

    const byLower = new Map(request.columns.map((c) => [c.toLowerCase(), c]));
    const skip = new Set(option.skipPrimaryKey ? request.primaryKeys : []);
    const mapping: { index: number; column: string }[] = [];
    const ignored: string[] = [];
    headers.forEach((header, index) => {
        const column = byLower.get(String(header).trim().toLowerCase());
        if (!column) { if (String(header).trim()) ignored.push(String(header)); return; }
        if (skip.has(column) || mapping.some((m) => m.column === column)) return;
        mapping.push({ index, column });
    });
    if (!mapping.length) {
        throw new Error(`None of the columns in ${basename(file)} (${headers.slice(0, 8).join(", ")}${headers.length > 8 ? ", …" : ""}) belong to ${request.table}.`);
    }

    const cell = (value: unknown, column: string): Value => {
        const kind = request.temporalColumns?.[column];
        if (kind && typeof value === "number" && option.type === "xlsx") return excelSerialToText(value, kind);
        return toValue(value);
    };
    const values = rows
        .filter((row) => row.some((v) => v !== null && v !== undefined && v !== ""))
        .map((row) => `(${mapping.map((m) => literal(cell(row[m.index], m.column))).join(", ")})`);
    if (!values.length) throw new Error(`${basename(file)} contains no data rows.`);

    let conflict = "";
    if (option.mode === "upsert") {
        if (!request.primaryKeys.length) throw new Error("Insert or Update needs a primary key.");
        const missingPk = request.primaryKeys.filter((pk) => !mapping.some((m) => m.column === pk));
        if (missingPk.length) throw new Error(`Insert or Update needs the primary key column(s) in the file: ${missingPk.join(", ")}.`);
        const updates = mapping.filter((m) => !request.primaryKeys.includes(m.column)).map((m) => `${quoteIdent(m.column)} = EXCLUDED.${quoteIdent(m.column)}`);
        conflict = ` ON CONFLICT (${request.primaryKeys.map(quoteIdent).join(", ")}) ${updates.length ? `DO UPDATE SET ${updates.join(", ")}` : "DO NOTHING"}`;
    }

    const head = `INSERT INTO ${quoteTable(request.table)} (${mapping.map((m) => quoteIdent(m.column)).join(", ")}) VALUES\n`;
    const statements: string[] = [];
    for (let i = 0; i < values.length; i += BATCH_SIZE) {
        statements.push(`${head}${values.slice(i, i + BATCH_SIZE).join(",\n")}${conflict};`);
    }
    return { sql: statements.join("\n"), rowCount: values.length, ignored };
}
