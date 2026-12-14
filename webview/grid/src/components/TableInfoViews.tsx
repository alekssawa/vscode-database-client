import { Fragment, useMemo, useRef, useState, type ReactNode } from "react";
import { formatBytes, type TableInfo } from "../tableInfo";

type OpenTable = (schema: string, table: string) => void;

function Section(props: { title: string; count?: number; children: ReactNode }) {
    return (
        <section className="info-section">
            <div className="info-title">{props.title}{props.count != null && <span className="info-count">{props.count}</span>}</div>
            {props.children}
        </section>
    );
}

const Empty = ({ text }: { text: string }) => <div className="muted info-empty">{text}</div>;

/** PROPERTIES: what the tree shows under a table (columns, indexes, triggers) plus constraints, references and sizes. */
export function PropertiesView({ info, onOpenTable }: { info: TableInfo; onOpenTable: OpenTable }) {
    const fks = info.constraints.filter((c) => c.type === "FOREIGN KEY");
    const others = info.constraints.filter((c) => c.type !== "FOREIGN KEY");
    return (
        <div className="info-view">
            <div className="info-summary">
                <div><span className="muted">Type</span>{info.kind}</div>
                <div><span className="muted">Owner</span>{info.owner}</div>
                <div><span className="muted">Rows (estimate)</span>{info.estimatedRows.toLocaleString()}</div>
                <div><span className="muted">Total size</span>{formatBytes(info.totalSize)}</div>
                <div><span className="muted">Table</span>{formatBytes(info.tableSize)}</div>
                <div><span className="muted">Indexes</span>{formatBytes(info.indexSize)}</div>
                {info.comment && <div className="info-comment"><span className="muted">Comment</span>{info.comment}</div>}
            </div>

            <Section title="Columns" count={info.columns.length}>
                <table className="info-table">
                    <thead><tr><th>#</th><th>Name</th><th>Type</th><th>Null</th><th>Default</th><th>References</th><th>Comment</th></tr></thead>
                    <tbody>
                        {info.columns.map((c) => (
                            <tr key={c.name}>
                                <td className="muted num">{c.num}</td>
                                <td className="nowrap">
                                    {c.isPk
                                        ? <i className="codicon codicon-key pk-icon" title="Primary key" />
                                        : <i className={`codicon codicon-symbol-field ${c.notNull ? "col-notnull" : "col-nullable"}`} title={c.notNull ? "NOT NULL" : "Nullable"} />}
                                    {" "}<b>{c.name}</b>
                                </td>
                                <td className="mono">{c.type}{c.collation ? ` COLLATE ${c.collation}` : ""}</td>
                                <td>{c.notNull ? "NOT NULL" : <span className="muted">NULL</span>}</td>
                                <td className="mono">{c.identity ? `identity (${c.identity})` : c.generated ? `generated: ${c.generated}` : c.default ?? ""}</td>
                                <td className="mono">{c.references ?? ""}</td>
                                <td>{c.comment}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </Section>

            <Section title="Indexes" count={info.indexes.length}>
                {info.indexes.length ? (
                    <table className="info-table">
                        <thead><tr><th>Name</th><th>Columns</th><th>Kind</th><th>Method</th><th>Size</th></tr></thead>
                        <tbody>
                            {info.indexes.map((i) => (
                                <tr key={i.name} title={i.definition}>
                                    <td className="nowrap"><i className={`codicon codicon-${i.primary ? "key pk-icon" : "list-tree"}`} /> {i.name}</td>
                                    <td className="mono">{i.columns}</td>
                                    <td>{i.primary ? "PRIMARY" : i.unique ? "UNIQUE" : "INDEX"}</td>
                                    <td>{i.method}</td>
                                    <td className="num">{formatBytes(i.size)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                ) : <Empty text="No indexes found." />}
            </Section>

            <Section title="Foreign keys" count={fks.length}>
                {fks.length ? (
                    <table className="info-table">
                        <thead><tr><th>Name</th><th>Columns</th><th>References</th><th>Definition</th></tr></thead>
                        <tbody>
                            {fks.map((c) => (
                                <tr key={c.name}>
                                    <td className="nowrap">{c.name}</td>
                                    <td className="mono">{c.columns.join(", ")}</td>
                                    <td className="mono"><button className="link-button" onClick={() => onOpenTable(c.refSchema!, c.refTable!)}>{c.refSchema}.{c.refTable}</button>({c.refColumns?.join(", ")})</td>
                                    <td className="mono">{c.definition}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                ) : <Empty text="No foreign keys." />}
            </Section>

            <Section title="Referenced by" count={info.referencedBy.length}>
                {info.referencedBy.length ? (
                    <table className="info-table">
                        <thead><tr><th>Table</th><th>Columns</th><th>→ {info.table}</th><th>Constraint</th></tr></thead>
                        <tbody>
                            {info.referencedBy.map((r) => (
                                <tr key={`${r.schema}.${r.table}.${r.name}`}>
                                    <td><button className="link-button" onClick={() => onOpenTable(r.schema, r.table)}>{r.schema}.{r.table}</button></td>
                                    <td className="mono">{r.columns.join(", ")}</td>
                                    <td className="mono">{r.refColumns.join(", ")}</td>
                                    <td>{r.name}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                ) : <Empty text="No other table references this one." />}
            </Section>

            <Section title="Constraints" count={others.length}>
                {others.length ? (
                    <table className="info-table">
                        <thead><tr><th>Name</th><th>Type</th><th>Definition</th></tr></thead>
                        <tbody>
                            {others.map((c) => <tr key={c.name}><td className="nowrap">{c.name}</td><td>{c.type}</td><td className="mono">{c.definition}</td></tr>)}
                        </tbody>
                    </table>
                ) : <Empty text="No constraints." />}
            </Section>

            <Section title="Triggers" count={info.triggers.length}>
                {info.triggers.length ? (
                    <table className="info-table">
                        <thead><tr><th>Name</th><th>Enabled</th><th>Definition</th></tr></thead>
                        <tbody>
                            {info.triggers.map((t) => <tr key={t.name}><td className="nowrap">{t.name}</td><td>{t.enabled ? "yes" : "no"}</td><td className="mono">{t.definition}</td></tr>)}
                        </tbody>
                    </table>
                ) : <Empty text="No triggers found." />}
            </Section>
        </div>
    );
}

// ------------------------------------------------------------------ DDL

const KEYWORDS = /\b(CREATE|TABLE|TYPE|AS|ENUM|PRIMARY|KEY|FOREIGN|REFERENCES|UNIQUE|CHECK|CONSTRAINT|NOT|NULL|DEFAULT|INDEX|ON|USING|COMMENT|IS|COLUMN|TRIGGER|ALTER|OWNER|TO|GENERATED|ALWAYS|BY|IDENTITY|STORED|COLLATE|VIEW|MATERIALIZED|WHERE|AND|OR|BEFORE|AFTER|FOR|EACH|ROW|EXECUTE|FUNCTION|PROCEDURE|INSERT|UPDATE|DELETE|DISABLE|CASCADE|SET|NO|ACTION|DEFERRABLE|INITIALLY|DEFERRED|SELECT|FROM|JOIN)\b/g;

function highlight(sql: string): ReactNode[] {
    const out: ReactNode[] = [];
    // comments, strings, quoted identifiers, keywords
    const re = /(--[^\n]*)|('(?:[^']|'')*')|("(?:[^"]|"")*")|\b([A-Z]{2,})\b/g;
    let last = 0;
    let m: RegExpExecArray | null;
    let key = 0;
    while ((m = re.exec(sql))) {
        if (m.index > last) out.push(sql.slice(last, m.index));
        if (m[1]) out.push(<span key={key++} className="hl-comment">{m[1]}</span>);
        else if (m[2]) out.push(<span key={key++} className="hl-string">{m[2]}</span>);
        else if (m[3]) out.push(<span key={key++} className="hl-ident">{m[3]}</span>);
        else if (m[4] && new RegExp(KEYWORDS.source).test(m[4])) out.push(<span key={key++} className="hl-keyword">{m[4]}</span>);
        else out.push(m[0]);
        last = m.index + m[0].length;
    }
    out.push(sql.slice(last));
    return out;
}

export function DdlView({ ddl, onCopy, onOpenInEditor }: { ddl: string; onCopy: () => void; onOpenInEditor: () => void }) {
    const highlighted = useMemo(() => highlight(ddl), [ddl]);
    return (
        <div className="info-view ddl-view">
            <div className="ddl-actions">
                <button className="outline-button" onClick={onCopy}><i className="codicon codicon-copy" /><span>Copy</span></button>
                <button className="outline-button" onClick={onOpenInEditor}><i className="codicon codicon-go-to-file" /><span>Open in editor</span></button>
            </div>
            <pre className="ddl-code">{highlighted}</pre>
        </div>
    );
}

// ------------------------------------------------------------------ ER diagram

const BOX_WIDTH = 250;
const HEAD = 30;
const ROW = 22;
const MAX_ROWS = 16;
const GAP_X = 140;
const GAP_Y = 36;

interface Box {
    key: string;
    schema: string;
    table: string;
    main: boolean;
    x: number;
    y: number;
    columns: TableInfo["er"]["tables"][number]["columns"];
    more: number;
    height: number;
}

const tableKey = (schema: string, table: string) => `${schema}.${table}`;

function layout(info: TableInfo): Box[] {
    const mainKey = tableKey(info.schema, info.table);
    const byKey = new Map(info.er.tables.map((t) => [tableKey(t.schema, t.table), t] as const));
    // tables this one points to on the right, tables pointing to it on the left
    const right: string[] = [];
    const left: string[] = [];
    for (const r of info.er.relations) {
        const from = tableKey(r.from.schema, r.from.table);
        const to = tableKey(r.to.schema, r.to.table);
        if (from === mainKey && to !== mainKey && !right.includes(to)) right.push(to);
    }
    for (const r of info.er.relations) {
        const from = tableKey(r.from.schema, r.from.table);
        if (from !== mainKey && !right.includes(from) && !left.includes(from)) left.push(from);
    }
    const boxOf = (key: string, x: number): Box => {
        const t = byKey.get(key)!;
        const related = new Set(info.er.relations.flatMap((r) => [
            ...(tableKey(r.from.schema, r.from.table) === key ? r.from.columns : []),
            ...(tableKey(r.to.schema, r.to.table) === key ? r.to.columns : []),
        ]));
        // keys and related columns first when the table is long
        const sorted = t.columns.length > MAX_ROWS
            ? [...t.columns.filter((c) => c.isPk || related.has(c.name)), ...t.columns.filter((c) => !c.isPk && !related.has(c.name))]
            : t.columns;
        const shown = t.main ? t.columns : sorted.slice(0, MAX_ROWS);
        const more = t.columns.length - shown.length;
        return { key, schema: t.schema, table: t.table, main: t.main, x, y: 0, columns: shown, more, height: HEAD + shown.length * ROW + (more ? ROW : 0) + 6 };
    };
    const columnX = { left: 0, main: left.length ? BOX_WIDTH + GAP_X : 0 };
    const rightX = columnX.main + BOX_WIDTH + GAP_X;
    const stack = (keys: string[], x: number) => {
        let y = 0;
        return keys.filter((k) => byKey.has(k)).map((k) => {
            const box = boxOf(k, x);
            box.y = y;
            y += box.height + GAP_Y;
            return box;
        });
    };
    const leftBoxes = stack(left, columnX.left);
    const rightBoxes = stack(right, rightX);
    const main = boxOf(mainKey, columnX.main);
    // vertically center the columns against each other
    const heightOf = (boxes: Box[]) => (boxes.length ? boxes[boxes.length - 1].y + boxes[boxes.length - 1].height : 0);
    const tallest = Math.max(heightOf(leftBoxes), heightOf(rightBoxes), main.height);
    const shift = (boxes: Box[], h: number) => boxes.forEach((b) => { b.y += (tallest - h) / 2; });
    shift(leftBoxes, heightOf(leftBoxes));
    shift(rightBoxes, heightOf(rightBoxes));
    main.y = (tallest - main.height) / 2;
    return [...leftBoxes, main, ...rightBoxes];
}

function rowY(box: Box, column: string): number {
    const index = box.columns.findIndex((c) => c.name === column);
    return box.y + HEAD + (index < 0 ? -HEAD / 2 : index * ROW + ROW / 2);
}

export function ErView({ info, onOpenTable, onCopySvg }: { info: TableInfo; onOpenTable: OpenTable; onCopySvg: (svg: string) => void }) {
    const boxes = useMemo(() => layout(info), [info]);
    const svgRef = useRef<SVGSVGElement>(null);
    const width = Math.max(...boxes.map((b) => b.x + BOX_WIDTH), BOX_WIDTH) + 40;
    const height = Math.max(...boxes.map((b) => b.y + b.height), 100) + 40;
    const [view, setView] = useState({ x: -20, y: -20, scale: 1 });
    const drag = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);
    const byKey = new Map(boxes.map((b) => [b.key, b] as const));

    const edges = info.er.relations.map((r) => {
        const from = byKey.get(tableKey(r.from.schema, r.from.table));
        const to = byKey.get(tableKey(r.to.schema, r.to.table));
        if (!from || !to) return null;
        const y1 = rowY(from, r.from.columns[0]);
        const y2 = rowY(to, r.to.columns[0]);
        if (from === to) {
            // self reference: a loop on the right side
            const x = from.x + BOX_WIDTH;
            return { r, d: `M ${x} ${y1} C ${x + 60} ${y1}, ${x + 60} ${y2}, ${x} ${y2}`, x1: x, y1, dir1: 1, x2: x, y2, dir2: 1 };
        }
        const fromLeft = from.x < to.x;
        const x1 = fromLeft ? from.x + BOX_WIDTH : from.x;
        const x2 = fromLeft ? to.x : to.x + BOX_WIDTH;
        const bend = Math.max(40, Math.abs(x2 - x1) / 2);
        const s = fromLeft ? 1 : -1;
        return { r, d: `M ${x1} ${y1} C ${x1 + s * bend} ${y1}, ${x2 - s * bend} ${y2}, ${x2} ${y2}`, x1, y1, dir1: s, x2, y2, dir2: -s };
    }).filter(Boolean) as { r: TableInfo["er"]["relations"][number]; d: string; x1: number; y1: number; dir1: number; x2: number; y2: number; dir2: number }[];

    const fit = () => setView({ x: -20, y: -20, scale: 1 });
    const viewBox = `${view.x} ${view.y} ${width / view.scale} ${height / view.scale}`;

    return (
        <div className="info-view er-view">
            <div className="ddl-actions">
                <span className="muted">{boxes.length} table(s), {edges.length} relation(s) · drag to move, wheel to zoom, double-click a table to open it</span>
                <div className="spacer" />
                <button className="icon-button" title="Zoom in" onClick={() => setView((v) => ({ ...v, scale: Math.min(4, v.scale * 1.2) }))}><i className="codicon codicon-zoom-in" /></button>
                <button className="icon-button" title="Zoom out" onClick={() => setView((v) => ({ ...v, scale: Math.max(0.2, v.scale / 1.2) }))}><i className="codicon codicon-zoom-out" /></button>
                <button className="icon-button" title="Fit" onClick={fit}><i className="codicon codicon-screen-normal" /></button>
                <button className="outline-button" title="Copy the diagram as SVG" onClick={() => svgRef.current && onCopySvg(svgRef.current.outerHTML)}><i className="codicon codicon-copy" /><span>SVG</span></button>
            </div>
            <svg
                ref={svgRef}
                className="er-svg"
                xmlns="http://www.w3.org/2000/svg"
                viewBox={viewBox}
                onWheel={(event) => {
                    const factor = event.deltaY < 0 ? 1.1 : 1 / 1.1;
                    setView((v) => ({ ...v, scale: Math.min(4, Math.max(0.2, v.scale * factor)) }));
                }}
                onMouseDown={(event) => { drag.current = { x: event.clientX, y: event.clientY, vx: view.x, vy: view.y }; }}
                onMouseMove={(event) => {
                    const d = drag.current;
                    if (!d) return;
                    setView((v) => ({ ...v, x: d.vx - (event.clientX - d.x) / v.scale, y: d.vy - (event.clientY - d.y) / v.scale }));
                }}
                onMouseUp={() => { drag.current = null; }}
                onMouseLeave={() => { drag.current = null; }}
            >
                <style>{`
                    .er-box{fill:var(--vscode-editorWidget-background,#252526);stroke:var(--vscode-editorWidget-border,#454545)}
                    .er-box.main{stroke:var(--vscode-focusBorder,#0078d4);stroke-width:2}
                    .er-head{fill:var(--vscode-sideBarSectionHeader-background,#2d2d2d)}
                    .er-title{fill:var(--vscode-foreground,#ccc);font-weight:600;font-size:13px}
                    .er-col{fill:var(--vscode-foreground,#ccc);font-size:12px}
                    .er-type{fill:var(--vscode-descriptionForeground,#999);font-size:11px}
                    .er-pk{fill:#e2c08d}.er-fk{fill:#4fc1ff}
                    .er-edge{fill:none;stroke:var(--vscode-charts-blue,#3794ff);stroke-width:1.5}
                    .er-mark{stroke:var(--vscode-charts-blue,#3794ff);stroke-width:1.5;fill:none}
                `}</style>
                {edges.map((e) => (
                    <g key={e.r.name + e.r.from.table}>
                        <title>{`${e.r.name}: ${e.r.from.table}(${e.r.from.columns.join(", ")}) → ${e.r.to.table}(${e.r.to.columns.join(", ")})`}</title>
                        <path className="er-edge" d={e.d} />
                        {/* many side: crow's foot */}
                        <path className="er-mark" d={`M ${e.x1 + e.dir1 * 12} ${e.y1} L ${e.x1} ${e.y1 - 6} M ${e.x1 + e.dir1 * 12} ${e.y1} L ${e.x1} ${e.y1 + 6} M ${e.x1 + e.dir1 * 12} ${e.y1} L ${e.x1} ${e.y1}`} />
                        {/* one side: bar */}
                        <path className="er-mark" d={`M ${e.x2 + e.dir2 * 8} ${e.y2 - 6} L ${e.x2 + e.dir2 * 8} ${e.y2 + 6}`} />
                    </g>
                ))}
                {boxes.map((b) => (
                    <g key={b.key} transform={`translate(${b.x} ${b.y})`} style={{ cursor: b.main ? "default" : "pointer" }} onDoubleClick={() => !b.main && onOpenTable(b.schema, b.table)}>
                        <title>{`${b.schema}.${b.table}${b.main ? "" : " (double-click to open)"}`}</title>
                        <rect className={`er-box ${b.main ? "main" : ""}`} width={BOX_WIDTH} height={b.height} rx={6} />
                        <path className="er-head" d={`M 1 ${HEAD} V 7 Q 1 1 7 1 H ${BOX_WIDTH - 7} Q ${BOX_WIDTH - 1} 1 ${BOX_WIDTH - 1} 7 V ${HEAD} Z`} />
                        <text className="er-title" x={10} y={20}>{b.schema === info.schema ? b.table : `${b.schema}.${b.table}`}</text>
                        {b.columns.map((c, i) => (
                            <Fragment key={c.name}>
                                {c.isPk ? <text className="er-pk" x={10} y={HEAD + i * ROW + 15} fontSize={11}>PK</text>
                                    : c.isFk ? <text className="er-fk" x={10} y={HEAD + i * ROW + 15} fontSize={11}>FK</text> : null}
                                <text className="er-col" x={34} y={HEAD + i * ROW + 15}>{c.name.length > 20 ? c.name.slice(0, 19) + "…" : c.name}{c.notNull ? "" : "?"}</text>
                                <text className="er-type" x={BOX_WIDTH - 10} y={HEAD + i * ROW + 15} textAnchor="end">{c.type.length > 16 ? c.type.slice(0, 15) + "…" : c.type}</text>
                            </Fragment>
                        ))}
                        {b.more > 0 && <text className="er-type" x={34} y={HEAD + b.columns.length * ROW + 15}>… {b.more} more column(s)</text>}
                    </g>
                ))}
            </svg>
        </div>
    );
}
