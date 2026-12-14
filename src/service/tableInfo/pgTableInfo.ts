/**
 * Everything the result view shows on the PROPERTIES / DDL / ER tabs of a PostgreSQL table,
 * read from pg_catalog (PostgreSQL has no SHOW CREATE TABLE, so the DDL is assembled here).
 */

export type Execute = (sql: string) => Promise<any[]>;

export interface TableColumnInfo {
    num: number;
    name: string;
    type: string;
    notNull: boolean;
    default: string | null;
    identity: "" | "always" | "by default";
    generated: string | null;
    comment: string;
    collation: string | null;
    isPk: boolean;
    /** "schema.table(column)" of a single-column foreign key */
    references: string | null;
}

export interface TableConstraintInfo {
    name: string;
    type: "PRIMARY KEY" | "UNIQUE" | "FOREIGN KEY" | "CHECK" | "EXCLUDE";
    columns: string[];
    definition: string;
    /** foreign keys */
    refSchema?: string;
    refTable?: string;
    refColumns?: string[];
}

export interface TableIndexInfo {
    name: string;
    columns: string;
    unique: boolean;
    primary: boolean;
    method: string;
    size: number;
    definition: string;
    /** created by a PRIMARY KEY / UNIQUE / EXCLUDE constraint (part of CREATE TABLE) */
    constraint: boolean;
}

export interface TableTriggerInfo {
    name: string;
    enabled: boolean;
    definition: string;
}

export interface ReferencedByInfo {
    name: string;
    schema: string;
    table: string;
    columns: string[];
    refColumns: string[];
}

export interface ErTable {
    schema: string;
    table: string;
    /** the table that is open */
    main: boolean;
    columns: { name: string; type: string; isPk: boolean; isFk: boolean; notNull: boolean }[];
}

export interface ErRelation {
    name: string;
    from: { schema: string; table: string; columns: string[] };
    to: { schema: string; table: string; columns: string[] };
}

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
    columns: TableColumnInfo[];
    constraints: TableConstraintInfo[];
    indexes: TableIndexInfo[];
    triggers: TableTriggerInfo[];
    referencedBy: ReferencedByInfo[];
    ddl: string;
    er: { tables: ErTable[]; relations: ErRelation[] };
}

const lit = (value: string) => `'${String(value).replace(/'/g, "''")}'`;
const ident = (name: string) => (/^[a-z_][a-z0-9_$]*$/.test(name) ? name : `"${name.replace(/"/g, '""')}"`);
const qualified = (schema: string, table: string) => `${ident(schema)}.${ident(table)}`;

/** `users`, `public.users`, `"Public"."My Table"` -> [schema, table] */
export function splitTableName(name: string, defaultSchema: string): [string, string] {
    const parts: string[] = [];
    const re = /"((?:[^"]|"")*)"|([^."]+)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(name))) parts.push(m[1] != null ? m[1].replace(/""/g, '"') : m[2].trim());
    if (parts.length >= 2) return [parts[parts.length - 2], parts[parts.length - 1]];
    return [defaultSchema || "public", parts[0] || name];
}

const KIND: { [k: string]: string } = { r: "table", p: "partitioned table", v: "view", m: "materialized view", f: "foreign table" };
const CONSTRAINT_TYPE: { [k: string]: TableConstraintInfo["type"] } = { p: "PRIMARY KEY", u: "UNIQUE", f: "FOREIGN KEY", c: "CHECK", x: "EXCLUDE" };

/** names of the columns with the given attnums; works for arrays from pg as JS arrays or "{1,2}" text */
const toNums = (value: any): number[] => (Array.isArray(value) ? value : String(value ?? "").replace(/[{}]/g, "").split(",")).map(Number).filter((n) => !isNaN(n) && n !== 0);

