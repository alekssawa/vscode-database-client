import { FieldInfo } from "@/common/typeDef";
import { Util } from "@/common/util";
import { EsRequest } from "@/model/es/esRequest";
import { ServiceManager } from "@/service/serviceManager";
import { basename, extname } from "path";
import { commands, Uri, ViewColumn, window, workspace } from "vscode";
import { Trans } from "@/common/trans";
import { CodeCommand, ConfigKey, DatabaseType, MessageType } from "../../common/constants";
import { Global } from "../../common/global";
import { GlobalState } from "../../common/state";
import { ViewManager } from "../../common/viewManager";
import { Node } from "../../model/interface/node";
import { ColumnNode } from "../../model/other/columnNode";
import { ExportService } from "../export/exportService";
import { planImport, TableImportRequest } from "../import/tableImportService";
import { guardWrite, isWriteSql } from "../common/writeGuard";
import { loadTableInfo, splitTableName } from "../tableInfo/pgTableInfo";
import { QueryOption, QueryUnit } from "../queryUnit";
import { DataResponse } from "./queryResponse";

/** font size, row density... of the React grid view, shared by all result panels */
const GRID_SETTINGS_KEY = "grid.settings";
/** named filter + sort combinations per table */
const SAVED_VIEWS_KEY = "grid.savedViews";

export class QueryParam<T> {
    public connection: Node;
    public singlePage?: boolean;
    public type: MessageType;
    public res: T;
    public queryOption?: QueryOption;
}

export class QueryPage {

    private static exportService: ExportService = new ExportService()

