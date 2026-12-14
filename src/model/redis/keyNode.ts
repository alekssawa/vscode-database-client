import { Constants, ModelType, RedisType } from "@/common/constants";
import { Util } from "@/common/util";
import { ViewManager } from "@/common/viewManager";
import { Node } from "@/model/interface/node";
import * as path from "path";
import { ThemeIcon, TreeItemCollapsibleState } from "vscode";
import RedisBaseNode from "./redisBaseNode";

export default class KeyNode extends RedisBaseNode {

    readonly contextValue = ModelType.REDIS_KEY;
    readonly iconPath = new ThemeIcon("key");
    readonly iconDetailPath = path.join(Constants.RES_PATH, `image/redis_connection.png`);
    constructor(public label: string, readonly prefix: string, readonly parent: Node) {
        super(label);
        this.init(parent)
        this.collapsibleState = TreeItemCollapsibleState.None
        if (Util.supportColorIcon()) {
            this.iconPath = new ThemeIcon("key", new ThemeIcon('charts.yellow'))
        }
        this.command = {
            title: 'View Key Detail',
            command: 'dbcustom.redis.key.detail',
            arguments: [this]
        }
    }

    async getChildren(): Promise<RedisBaseNode[]> {
        return [];
    }

    public async delete() {
        Util.confirm(`Are you sure you want to delete key ${this.label} ? `, async () => {
            const client = await this.getClient();
            await client.del(this.label)
            this.provider.reload()
        })
    }


    public async detail() {

        const client = await this.getClient();
        const type = await client.type(this.label)
        let content: any;
        switch (type) {
            case RedisType.string:
                content = await client.get(this.label)
                break;
            case RedisType.hash:
                const hall = await client.hgetall(this.label)
                content = Object.keys(hall).map(key => {
                    return { key, value: hall[key] }
                })
                break;
            case RedisType.list:
                content = await client.lrange(this.label, 0, -1)
                break;
            case RedisType.set:
                content = await client.smembers(this.label)
                break;
            case RedisType.zset:
                content = await client.zrange(this.label, 0, -1)
                break;
        }
        const title = `${type}:${this.label}`;

        ViewManager.createWebviewPanel({
            path: "app", splitView: false, title, type: "Info", singlePage: true,
            iconPath: this.iconDetailPath,
            eventHandler: async (handler) => {
                handler.on("init", () => {
                    handler.emit("route", 'keyView')
                }).on("route-keyView", async () => {
                    handler.panel.title = title
                    handler.emit("detail", {
                        res: {
                            content, type, name: this.label,
                            ttl: await client.ttl(this.label)
                        }
                    })
                }).on("refresh", () => {
                    this.detail()
                }).on("update", async (content) => {
                    switch (content.key.type) {
                        case 'string':
                            // plain SET would drop the key's expiry
                            const ttl = await client.pttl(content.key.name)
                            if (ttl > 0) await client.set(content.key.name, content.key.content, "PX", ttl)
                            else await client.set(content.key.name, content.key.content)
                            handler.emit("msg", `Update key ${content.key.name} to new value success!`)
                            break;
                    }
                }).on("rename", async (content) => {
                    const newName = (content.key.newName || "").trim()
                    if (!newName || newName == content.key.name) return;
                    try {
                        if (await client.exists(newName)) {
                            handler.emit("error", `Key ${newName} already exists`)
                            return;
                        }
                        await client.rename(content.key.name, newName)
                    } catch (err) {
                        handler.emit("error", err.message || String(err))
                        return;
                    }
                    this.label = newName
                    this.provider.reload()
                    this.detail()
                }).on("del", async (content) => {
                    await client.del(content.key.name)
                    this.provider.reload()
                    handler.panel.dispose()
                }).on("ttl", async (content) => {
                    const ttl = parseInt(content.key.ttl, 10)
                    if (isNaN(ttl) || ttl < 0) await client.persist(content.key.name)
                    else await client.expire(content.key.name, ttl)
                    handler.emit("msg", `Change TTL for key:${content.key.name} success!`)
                }).on("add", async content => {
                    const value = content.value == null ? "" : content.value
                    switch (type) {
                        case RedisType.hash:
                            if (content.editModel && content.originKey != null && content.originKey !== content.key) {
                                await client.hdel(this.label, content.originKey)
                            }
                            await client.hset(this.label, content.key, value)
                            break;
                        case RedisType.list:
                            await client.lpush(this.label, value)
                            break;
                        case RedisType.set:
                            await client.sadd(this.label, value)
                            break;
                        case RedisType.zset:
                            await client.zadd(this.label, 0, value)
                            break;
                    }
                    handler.emit("refresh")
                }).on("deleteLine", async content => {
                    switch (type) {
                        case RedisType.hash:
                            await client.hdel(this.label, content.key)
                            break;
                        case RedisType.list:
                            await client.lrem(this.label, 1, content)
                            break;
                        case RedisType.set:
                            await client.srem(this.label, content)
                            break;
                        case RedisType.zset:
                            await client.zrem(this.label, content)
                            break;
                    }
                    handler.emit("refresh")
                })
            }
        })

    }

}