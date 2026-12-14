/** Mirrors src/service/tableInfo/pgTableInfo.ts (sent by the extension on "tableInfo"). */
export interface TableInfo {
    schema: string;
    table: string;
    kind: string;
    owner: string;
    comment: string;
    estimatedRows: number;
    totalSize: number;
    tableSize: number;
    indexSize: number;
    columns: {
        num: number; name: string; type: string; notNull: boolean; default: string | null;
        identity: "" | "always" | "by default"; generated: string | null; comment: string; collation: string | null;
        isPk: boolean; references: string | null;
    }[];
    constraints: { name: string; type: string; columns: string[]; definition: string; refSchema?: string; refTable?: string; refColumns?: string[] }[];
    indexes: { name: string; columns: string; unique: boolean; primary: boolean; method: string; size: number; definition: string; constraint: boolean }[];
    triggers: { name: string; enabled: boolean; definition: string }[];
    referencedBy: { name: string; schema: string; table: string; columns: string[]; refColumns: string[] }[];
    ddl: string;
    er: {
        tables: { schema: string; table: string; main: boolean; columns: { name: string; type: string; isPk: boolean; isFk: boolean; notNull: boolean }[] }[];
        relations: { name: string; from: { schema: string; table: string; columns: string[] }; to: { schema: string; table: string; columns: string[] } }[];
    };
}

export function formatBytes(bytes: number): string {
    if (!bytes) return "0 B";
    const units = ["B", "kB", "MB", "GB", "TB"];
    const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
    return `${(bytes / 1024 ** i).toFixed(i ? 1 : 0)} ${units[i]}`;
}