    public static async send(queryParam: QueryParam<any>) {

        const dbOption: Node = queryParam.connection;
        await QueryPage.adaptData(queryParam);
        // PostgreSQL results use the new React grid view, the other databases keep the legacy Vue view.
        const useGrid = dbOption.dbType == DatabaseType.PG;
        const type = this.keepSingle(queryParam) + (useGrid ? '-grid' : '');

        ViewManager.createWebviewPanel({
            singlePage: true,
            splitView: this.isActiveSql(queryParam.queryOption),
            path: useGrid ? 'grid' : 'result', title: 'Query', type,
            iconPath: useGrid ? this.panelIcon(queryParam) : Global.getExtPath("resources", "icon", "query.svg"),
            eventHandler: async (handler) => {
                handler.on("init", () => {
                    if (useGrid) handler.emit("connectionInfo", { readOnly: !!dbOption.readOnly, remark: dbOption.remark || "", color: dbOption.color || "" });
                    if (queryParam.res?.table) {
                        handler.panel.title = queryParam.res.table;
                    }
                    // the panel is reused between results, so the icon is updated on every message
                    if (useGrid) handler.panel.iconPath = this.panelIcon(queryParam);
                    if (useGrid) handler.emit("gridSettings", GlobalState.get(GRID_SETTINGS_KEY, null));
                    queryParam.res.transId = Trans.transId;
                    queryParam.res.viewId = queryParam.queryOption?.viewId;
                    handler.emit(queryParam.type, { ...queryParam.res, dbType: dbOption.dbType })
                }).on('execute', (params) => {
                    // SQL typed in the result view goes to the history like SQL run from the editor
                    QueryUnit.runQuery(params.sql, dbOption, { ...queryParam.queryOption, recordHistory: true });
                }).on('next', async (params) => {
                    const executeTime = new Date().getTime();
                    const sql = ServiceManager.getPageService(dbOption.dbType).build(params.sql, params.pageNum, params.pageSize)
                    dbOption.execute(sql).then((rows) => {
                        const costTime = new Date().getTime() - executeTime;
                        handler.emit(MessageType.NEXT_PAGE, { sql, data: rows ,costTime})
                    }).catch(err => {
                        handler.emit(MessageType.ERROR, { sql, message: err?.message || String(err) })
                    })
                }).on("full", () => {
                    handler.panel.reveal(ViewColumn.One)
                }).on('esFilter', (query) => {
                    const esQuery = EsRequest.build(queryParam.res.sql, obj => {
                        obj.query = query;
                    })
                    QueryUnit.runQuery(esQuery, dbOption, queryParam.queryOption);
                }).on('esSort', (sort) => {
                    const esQuery = EsRequest.build(queryParam.res.sql, obj => {
                        obj.sort = sort;
                    })
                    QueryUnit.runQuery(esQuery, dbOption, queryParam.queryOption);
                }).on('copy', value => {
                    Util.copyToBoard(value)
                }).on('count', async (params) => {
                    if (dbOption.dbType == DatabaseType.MONGO_DB) {
                        const sql = params.sql.replace(/(.+?find\(.+?\)).+/i, '$1').replace("find", "count");
                        dbOption.execute(sql).then((count) => {
                            handler.emit('COUNT', { data: count })
                        })
                    } else {
                        dbOption.execute(params.sql.replace(/\bSELECT\b.+?\bFROM\b/i, 'select count(*) count from')).then((rows) => {
                            handler.emit('COUNT', { data: rows[0].count })
                        }).catch(err => {
                            handler.emit('COUNT', { data: null, error: err?.message || String(err) })
                        })
                    }
                }).on('export', (params) => {
                    this.exportService.export({ ...params.option, request: queryParam.res.request, dbOption }).then(() => {
                        handler.emit('EXPORT_DONE')
                    })
                }).on('import', async (request: TableImportRequest) => {
                    if (dbOption.readOnly) {
                        handler.emit('importResult', { success: false, message: "The connection is read-only (Advanced → Read Only)." })
                        return;
                    }
                    const filters = { csv: { "CSV": ["csv", "txt", "tsv"] }, xlsx: { "Excel": ["xlsx", "xls"] }, json: { "JSON": ["json"] } }[request.option.type];
                    const uris = await window.showOpenDialog({ canSelectMany: false, filters, openLabel: "Import", title: `Import into ${request.table}` });
                    if (!uris || !uris.length) {
                        handler.emit('importResult', { canceled: true })
                        return;
                    }
                    const file = uris[0].fsPath;
                    try {
                        const plan = planImport(file, request);
                        const executeTime = Date.now();
                        await dbOption.execute(plan.sql);
                        commands.executeCommand(CodeCommand.RecordHistory, `/* import ${basename(file)}: ${plan.rowCount} rows */ ${plan.sql.slice(0, 2000)}`, Date.now() - executeTime);
                        const ignored = plan.ignored.length ? `\nIgnored columns that are not in the table: ${plan.ignored.join(", ")}` : "";
                        handler.emit('importResult', { success: true, message: `Imported ${plan.rowCount} row(s) from ${basename(file)} into ${request.table}.${ignored}` })
                    } catch (err) {
                        handler.emit('importResult', { success: false, message: `Import failed, nothing was imported:\n${err?.message || String(err)}` })
                    }
                }).on('tableInfo', async ({ table }) => {
                    const [schema, name] = splitTableName(table, dbOption.schema);
                    try {
                        const info = await loadTableInfo((sql) => dbOption.execute<any[]>(sql) as Promise<any[]>, schema, name);
                        handler.emit('tableInfo', { table, info })
                    } catch (err) {
                        handler.emit('tableInfo', { table, error: err?.message || String(err) })
                    }
                }).on('openForeign', ({ schema, table, column, value }) => {
                    // the referenced row opens in its own panel (one panel per referenced table)
                    const target = schema && schema != dbOption.schema ? `"${schema.replace(/"/g, '""')}"."${table.replace(/"/g, '""')}"` : `"${table.replace(/"/g, '""')}"`;
                    const condition = value === null ? `"${column.replace(/"/g, '""')}" IS NULL` : `"${column.replace(/"/g, '""')}" = '${String(value).replace(/'/g, "''")}'`;
                    QueryUnit.runQuery(`SELECT * FROM ${target} WHERE ${condition};`, dbOption, { viewId: `fk:${schema}.${table}`, split: false });
                }).on('openTable', ({ schema, table }) => {
                    const quote = (name: string) => `"${String(name).replace(/"/g, '""')}"`;
                    const target = schema && schema != dbOption.schema ? `${quote(schema)}.${quote(table)}` : quote(table);
                    const limit = Global.getConfig(ConfigKey.DEFAULT_LIMIT, 100);
                    QueryUnit.runQuery(`SELECT * FROM ${target} LIMIT ${limit};`, dbOption, { viewId: `table:${schema}.${table}`, split: false });
                }).on('openSql', async ({ sql }) => {
                    const document = await workspace.openTextDocument({ language: "sql", content: sql });
                    await window.showTextDocument(document, ViewColumn.Active);
                }).on('explain', async ({ sql, analyze }) => {
                    const statement = String(sql || "").trim().replace(/;\s*$/, "");
                    // ANALYZE really runs the statement: only for reading queries
                    const withAnalyze = !!analyze && !isWriteSql(statement);
                    const explainSql = `EXPLAIN (${withAnalyze ? "ANALYZE, BUFFERS, " : ""}VERBOSE, FORMAT JSON) ${statement}`;
                    try {
                        const rows = await dbOption.execute<any[]>(explainSql);
                        let plan = rows?.[0]?.["QUERY PLAN"];
                        if (typeof plan === "string") plan = JSON.parse(plan);
                        handler.emit('explainResult', { sql: statement, analyze: withAnalyze, analyzeRefused: !!analyze && !withAnalyze, plan })
                    } catch (err) {
                        handler.emit('explainResult', { sql: statement, error: err?.message || String(err) })
                    }
                }).on('loadSavedViews', ({ table }) => {
                    const all = GlobalState.get<{ [key: string]: any[] }>(SAVED_VIEWS_KEY, {});
                    handler.emit('savedViews', { table, views: all[this.savedViewKey(dbOption, table)] || [] })
                }).on('saveSavedViews', ({ table, views }) => {
                    const all = { ...GlobalState.get<{ [key: string]: any[] }>(SAVED_VIEWS_KEY, {}) };
                    const key = this.savedViewKey(dbOption, table);
                    if (views?.length) all[key] = views; else delete all[key];
                    GlobalState.update(SAVED_VIEWS_KEY, all)
                }).on('saveGridSettings', (settings) => {
                    GlobalState.update(GRID_SETTINGS_KEY, settings)
                }).on('changePageSize', (pageSize) => {
                    Global.updateConfig(ConfigKey.DEFAULT_LIMIT, pageSize)
                }).on('dataModify', () => {
                    if (handler.panel.title.indexOf("*") == -1) handler.panel.title = `${handler.panel.title}*`
                }).on("saveModify", async (sql) => {
                    const refused = await guardWrite(dbOption, sql);
                    if (refused) {
                        handler.emit("updateFail", { message: refused })
                        return;
                    }
                    const executeTime = Date.now();
                    dbOption.execute(sql).then(() => {
                        commands.executeCommand(CodeCommand.RecordHistory, sql, Date.now() - executeTime);
                        handler.emit('updateSuccess')
                        handler.panel.title = handler.panel.title.replace("*", "")
                    }).catch(err => {
                        handler.emit("updateFail", { message: err?.message || String(err) })
                    })
                })
            }
        });

    }