export async function loadTableInfo(execute: Execute, schema: string, table: string): Promise<TableInfo> {
    const [rel] = await execute(`SELECT c.oid::int AS oid, c.relkind::text AS kind, pg_get_userbyid(c.relowner) AS owner,
            COALESCE(obj_description(c.oid, 'pg_class'), '') AS comment, GREATEST(c.reltuples, 0)::bigint AS rows,
            pg_total_relation_size(c.oid) AS total, pg_relation_size(c.oid) AS tsize,
            CASE WHEN c.relkind IN ('r','p','m') THEN pg_indexes_size(c.oid) ELSE 0 END AS isize
        FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = ${lit(schema)} AND c.relname = ${lit(table)}`);
    if (!rel) throw new Error(`Table ${schema}.${table} was not found.`);
    const oid = Number(rel.oid);

    const [columnRows, constraintRows, indexRows, triggerRows, refRows, enumRows] = await Promise.all([
        execute(`SELECT a.attnum AS num, a.attname AS name, format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull AS notnull,
                CASE WHEN a.attgenerated = '' THEN pg_get_expr(d.adbin, d.adrelid) END AS def,
                CASE WHEN a.attgenerated <> '' THEN pg_get_expr(d.adbin, d.adrelid) END AS generated,
                a.attidentity::text AS identity, COALESCE(col_description(a.attrelid, a.attnum), '') AS comment,
                CASE WHEN a.attcollation <> t.typcollation THEN (SELECT collname FROM pg_catalog.pg_collation WHERE oid = a.attcollation) END AS collation
            FROM pg_catalog.pg_attribute a
            JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
            LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
            WHERE a.attrelid = ${oid} AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum`),
        execute(`SELECT con.conname AS name, con.contype::text AS type, pg_get_constraintdef(con.oid, true) AS def,
                array_to_string(con.conkey, ',') AS conkey, array_to_string(con.confkey, ',') AS confkey,
                fn.nspname AS refschema, fc.relname AS reftable, con.confrelid::int AS refoid
            FROM pg_catalog.pg_constraint con
            LEFT JOIN pg_catalog.pg_class fc ON fc.oid = con.confrelid
            LEFT JOIN pg_catalog.pg_namespace fn ON fn.oid = fc.relnamespace
            WHERE con.conrelid = ${oid}
            ORDER BY CASE con.contype WHEN 'p' THEN 0 WHEN 'u' THEN 1 WHEN 'f' THEN 2 ELSE 3 END, con.conname`),
        execute(`SELECT ic.relname AS name, i.indisunique AS unique, i.indisprimary AS primary, am.amname AS method,
                pg_relation_size(ic.oid) AS size, pg_get_indexdef(i.indexrelid) AS def,
                EXISTS (SELECT 1 FROM pg_catalog.pg_constraint con WHERE con.conindid = i.indexrelid AND con.conrelid = i.indrelid AND con.contype IN ('p','u','x')) AS constraint,
                regexp_replace(pg_get_indexdef(i.indexrelid), '^.*? USING [a-z_]+ \\((.*)\\)( WHERE .*)?$', '\\1') AS columns
            FROM pg_catalog.pg_index i
            JOIN pg_catalog.pg_class ic ON ic.oid = i.indexrelid
            JOIN pg_catalog.pg_am am ON am.oid = ic.relam
            WHERE i.indrelid = ${oid} ORDER BY i.indisprimary DESC, ic.relname`),
        execute(`SELECT tgname AS name, tgenabled <> 'D' AS enabled, pg_get_triggerdef(oid, true) AS def
            FROM pg_catalog.pg_trigger WHERE tgrelid = ${oid} AND NOT tgisinternal ORDER BY tgname`),
        execute(`SELECT con.conname AS name, n.nspname AS schema, c.relname AS table, c.oid::int AS oid,
                array_to_string(con.conkey, ',') AS conkey, array_to_string(con.confkey, ',') AS confkey
            FROM pg_catalog.pg_constraint con
            JOIN pg_catalog.pg_class c ON c.oid = con.conrelid
            JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
            WHERE con.confrelid = ${oid} AND con.contype = 'f' ORDER BY n.nspname, c.relname, con.conname`),
        execute(`SELECT DISTINCT tn.nspname AS schema, t.typname AS name,
                (SELECT string_agg(quote_literal(e.enumlabel), ', ' ORDER BY e.enumsortorder) FROM pg_catalog.pg_enum e WHERE e.enumtypid = t.oid) AS labels
            FROM pg_catalog.pg_attribute a
            JOIN pg_catalog.pg_type t ON t.oid = CASE WHEN (SELECT typelem FROM pg_catalog.pg_type WHERE oid = a.atttypid) <> 0 AND (SELECT typcategory FROM pg_catalog.pg_type WHERE oid = a.atttypid) = 'A' THEN (SELECT typelem FROM pg_catalog.pg_type WHERE oid = a.atttypid) ELSE a.atttypid END
            JOIN pg_catalog.pg_namespace tn ON tn.oid = t.typnamespace
            WHERE a.attrelid = ${oid} AND a.attnum > 0 AND NOT a.attisdropped AND t.typtype = 'e'`),
    ]);

    // attnum -> name for this table and every related table (FK column lists are attnums)
    const relatedOids = new Set<number>([oid]);
    for (const c of constraintRows) if (c.type === "f" && c.refoid) relatedOids.add(Number(c.refoid));
    for (const r of refRows) relatedOids.add(Number(r.oid));
    const attRows = await execute(`SELECT a.attrelid::int AS oid, a.attnum AS num, a.attname AS name, format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull AS notnull,
            EXISTS (SELECT 1 FROM pg_catalog.pg_index i WHERE i.indrelid = a.attrelid AND i.indisprimary AND a.attnum = ANY(i.indkey)) AS pk,
            EXISTS (SELECT 1 FROM pg_catalog.pg_constraint f WHERE f.conrelid = a.attrelid AND f.contype = 'f' AND a.attnum = ANY(f.conkey)) AS fk,
            n.nspname AS schema, c.relname AS table
        FROM pg_catalog.pg_attribute a
        JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
        JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        WHERE a.attrelid IN (${[...relatedOids].join(",")}) AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attrelid, a.attnum`);
    const attName = (relOid: number, num: number) => attRows.find((a) => Number(a.oid) === relOid && Number(a.num) === num)?.name ?? `#${num}`;

    const constraints: TableConstraintInfo[] = constraintRows.map((c) => ({
        name: c.name,
        type: CONSTRAINT_TYPE[c.type] || (c.type as any),
        columns: toNums(c.conkey).map((n) => attName(oid, n)),
        definition: c.def,
        ...(c.type === "f" ? { refSchema: c.refschema, refTable: c.reftable, refColumns: toNums(c.confkey).map((n) => attName(Number(c.refoid), n)) } : {}),
    }));
    const pkColumns = new Set(constraints.filter((c) => c.type === "PRIMARY KEY").flatMap((c) => c.columns));
    const singleFk = new Map<string, string>();
    for (const c of constraints) {
        if (c.type === "FOREIGN KEY" && c.columns.length === 1) singleFk.set(c.columns[0], `${c.refSchema}.${c.refTable}(${c.refColumns?.[0]})`);
    }

    const columns: TableColumnInfo[] = columnRows.map((c) => ({
        num: Number(c.num),
        name: c.name,
        type: c.type,
        notNull: !!c.notnull,
        default: c.def ?? null,
        identity: c.identity === "a" ? "always" : c.identity === "d" ? "by default" : "",
        generated: c.generated ?? null,
        comment: c.comment || "",
        collation: c.collation ?? null,
        isPk: pkColumns.has(c.name),
        references: singleFk.get(c.name) ?? null,
    }));

    const indexes: TableIndexInfo[] = indexRows.map((i) => ({
        name: i.name, columns: i.columns, unique: !!i.unique, primary: !!i.primary, method: i.method,
        size: Number(i.size) || 0, definition: i.def, constraint: !!i.constraint,
    }));
    const triggers: TableTriggerInfo[] = triggerRows.map((t) => ({ name: t.name, enabled: !!t.enabled, definition: t.def }));
    const referencedBy: ReferencedByInfo[] = refRows.map((r) => ({
        name: r.name, schema: r.schema, table: r.table,
        columns: toNums(r.conkey).map((n) => attName(Number(r.oid), n)),
        refColumns: toNums(r.confkey).map((n) => attName(oid, n)),
    }));

    // ------------------------------------------------------------ DDL
    const target = qualified(schema, table);
    const lines: string[] = [];
    for (const e of enumRows) {
        lines.push(`-- enum type used by this table\n-- CREATE TYPE ${qualified(e.schema, e.name)} AS ENUM (${e.labels});`);
    }
    if (enumRows.length) lines.push("");
    const body = columns.map((c) => {
        let line = `    ${ident(c.name)} ${c.type}`;
        if (c.collation) line += ` COLLATE ${ident(c.collation)}`;
        if (c.identity) line += ` GENERATED ${c.identity.toUpperCase()} AS IDENTITY`;
        else if (c.generated) line += ` GENERATED ALWAYS AS (${c.generated}) STORED`;
        else if (c.default != null) line += ` DEFAULT ${c.default}`;
        if (c.notNull) line += " NOT NULL";
        return line;
    });
    for (const c of constraints) body.push(`    CONSTRAINT ${ident(c.name)} ${c.definition}`);
    const kind = KIND[rel.kind] || "table";
    if (rel.kind === "r" || rel.kind === "p") {
        lines.push(`CREATE TABLE ${target} (\n${body.join(",\n")}\n);`);
    } else {
        const [view] = rel.kind === "v" || rel.kind === "m" ? await execute(`SELECT pg_get_viewdef(${oid}, true) AS def`) : [null];
        lines.push(view ? `CREATE ${rel.kind === "m" ? "MATERIALIZED VIEW" : "VIEW"} ${target} AS\n${view.def}` : `-- ${kind} ${target}`);
    }
    if (rel.comment) lines.push(`\nCOMMENT ON TABLE ${target} IS ${lit(rel.comment)};`);
    const commented = columns.filter((c) => c.comment);
    if (commented.length) {
        if (!rel.comment) lines.push("");
        for (const c of commented) lines.push(`COMMENT ON COLUMN ${target}.${ident(c.name)} IS ${lit(c.comment)};`);
    }
    const plainIndexes = indexes.filter((i) => !i.constraint);
    if (plainIndexes.length) {
        lines.push("");
        for (const i of plainIndexes) lines.push(`${i.definition};`);
    }
    if (triggers.length) {
        lines.push("");
        for (const t of triggers) lines.push(`${t.definition};${t.enabled ? "" : `\nALTER TABLE ${target} DISABLE TRIGGER ${ident(t.name)};`}`);
    }
    if (rel.owner) lines.push(`\n-- ALTER TABLE ${target} OWNER TO ${ident(rel.owner)};`);

    // ------------------------------------------------------------ ER (this table + its direct neighbours)
    const tablesByOid = new Map<number, ErTable>();
    for (const a of attRows) {
        const key = Number(a.oid);
        if (!tablesByOid.has(key)) tablesByOid.set(key, { schema: a.schema, table: a.table, main: key === oid, columns: [] });
        tablesByOid.get(key)!.columns.push({ name: a.name, type: a.type, isPk: !!a.pk, isFk: !!a.fk, notNull: !!a.notnull });
    }
    const relations: ErRelation[] = [
        ...constraints.filter((c) => c.type === "FOREIGN KEY").map((c) => ({
            name: c.name,
            from: { schema, table, columns: c.columns },
            to: { schema: c.refSchema!, table: c.refTable!, columns: c.refColumns || [] },
        })),
        ...referencedBy
            // a self reference is already listed above
            .filter((r) => !(r.schema === schema && r.table === table))
            .map((r) => ({ name: r.name, from: { schema: r.schema, table: r.table, columns: r.columns }, to: { schema, table, columns: r.refColumns } })),
    ];

    return {
        schema, table, kind, owner: rel.owner, comment: rel.comment,
        estimatedRows: Number(rel.rows) || 0, totalSize: Number(rel.total) || 0, tableSize: Number(rel.tsize) || 0, indexSize: Number(rel.isize) || 0,
        columns, constraints, indexes, triggers, referencedBy,
        ddl: lines.join("\n"),
        er: { tables: [...tablesByOid.values()], relations },
    };
}
