import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { commands, ConfigurationTarget, env, extensions, Uri, window, workspace } from "vscode";
import { CacheKey, Constants } from "@/common/constants";
import { Global } from "@/common/global";
import { GlobalState, WorkState } from "@/common/state";
import { Hanlder, ViewManager } from "@/common/viewManager";
import { DbTreeDataProvider } from "@/provider/treeDataProvider";
import { DatabaseCache } from "../common/databaseCache";
import { ConnectionManager } from "../connectionManager";

type Scope = "global" | "workspace";

/** VS Code configuration keys (under Constants.CONFIG_PREFIX) shown on the page, with package.json defaults. */
const CONFIG_DEFAULTS: { [key: string]: any } = {
    disableSqlCodeLen: false,
    highlightSQLBlock: false,
    defaultSelectLimit: 100,
    preferConnectionName: true,
    showUser: false,
    showView: true,
    showQuery: false,
    showProcedure: true,
    showFunction: true,
    showTrigger: false,
};

/** Grid view settings (GlobalState "grid.settings") shown on the page, with webview/grid defaults. */
const GRID_SETTINGS_KEY = "grid.settings";
const GRID_DEFAULTS: { [key: string]: any } = {
    autoCount: true,
    showCostTime: true,
    controllerColumn: true,
    rowNumbers: false,
};

/** Keys whose change affects the connection tree. */
const TREE_KEYS = ["showUser", "showView", "showQuery", "showProcedure", "showFunction", "showTrigger", "preferConnectionName"];

export class SettingsPage {

    public static open() {
        ViewManager.createWebviewPanel({
            path: "app", title: "Settings", splitView: false,
            iconPath: Global.getExtPath("resources", "icon", "state.svg"),
            eventHandler: (handler => {
                handler.on("init", () => {
                    handler.emit("route", "settings")
                }).on("route-settings", () => {
                    this.sendState(handler)
                }).on("updateConfig", async ({ key, value }) => {
                    await this.updateConfig(key, value)
                    this.sendState(handler)
                }).on("updateGrid", async ({ key, value }) => {
                    await this.updateGrid({ [key]: value })
                    this.sendState(handler)
                }).on("reset", async (keys: string[]) => {
                    for (const key of keys || []) {
                        if (key in CONFIG_DEFAULTS) {
                            // remove the user value so the package.json default applies again
                            await workspace.getConfiguration(Constants.CONFIG_PREFIX).update(key, undefined, ConfigurationTarget.Global)
                        }
                    }
                    const gridReset = {};
                    for (const key of keys || []) {
                        if (key in GRID_DEFAULTS) gridReset[key] = GRID_DEFAULTS[key];
                    }
                    if (Object.keys(gridReset).length) await this.updateGrid(gridReset)
                    if ((keys || []).some(key => TREE_KEYS.includes(key))) DbTreeDataProvider.refresh()
                    this.sendState(handler)
                    handler.emit("toast", "Restored defaults")
                }).on("editConnections", () => {
                    commands.executeCommand("dbcustom.connection.config")
                }).on("exportConnections", async (scope: Scope) => {
                    await this.exportConnections(scope, handler)
                }).on("importConnections", async (scope: Scope) => {
                    await this.importConnections(scope, handler)
                }).on("closeAllConnections", () => {
                    const count = this.closeAllConnections()
                    DbTreeDataProvider.refresh()
                    handler.emit("toast", count ? `Closed ${count} connection${count > 1 ? "s" : ""}` : "No active connections")
                }).on("clearCache", () => {
                    DatabaseCache.clearCache()
                    DbTreeDataProvider.refresh()
                    handler.emit("toast", "Cache cleared")
                }).on("reportIssue", () => {
                    const url = this.issueUrl()
                    if (url) env.openExternal(Uri.parse(url))
                })
            })
        })
    }

    private static sendState(handler: Hanlder) {
        const config = workspace.getConfiguration(Constants.CONFIG_PREFIX)
        const values = {}
        for (const key of Object.keys(CONFIG_DEFAULTS)) {
            values[key] = config.get(key, CONFIG_DEFAULTS[key])
        }
        const grid = GlobalState.get<object>(GRID_SETTINGS_KEY, null) || {}
        const gridValues = {}
        for (const key of Object.keys(GRID_DEFAULTS)) {
            gridValues[key] = grid[key] ?? GRID_DEFAULTS[key]
        }
        handler.emit("settingsData", { config: values, grid: gridValues, hasWorkspace: !!workspace.workspaceFolders?.length, issueUrl: this.issueUrl() })
    }