    /** connection + database + schema-qualified table, so equal table names in other databases do not mix */
    private static savedViewKey(dbOption: Node, table: string): string {
        const [schema, name] = splitTableName(table, dbOption.schema);
        return `${dbOption.key || dbOption.host}|${dbOption.database || ""}|${schema}.${name}`;
    }

    /** outline table icon for table data, the colored query icon for other results */
    private static panelIcon(queryParam: QueryParam<any>): Uri | { light: Uri; dark: Uri } {
        if (queryParam.res?.table) {
            return {
                light: Uri.file(Global.getExtPath("resources", "icon", "table-light.svg")),
                dark: Uri.file(Global.getExtPath("resources", "icon", "table-dark.svg")),
            };
        }
        return Uri.file(Global.getExtPath("resources", "icon", "query.svg"));
    }

    private static async adaptData(queryParam: QueryParam<any>) {
        switch (queryParam.type) {
            case MessageType.DATA:
                if (queryParam.connection.dbType == DatabaseType.ES) {
                    await this.loadEsColumnList(queryParam);
                } else if (queryParam.connection.dbType == DatabaseType.MONGO_DB) {
                    await this.loadMongoColumnList(queryParam);
                } else {
                    await this.loadColumnList(queryParam);
                }
                const pageSize = ServiceManager.getPageService(queryParam.connection.dbType).getPageSize(queryParam.res.sql);
                ((queryParam.res) as DataResponse).pageSize = (queryParam.res.data?.length && queryParam.res.data.length > pageSize)
                    ? queryParam.res.data.length : pageSize;
                break;
            case MessageType.MESSAGE_BLOCK:
                queryParam.res.message = `EXECUTE SUCCESS:<br><br>&nbsp;&nbsp;${queryParam.res.sql}`;
                break;
            case MessageType.DML:
            case MessageType.DDL:
                queryParam.res.message = `EXECUTE SUCCESS:<br><br>&nbsp;&nbsp;${queryParam.res.sql}<br><br>AffectedRows : ${queryParam.res.affectedRows}`;
                break;
            case MessageType.ERROR:
                queryParam.res.message = `EXECUTE FAIL:<br><br>&nbsp;&nbsp;${queryParam.res.sql}<br><br>Message :<br><br>&nbsp;&nbsp;${queryParam.res.message}`;
                break;
        }
    }

