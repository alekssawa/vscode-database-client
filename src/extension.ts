"use strict";

import * as vscode from "vscode";
import { CodeCommand } from "./common/constants";
import { ConnectionNode } from "./model/database/connectionNode";
import { SchemaNode } from "./model/database/schemaNode";
import { UserGroup } from "./model/database/userGroup";
import { CopyAble } from "./model/interface/copyAble";
import { FunctionNode } from "./model/main/function";
import { FunctionGroup } from "./model/main/functionGroup";
import { ProcedureNode } from "./model/main/procedure";
import { ProcedureGroup } from "./model/main/procedureGroup";
import { TableGroup } from "./model/main/tableGroup";
import { TableNode } from "./model/main/tableNode";
import { TriggerNode } from "./model/main/trigger";
import { TriggerGroup } from "./model/main/triggerGroup";
import { ViewGroup } from "./model/main/viewGroup";
import { ViewNode } from "./model/main/viewNode";
import { ColumnNode } from "./model/other/columnNode";
import { Console } from "./common/Console";
// Don't change last order, it will occur circular reference
import { ServiceManager } from "./service/serviceManager";
import { QueryUnit } from "./service/queryUnit";
import { FileManager } from "./common/filesManager";
import { ConnectionManager } from "./service/connectionManager";
import { QueryNode } from "./model/query/queryNode";
import { QueryGroup } from "./model/query/queryGroup";
import { Node } from "./model/interface/node";
import { DbTreeDataProvider } from "./provider/treeDataProvider";
import { UserNode } from "./model/database/userNode";
import { EsConnectionNode } from "./model/es/model/esConnectionNode";
import { ESIndexNode } from "./model/es/model/esIndexNode";
import { activeEs } from "./model/es/provider/main";
import { RedisConnectionNode } from "./model/redis/redisConnectionNode";
import KeyNode from "./model/redis/keyNode";
import { DiffService } from "./service/diff/diffService";
import { DatabaseCache } from "./service/common/databaseCache";
import { FileNode } from "./model/ssh/fileNode";
import { SSHConnectionNode } from "./model/ssh/sshConnectionNode";
import { FTPFileNode } from "./model/ftp/ftpFileNode";
import { HistoryNode } from "./provider/history/historyNode";
import { ConnectService } from "./service/connect/connectService";
import { SettingsPage } from "./service/setting/settingsPage";