    /** issue tracker from package.json "bugs" (empty until the project has a public repository) */
    private static issueUrl(): string {
        const pkg = extensions.getExtension(Constants.EXTENSION_ID)?.packageJSON
        const bugs = pkg && pkg.bugs
        return (typeof bugs == "string" ? bugs : bugs && bugs.url) || ""
    }

    private static async updateConfig(key: string, value: any) {
        if (!(key in CONFIG_DEFAULTS)) return;
        if (key == "defaultSelectLimit") {
            value = parseInt(value)
            if (!(value > 0)) return;
        }
        await workspace.getConfiguration(Constants.CONFIG_PREFIX).update(key, value, ConfigurationTarget.Global)
        if (TREE_KEYS.includes(key)) DbTreeDataProvider.refresh()
    }

    /** Writes into "grid.settings", keeping the fields this page does not know about. */
    private static async updateGrid(patch: object) {
        const current = GlobalState.get<object>(GRID_SETTINGS_KEY, null) || {}
        await GlobalState.update(GRID_SETTINGS_KEY, { ...current, ...patch })
    }

    private static state(scope: Scope) {
        return scope == "global" ? GlobalState : WorkState;
    }

    private static async exportConnections(scope: Scope, handler: Hanlder) {
        const state = this.state(scope)
        const data = {
            database: state.get(CacheKey.DATBASE_CONECTIONS, {}) || {},
            nosql: state.get(CacheKey.NOSQL_CONNECTION, {}) || {},
        }
        const baseDir = workspace.workspaceFolders?.[0]?.uri.fsPath || os.homedir()
        const uri = await window.showSaveDialog({
            defaultUri: Uri.file(path.join(baseDir, `database-connections-${scope}.json`)),
            filters: { JSON: ["json"] },
            saveLabel: "Export",
        })
        if (!uri) return;
        try {
            fs.writeFileSync(uri.fsPath, JSON.stringify(data, null, 2), "utf8")
            const count = Object.keys(data.database).length + Object.keys(data.nosql).length
            handler.emit("toast", `Exported ${count} connection${count == 1 ? "" : "s"}`)
        } catch (error) {
            window.showErrorMessage(`Export connections fail: ${error.message}`)
        }
    }

    private static async importConnections(scope: Scope, handler: Hanlder) {
        if (scope == "workspace" && !workspace.workspaceFolders?.length) {
            window.showWarningMessage("No workspace is open, connections imported to the workspace scope would be lost.")
        }
        const uris = await window.showOpenDialog({
            canSelectFiles: true, canSelectFolders: false, canSelectMany: false,
            filters: { JSON: ["json"] }, openLabel: "Import",
        })
        if (!uris?.length) return;
        let data: any;
        try {
            data = JSON.parse(fs.readFileSync(uris[0].fsPath, "utf8"))
        } catch (error) {
            window.showErrorMessage(`Parse connection file fail: ${error.message}`)
            return;
        }
        const isMap = (value: any) => value && typeof value == "object" && !Array.isArray(value);
        if (!isMap(data) || (!isMap(data.database) && !isMap(data.nosql))) {
            window.showErrorMessage("Invalid connection file, expect {\"database\": {...}, \"nosql\": {...}}.")
            return;
        }
        const state = this.state(scope)
        let count = 0;
        for (const [key, imported] of [[CacheKey.DATBASE_CONECTIONS, data.database], [CacheKey.NOSQL_CONNECTION, data.nosql]]) {
            if (!isMap(imported)) continue;
            const current = state.get<object>(key, {}) || {}
            await state.update(key, { ...current, ...imported })
            count += Object.keys(imported).length
        }
        DbTreeDataProvider.refresh()
        handler.emit("toast", `Imported ${count} connection${count == 1 ? "" : "s"}`)
    }

    /** ConnectionManager has no "close all" method, so every alive connection is removed one by one. */
    private static closeAllConnections(): number {
        const alive: { [key: string]: any } = (ConnectionManager as any).alivedConnection || {}
        const keys = Object.keys(alive).filter(key => alive[key])
        for (const key of keys) {
            ConnectionManager.removeConnection(key)
        }
        return keys.length;
    }

}