    private static keepSingle(queryParam: QueryParam<any>) {
        if (typeof queryParam.singlePage == 'undefined') {
            queryParam.singlePage = true;
        }
        if (!queryParam.queryOption) {
            queryParam.queryOption = {
                viewId: "Query"
            }
        }
        return queryParam.queryOption.viewId;
    }

    private static isActiveSql(option: QueryOption): boolean {

        if (!window.activeTextEditor || !window.activeTextEditor.document || option.split === false) { return false; }

        const extName = extname(window.activeTextEditor.document.fileName)?.toLowerCase()
        const fileName = basename(window.activeTextEditor.document.fileName)?.toLowerCase()

        return extName == '.sql' || fileName.match(/mock.json$/) != null || extName == '.es';
    }

    private static async loadEsColumnList(queryParam: QueryParam<DataResponse>) {
        const indexName = queryParam.res.sql.split(' ')[1].split('/')[1];
        queryParam.res.table = indexName
        // count, continue
        if (queryParam.res.fields.length == 1) {
            queryParam.res.columnList = queryParam.res.fields as any[]
            return;
        }
        queryParam.res.primaryKey = '_id'
        queryParam.res.tableCount = 1

        queryParam.res.columnList = queryParam.res.fields.slice(4) as any[]
    }

    private static async loadMongoColumnList(queryParam: QueryParam<DataResponse>) {
        const parse = queryParam.res.sql.match(/db\('(.+?)'\)\.collection\('(.+?)'\)/);
        queryParam.res.database = parse[1]
        queryParam.res.table = parse[2]
        queryParam.res.primaryKey = '_id'
        queryParam.res.tableCount = 1
        queryParam.res.columnList = queryParam.res.fields as any[]
    }

    private static async loadColumnList(queryParam: QueryParam<DataResponse>) {
        // fix null point on result view
        queryParam.res.columnList = []
        const sqlList = queryParam.res.sql.match(/(?<=\b(from|join)\b\s*)(\S+)/gi)
        if (!sqlList || sqlList.length == 0) {
            return;
        }

        // the regex grabs the whole word after FROM, e.g. `products;` or `products)`
        let tableName = sqlList[0].replace(/[;,)]+$/, '')
        let database: string;

        if (queryParam.connection.dbType == DatabaseType.MSSQL && tableName.indexOf(".") != -1) {
            tableName = tableName.split(".")[1]
        }

        // mysql直接从结果集拿
        const fields = queryParam.res.fields
        if (fields && fields[0]?.orgTable) {
            tableName = fields[0].orgTable;
            database = fields[0].schema || fields[0].db;
            queryParam.res.database = database;
        } else {
            tableName = tableName.replace(/^"?(.+?)"?$/, '$1')
        }

        const tableNode = queryParam.connection.getByRegion(tableName)
        if (tableNode) {
            let primaryKey: string;
            let primaryKeyList = [];
            const columnList = (await tableNode.getChildren()).map((columnNode: ColumnNode) => {
                if (columnNode.isPrimaryKey) {
                    primaryKey = columnNode.column.name;
                    primaryKeyList.push(columnNode.column)
                }
                return columnNode.column;
            });
            queryParam.res.primaryKey = primaryKey;
            queryParam.res.columnList = columnList;
            queryParam.res.primaryKeyList = primaryKeyList;
            // compatible sqlite empty result.
            if (queryParam.res.fields.length == 0) {
                queryParam.res.fields = columnList as any as FieldInfo[];
            }
        }
        queryParam.res.tableCount = sqlList.length;
        queryParam.res.table = tableName;
    }

}