export function activate(context: vscode.ExtensionContext) {

    const serviceManager = new ServiceManager(context)

    activeEs(context)

    ConnectionNode.init()
    context.subscriptions.push(
        ...serviceManager.init(),
        vscode.window.onDidChangeActiveTextEditor(detectActive),
        ConnectService.listenConfig(),
        ...initCommand({
            // util
            ...{
                [CodeCommand.Refresh]: async (node: Node) => {
                    if (node) {
                        await node.getChildren(true)
                    } else {
                        DatabaseCache.clearCache()
                    }
                    DbTreeDataProvider.refresh(node)
                },
                [CodeCommand.RecordHistory]: (sql: string, costTime: number) => {
                    serviceManager.historyService.recordHistory(sql, costTime);
                },
                "dbcustom.history.open": () => serviceManager.historyService.showHistory(),
                "dbcustom.setting.open": () => {
                    serviceManager.settingService.open();
                },
                "dbcustom.settings.page": () => {
                    SettingsPage.open();
                },
                "dbcustom.server.info": (connectionNode: ConnectionNode) => {
                    serviceManager.statusService.show(connectionNode)
                },
                "dbcustom.name.copy": (copyAble: CopyAble) => {
                    copyAble.copyName();
                },
            },
            // connection
            ...{
                "dbcustom.connection.add": () => {
                    serviceManager.connectService.openConnect(serviceManager.provider)
                },
                "dbcustom.connection.edit": (connectionNode: ConnectionNode) => {
                    serviceManager.connectService.openConnect(connectionNode.provider, connectionNode)
                },
                "dbcustom.connection.config": () => {
                    serviceManager.connectService.openConfig()
                },
                "dbcustom.connection.open": (connectionNode: ConnectionNode) => {
                    connectionNode.provider.openConnection(connectionNode)
                },
                "dbcustom.connection.disable": (connectionNode: ConnectionNode) => {
                    connectionNode.provider.disableConnection(connectionNode)
                },
                "dbcustom.connection.delete": (connectionNode: ConnectionNode) => {
                    connectionNode.deleteConnection(context);
                },
                "dbcustom.host.copy": (connectionNode: ConnectionNode) => {
                    connectionNode.copyName();
                },
            },
            // externel data
            ...{
                "dbcustom.struct.diff": () => {
                    new DiffService().startDiff(serviceManager.provider);
                },
                "dbcustom.data.export": (node: SchemaNode | TableNode) => {
                    ServiceManager.getDumpService(node.dbType).dump(node, true)
                },
                "dbcustom.struct.export": (node: SchemaNode | TableNode) => {
                    ServiceManager.getDumpService(node.dbType).dump(node, false)
                },
                "dbcustom.document.generate": (node: SchemaNode | TableNode) => {
                    ServiceManager.getDumpService(node.dbType).generateDocument(node)
                },
                "dbcustom.data.import": (node: SchemaNode | ConnectionNode) => {
                    const importService=ServiceManager.getImportService(node.dbType);
                    vscode.window.showOpenDialog({ filters: importService.filter(), canSelectMany: false, openLabel: "Select sql file to import", canSelectFiles: true, canSelectFolders: false }).then((filePath) => {
                        if (filePath) {
                            importService.importSql(filePath[0].fsPath, node)
                        }
                    });
                },
            },
            // ssh
            ...{
                'dbcustom.ssh.folder.new': (parentNode: SSHConnectionNode) => parentNode.newFolder(),
                'dbcustom.ssh.file.new': (parentNode: SSHConnectionNode) => parentNode.newFile(),
                'dbcustom.ssh.host.copy': (parentNode: SSHConnectionNode) => parentNode.copyIP(),
                'dbcustom.ssh.forward.port': (parentNode: SSHConnectionNode) => parentNode.fowardPort(),
                'dbcustom.ssh.file.upload': (parentNode: SSHConnectionNode) => parentNode.upload(),
                'dbcustom.ssh.folder.open': (parentNode: SSHConnectionNode) => parentNode.openInTeriminal(),
                'dbcustom.ssh.path.copy': (node: Node) => node.copyName(),
                'dbcustom.ssh.socks.port': (parentNode: SSHConnectionNode) => parentNode.startSocksProxy(),
                'dbcustom.ssh.file.delete': (fileNode: FileNode | SSHConnectionNode) => fileNode.delete(),
                'dbcustom.ssh.file.open': (fileNode: FileNode | FTPFileNode) => fileNode.open(),
                'dbcustom.ssh.file.download': (fileNode: FileNode) => fileNode.download(),
            },
            // database
            ...{
                "dbcustom.db.active": () => {
                    serviceManager.provider.activeDb();
                },
                "dbcustom.db.truncate": (databaseNode: SchemaNode) => {
                    databaseNode.truncateDb();
                },
                "dbcustom.database.add": (connectionNode: ConnectionNode) => {
                    connectionNode.createDatabase();
                },
                "dbcustom.db.drop": (databaseNode: SchemaNode) => {
                    databaseNode.dropDatatabase();
                }
            },
            // mock
            ...{
                "dbcustom.mock.table": (tableNode: TableNode) => {
                    serviceManager.mockRunner.create(tableNode)
                },
                "dbcustom.mock.run": () => {
                    serviceManager.mockRunner.runMock()
                },
            },
            // user node
            ...{
                "dbcustom.change.user": (userNode: UserNode) => {
                    userNode.changePasswordTemplate();
                },
                "dbcustom.user.grant": (userNode: UserNode) => {
                    userNode.grandTemplate();
                },
                "dbcustom.user.sql": (userNode: UserNode) => {
                    userNode.selectSqlTemplate();
                },
            },
            // history
            ...{
                "dbcustom.history.view": (historyNode: HistoryNode) => {
                    historyNode.view()
                }
            },
            // query node
            ...{
                "dbcustom.runQuery": (sql:string) => {
                    if (typeof sql != 'string') { sql = null; }
                    QueryUnit.runQuery(sql, ConnectionManager.tryGetConnection());
                },
                "dbcustom.runAllQuery": () => {
                    QueryUnit.runQuery(null, ConnectionManager.tryGetConnection(), { runAll: true });
                },
                "dbcustom.query.switch": async (databaseOrConnectionNode: SchemaNode | ConnectionNode | EsConnectionNode | ESIndexNode) => {
                    if (databaseOrConnectionNode) {
                        await databaseOrConnectionNode.newQuery();
                    } else {
                        vscode.workspace.openTextDocument({ language: 'sql' }).then(async (doc) => {
                            vscode.window.showTextDocument(doc)
                        });
                    }
                },
                "dbcustom.query.run": (queryNode: QueryNode) => {
                    queryNode.run()
                },
                "dbcustom.query.open": (queryNode: QueryNode) => {
                    queryNode.open()
                },
                "dbcustom.query.add": (queryGroup: QueryGroup) => {
                    queryGroup.add();
                },
                "dbcustom.query.rename": (queryNode: QueryNode) => {
                    queryNode.rename()
                }
            },
            // redis
            ...{
                "dbcustom.redis.connection.status": (connectionNode: RedisConnectionNode) => connectionNode.showStatus(),
                "dbcustom.connection.terminal": (node: Node) => node.openTerminal(),
                "dbcustom.redis.key.detail": (keyNode: KeyNode) => keyNode.detail(),
                "dbcustom.redis.key.del": (keyNode: KeyNode) => keyNode.delete(),
            },
            // table node
            ...{
                "dbcustom.show.esIndex": (indexNode: ESIndexNode) => {
                    indexNode.viewData()
                },
                "dbcustom.table.truncate": (tableNode: TableNode) => {
                    tableNode.truncateTable();
                },
                "dbcustom.table.drop": (tableNode: TableNode) => {
                    tableNode.dropTable();
                },
                "dbcustom.table.source": (tableNode: TableNode) => {
                    if (tableNode) { tableNode.showSource(); }
                },
                "dbcustom.view.source": (tableNode: TableNode) => {
                    if (tableNode) { tableNode.showSource(); }
                },
                "dbcustom.table.show": (tableNode: TableNode) => {
                    if (tableNode) { tableNode.openInNew(); }
                },
            },
            // column node
            ...{
                "dbcustom.column.up": (columnNode: ColumnNode) => {
                    columnNode.moveUp();
                },
                "dbcustom.column.down": (columnNode: ColumnNode) => {
                    columnNode.moveDown();
                },
                "dbcustom.column.add": (tableNode: TableNode) => {
                    tableNode.addColumnTemplate();
                },
                "dbcustom.column.update": (columnNode: ColumnNode) => {
                    columnNode.updateColumnTemplate();
                },
                "dbcustom.column.drop": (columnNode: ColumnNode) => {
                    columnNode.dropColumnTemplate();
                },
            },
            // template
            ...{
                "dbcustom.table.find": (tableNode: TableNode) => {
                    tableNode.openTable();
                },
                "dbcustom.codeLens.run": (sql: string) => {
                    QueryUnit.runQuery(sql, ConnectionManager.tryGetConnection(), { split: true, recordHistory: true })
                },
                "dbcustom.table.design": (tableNode: TableNode) => {
                    tableNode.designTable();
                },
            },
            // show source
            ...{
                "dbcustom.show.procedure": (procedureNode: ProcedureNode) => {
                    procedureNode.showSource();
                },
                "dbcustom.show.function": (functionNode: FunctionNode) => {
                    functionNode.showSource();
                },
                "dbcustom.show.trigger": (triggerNode: TriggerNode) => {
                    triggerNode.showSource();
                },
            },
            // create template
            ...{
                "dbcustom.template.sql": (tableNode: TableNode) => {
                    tableNode.selectSqlTemplate();
                },
                "dbcustom.template.table": (tableGroup: TableGroup) => {
                    tableGroup.createTemplate();
                },
                "dbcustom.template.procedure": (procedureGroup: ProcedureGroup) => {
                    procedureGroup.createTemplate();
                },
                "dbcustom.template.view": (viewGroup: ViewGroup) => {
                    viewGroup.createTemplate();
                },
                "dbcustom.template.trigger": (triggerGroup: TriggerGroup) => {
                    triggerGroup.createTemplate();
                },
                "dbcustom.template.function": (functionGroup: FunctionGroup) => {
                    functionGroup.createTemplate();
                },
                "dbcustom.template.user": (userGroup: UserGroup) => {
                    userGroup.createTemplate();
                },
            },
            // drop template
            ...{
                "dbcustom.delete.user": (userNode: UserNode) => {
                    userNode.drop();
                },
                "dbcustom.delete.view": (viewNode: ViewNode) => {
                    viewNode.drop();
                },
                "dbcustom.delete.procedure": (procedureNode: ProcedureNode) => {
                    procedureNode.drop();
                },
                "dbcustom.delete.function": (functionNode: FunctionNode) => {
                    functionNode.drop();
                },
                "dbcustom.delete.trigger": (triggerNode: TriggerNode) => {
                    triggerNode.drop();
                },
            },
        }),
    );

}

export function deactivate() {
}

function detectActive(): void {
    const fileNode = ConnectionManager.getByActiveFile();
    if (fileNode) {
        ConnectionManager.changeActive(fileNode);
    }
}

function commandWrapper(commandDefinition: any, command: string): (...args: any[]) => any {
    return (...args: any[]) => {
        try {
            commandDefinition[command](...args);
        }catch (err) {
            Console.log(err);
        }
    };
}

function initCommand(commandDefinition: any): vscode.Disposable[] {

    const dispose = []

    for (const command in commandDefinition) {
        if (commandDefinition.hasOwnProperty(command)) {
            dispose.push(vscode.commands.registerCommand(command, commandWrapper(commandDefinition, command)))
        }
    }

    return dispose;
}


// refrences
// - when : https://code.visualstudio.com/docs/getstarted/keybindings#_when-clause-contexts