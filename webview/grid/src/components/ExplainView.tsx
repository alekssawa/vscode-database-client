import { useMemo, useState } from "react";

export interface ExplainResult {
    sql: string;
    analyze?: boolean;
    analyzeRefused?: boolean;
    plan?: any;
    error?: string;
}

interface PlanRow {
    id: number;
    depth: number;
    node: any;
    title: string;
    detail: string;
    /** actual ms of this node without its children (ANALYZE) */
    exclusive: number;
    total: number;
    rowsEstimate: number;
    rowsActual: number | null;
    /** how far the planner's row estimate was off (>= 1) */
    misestimate: number;
    hasChildren: boolean;
}

const DETAIL_KEYS = [
    "Index Cond", "Recheck Cond", "Filter", "Join Filter", "Hash Cond", "Merge Cond", "Sort Key", "Group Key", "Output",
    "Rows Removed by Filter", "Rows Removed by Join Filter", "Rows Removed by Index Recheck", "Heap Fetches",
    "Sort Method", "Sort Space Used", "Peak Memory Usage", "Hash Buckets", "Hash Batches", "Workers Planned", "Workers Launched",
    "Shared Hit Blocks", "Shared Read Blocks", "Shared Dirtied Blocks", "Temp Read Blocks", "Temp Written Blocks", "Strategy", "Partial Mode",
];

function titleOf(node: any): string {
    let title = node["Node Type"];
    if (node["Join Type"] && /Join|Nested Loop/.test(title)) title = `${node["Join Type"]} ${title}`;
    if (node["Parallel Aware"]) title = `Parallel ${title}`;
    const target = node["Index Name"] ? `${node["Index Name"]} on ${node["Relation Name"] ?? ""}` : node["Relation Name"] || node["CTE Name"] || node["Function Name"] || "";
    const alias = node["Alias"] && node["Alias"] !== node["Relation Name"] ? ` ${node["Alias"]}` : "";
    return target ? `${title} — ${target}${alias}` : title;
}

function flatten(root: any): PlanRow[] {
    const rows: PlanRow[] = [];
    let id = 0;
    const walk = (node: any, depth: number) => {
        const loops = node["Actual Loops"] ?? 1;
        const total = (node["Actual Total Time"] ?? 0) * loops;
        const children: any[] = node.Plans || [];
        const childTime = children.reduce((sum, c) => sum + (c["Actual Total Time"] ?? 0) * (c["Actual Loops"] ?? 1), 0);
        const rowsActual = node["Actual Rows"] != null ? node["Actual Rows"] * loops : null;
        const rowsEstimate = (node["Plan Rows"] ?? 0) * loops;
        const misestimate = rowsActual == null ? 1 : Math.max(rowsActual, 1) / Math.max(rowsEstimate, 1);
        rows.push({
            id: id++,
            depth,
            node,
            title: titleOf(node),
            detail: node["Index Cond"] || node["Hash Cond"] || node["Filter"] || node["Join Filter"] || node["Merge Cond"] || "",
            exclusive: Math.max(0, total - childTime),
            total,
            rowsEstimate,
            rowsActual,
            misestimate: misestimate < 1 ? 1 / misestimate : misestimate,
            hasChildren: children.length > 0,
        });
        children.forEach((c) => walk(c, depth + 1));
    };
    walk(root, 0);
    return rows;
}

const ms = (value: number) => (value >= 1000 ? `${(value / 1000).toFixed(2)} s` : `${value.toFixed(value < 10 ? 3 : 1)} ms`);

