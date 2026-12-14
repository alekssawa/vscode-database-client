import { ConfigKey, Constants, ModelType } from "@/common/constants";
import { Global } from "@/common/global";
import { Util } from "@/common/util";
import { ViewManager } from "@/common/viewManager";
import { CommandKey, Node } from "@/model/interface/node";
import { NodeUtil } from "@/model/nodeUtil";
import * as path from "path";
import * as vscode from "vscode";
import { RedisFolderNode } from "./folderNode";
import RedisBaseNode from "./redisBaseNode";
import { splitRedisCommand } from "@/service/connect/redisConnection";
var commandExistsSync = require('command-exists').sync;

export class RedisConnectionNode extends RedisBaseNode {


    contextValue = ModelType.REDIS_CONNECTION;
    iconPath: string | vscode.ThemeIcon = path.join(Constants.RES_PATH, `image/redis_connection.png`);

    constructor(readonly key: string, readonly parent: Node) {
        super(key)
        this.init(parent)
        this.label = (this.usingSSH) ? `${this.ssh.host}@${this.ssh.port}` : `${this.host}@${this.port}`;
        if ( parent.name) {
            this.name = parent.name
            const preferName = Global.getConfig(ConfigKey.PREFER_CONNECTION_NAME, true)
            preferName ? this.label = parent.name : this.description = parent.name;
        }
        if (this.disable) {
            this.collapsibleState = vscode.TreeItemCollapsibleState.None;
            this.description = (this.description||'') + " closed"
            return;
        }
    }

    async getChildren(): Promise<RedisBaseNode[]> {
        const client = await this.getClient()
        // SCAN instead of KEYS: KEYS blocks the whole server on big databases
        const keys = new Set<string>()
        let cursor = "0"
        do {
            const [next, batch] = await client.scan(cursor, "MATCH", this.pattern, "COUNT", 1000)
            cursor = next
            for (const key of batch) keys.add(key)
        } while (cursor != "0")
        return RedisFolderNode.buildChilds(this, [...keys])
    }
    async openTerminal(): Promise<any> {
        if (!this.password && commandExistsSync('redis-cli')) {
            super.openTerminal();
            return;
        }
        // own connection: SELECT / MONITOR in the terminal must not affect the tree
        const client = (await this.getClient()).duplicate()
        ViewManager.createWebviewPanel({
            splitView: true, title: `${this.host}@${this.port}`, preserveFocus: false,
            iconPath: {
                light: Util.getExtPath("image", "terminal_light.png"),
                dark: Util.getExtPath("image", "terminal_dark.svg"),
            }, path: "app",
            eventHandler: (handler) => {
                handler.on("init", () => {
                    handler.emit("route", 'terminal')
                }).on("route-terminal", async () => {
                    handler.emit("config", NodeUtil.removeParent(this))
                }).on("exec", async (content) => {
                    if (!content) {
                        return;
                    }
                    const splitCommand = splitRedisCommand(content)
                    const command = splitCommand.shift()
                    try {
                        const reply = await client.send_command(command, splitCommand)
                        handler.emit("result", reply)
                    } catch (err) {
                        handler.emit("result", `(error) ${err.message || err}`)
                    }
                }).on("exit", () => {
                    handler.panel.dispose()
                })
                handler.panel.onDidDispose(() => client.disconnect())
            }
        })
    }

    async showStatus(): Promise<any> {
        const client = await this.getClient()
        ViewManager.createWebviewPanel({
            title: "Redis Server Status", splitView: false,
            path: "app",
            eventHandler: (handler) => {
                handler.on("init", () => {
                    handler.emit("route", 'redisStatus')
                }).on("route-redisStatus", async () => {
                    // fetched on every request so the page's auto refresh shows live numbers
                    handler.emit("info", await client.info())
                })
            }
        })
    }

    public copyName() {
        Util.copyToBoard(this.host)
    }

    public async deleteConnection(context: vscode.ExtensionContext) {

        Util.confirm(`Are you sure you want to Delete Connection ${this.label} ? `, async () => {
            this.indent({ command: CommandKey.delete })
        })

    }

}

