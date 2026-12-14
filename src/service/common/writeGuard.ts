import { Node } from "@/model/interface/node";
import * as vscode from "vscode";

/** Keywords of statements that change data or structure. */
const WRITE = /^(insert|update|delete|merge|upsert|replace|create|alter|drop|truncate|rename|grant|revoke|comment|vacuum|reindex|cluster|lock|copy|call|exec|execute|do|refresh|import|load|set\s+global)\b/i;
/** Statements that destroy or overwrite data: a "Prod" connection asks before running them. */
const DANGEROUS = /^(update|delete|drop|truncate|alter|merge)\b/i;

/** Splits on `;` outside strings/quoted identifiers and strips comments; good enough to classify statements. */
export function statementHeads(sql: string): string[] {
    const heads: string[] = [];
    let current = "";
    for (let i = 0; i < sql.length; i++) {
        const ch = sql[i];
        if (ch === "-" && sql[i + 1] === "-") { while (i < sql.length && sql[i] !== "\n") i++; current += " "; continue; }
        if (ch === "/" && sql[i + 1] === "*") { const end = sql.indexOf("*/", i + 2); i = end < 0 ? sql.length : end + 1; current += " "; continue; }
        if (ch === "'" || ch === '"' || ch === "`") {
            const end = sql.indexOf(ch, i + 1);
            i = end < 0 ? sql.length : end;
            current += " x ";
            continue;
        }
        if (ch === ";") { heads.push(current.trim()); current = ""; continue; }
        current += ch;
    }
    heads.push(current.trim());
    // WITH ... AS (...) UPDATE: the data-modifying verb follows the CTE list; look at all top-level words
    return heads.filter(Boolean).map((h) => h.replace(/^\(+/, ""));
}

function matches(sql: string, regex: RegExp): string[] {
    return statementHeads(sql).filter((head) => {
        if (regex.test(head)) return true;
        // EXPLAIN ANALYZE <write> really executes it
        const explained = head.match(/^explain\s+(\([^)]*\)\s*|analyze\s+|verbose\s+)*(.*)$/is);
        if (explained && /analy[sz]e/i.test(head.slice(0, head.length - explained[2].length)) && regex.test(explained[2])) return true;
        // data-modifying CTE: WITH d AS (DELETE ...) SELECT ... / WITH x AS (...) UPDATE ...
        if (/^with\b/i.test(head)) return new RegExp(`[()]\\s*${regex.source.replace(/^\^/, "")}`, "i").test(head);
        return false;
    });
}

export const isWriteSql = (sql: string) => matches(sql, WRITE).length > 0;

const remarkOf = (node: Node) => (node?.remark || "").toLowerCase();

/**
 * Checks a SQL text against the connection's Advanced options before it runs:
 * read-only connections refuse writes, "Prod" connections ask before UPDATE/DELETE/DROP/TRUNCATE/ALTER.
 * Returns an error message when the SQL must not run, "" when it may.
 */
export async function guardWrite(node: Node, sql: string): Promise<string> {
    if (!node || !sql) return "";
    if (node.readOnly && isWriteSql(sql)) {
        return "The connection is read-only (Advanced → Read Only). Only reading statements are allowed.";
    }
    if (remarkOf(node) === "prod") {
        const dangerous = matches(sql, DANGEROUS);
        if (dangerous.length) {
            const preview = dangerous.slice(0, 5).map((s) => (s.length > 200 ? s.slice(0, 200) + "…" : s)).join(";\n");
            const more = dangerous.length > 5 ? `\n… and ${dangerous.length - 5} more` : "";
            const answer = await vscode.window.showWarningMessage(
                `Run ${dangerous.length} modifying statement(s) on the PRODUCTION connection "${node.name || node.host}"?`,
                { modal: true, detail: preview + more } as vscode.MessageOptions,
                "Execute",
            );
            if (answer !== "Execute") return "Canceled: the statement was not executed.";
        }
    }
    return "";
}