/** Visual EXPLAIN [ANALYZE]: the plan tree with time per node, row estimate errors and details. */
export function ExplainView({ result, onRerun, onCopy, onClose }: { result: ExplainResult | null; onRerun: (analyze: boolean) => void; onCopy: (text: string) => void; onClose: () => void }) {
    const [selected, setSelected] = useState<number | null>(null);
    const [raw, setRaw] = useState(false);
    // json may arrive as text depending on the driver's type parsers
    const plan = useMemo(() => {
        let value = result?.plan;
        try { if (typeof value === "string") value = JSON.parse(value); } catch { value = null; }
        return Array.isArray(value) ? value : value ? [value] : null;
    }, [result]);
    const top = plan?.[0];
    const rows = useMemo(() => (top?.Plan ? flatten(top.Plan) : []), [top]);
    const analyzed = !!result?.analyze;
    const totalTime = analyzed ? top?.["Execution Time"] ?? rows[0]?.total ?? 0 : 0;
    const maxCost = rows[0]?.node["Total Cost"] || 1;
    const selectedRow = rows.find((r) => r.id === selected);

    return (
        <div className="info-view explain-view">
            <div className="ddl-actions">
                <b>Query plan</b>
                {result && !result.error && (
                    <span className="muted">
                        {analyzed ? `Execution ${ms(top?.["Execution Time"] ?? 0)} · Planning ${ms(top?.["Planning Time"] ?? 0)}` : "Estimate only (EXPLAIN without ANALYZE)"}
                    </span>
                )}
                <div className="spacer" />
                <button className="outline-button" onClick={() => onRerun(true)} title="Runs the query and measures every step (reading queries only)"><i className="codicon codicon-play" /><span>Explain Analyze</span></button>
                <button className="outline-button" onClick={() => onRerun(false)} title="Plan only, the query is not executed"><i className="codicon codicon-graph" /><span>Explain</span></button>
                <button className={`icon-button ${raw ? "active" : ""}`} title="Raw JSON" onClick={() => setRaw(!raw)}><i className="codicon codicon-json" /></button>
                <button className="icon-button" title="Copy plan JSON" onClick={() => plan && onCopy(JSON.stringify(plan, null, 2))}><i className="codicon codicon-copy" /></button>
                <button className="icon-button" title="Close" onClick={onClose}><i className="codicon codicon-close" /></button>
            </div>
            {!result && <div className="muted info-empty">Running EXPLAIN…</div>}
            {result?.error && <div className="message error"><pre>{result.error}</pre></div>}
            {result?.analyzeRefused && <div className="message warning"><pre>ANALYZE executes the statement, so it is only used for reading queries. Showing the estimated plan.</pre></div>}
            {result && !result.error && (raw ? (
                <pre className="ddl-code">{JSON.stringify(plan, null, 2)}</pre>
            ) : (
                <div className="explain-body">
                    <table className="info-table explain-table">
                        <thead>
                            <tr>
                                <th>Node</th>
                                {analyzed && <th className="num">Self time</th>}
                                {analyzed && <th className="num">Total</th>}
                                <th className="num">Rows est.</th>
                                {analyzed && <th className="num">Rows actual</th>}
                                {analyzed && <th className="num">Loops</th>}
                                <th className="num">Cost</th>
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map((row) => {
                                const share = analyzed ? row.exclusive / Math.max(totalTime, 0.001) : (row.node["Total Cost"] - (row.node.Plans || []).reduce((s: number, c: any) => s + c["Total Cost"], 0)) / maxCost;
                                const level = share > 0.5 ? "hot" : share > 0.2 ? "warm" : "";
                                return (
                                    <tr key={row.id} className={`${selected === row.id ? "selected" : ""} ${level}`} onClick={() => setSelected(row.id)}>
                                        <td>
                                            <div className="plan-node" style={{ paddingLeft: row.depth * 18 }}>
                                                {row.depth > 0 && <span className="plan-arrow">↳</span>}
                                                <span className="plan-title">{row.title}</span>
                                                {row.detail && <span className="plan-detail mono">{row.detail}</span>}
                                            </div>
                                            <div className="plan-bar" style={{ marginLeft: row.depth * 18 }}><span style={{ width: `${Math.min(100, Math.max(0, share * 100))}%` }} /></div>
                                        </td>
                                        {analyzed && <td className="num">{ms(row.exclusive)}<div className="muted">{(Math.max(0, share) * 100).toFixed(0)}%</div></td>}
                                        {analyzed && <td className="num">{ms(row.total)}</td>}
                                        <td className="num">{Math.round(row.rowsEstimate).toLocaleString()}</td>
                                        {analyzed && (
                                            <td className={`num ${row.misestimate >= 10 ? "misestimate" : ""}`} title={row.misestimate >= 10 ? `The planner's estimate is off by ×${row.misestimate.toFixed(0)}: consider ANALYZE on the table or better statistics.` : ""}>
                                                {row.rowsActual?.toLocaleString()}{row.misestimate >= 10 && <div>×{row.misestimate.toFixed(0)}</div>}
                                            </td>
                                        )}
                                        {analyzed && <td className="num">{row.node["Actual Loops"]}</td>}
                                        <td className="num">{row.node["Total Cost"]?.toFixed(2)}</td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                    {selectedRow && (
                        <div className="plan-details">
                            <div className="info-title">{selectedRow.title}</div>
                            {DETAIL_KEYS.filter((k) => selectedRow.node[k] != null).map((k) => (
                                <div key={k} className="plan-detail-row">
                                    <span className="muted">{k}</span>
                                    <span className="mono">{Array.isArray(selectedRow.node[k]) ? selectedRow.node[k].join(", ") : String(selectedRow.node[k])}</span>
                                </div>
                            ))}
                            <div className="plan-detail-row"><span className="muted">Startup / Total cost</span><span className="mono">{selectedRow.node["Startup Cost"]} / {selectedRow.node["Total Cost"]}</span></div>
                            <div className="plan-detail-row"><span className="muted">Width</span><span className="mono">{selectedRow.node["Plan Width"]} bytes</span></div>
                        </div>
                    )}
                </div>
            ))}
        </div>
    );
}
