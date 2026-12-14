import { Node } from "@/model/interface/node";
import { IConnection, queryCallback } from "./connection";
import * as fs from "fs";
import IoRedis from "ioredis";

export class RedisConnection extends IConnection {
    private conneted: boolean;
    private client: IoRedis.Redis;
    private connectTimeout: number;
    private lastError: Error;
    constructor(node: Node) {
        super()
        let config: IoRedis.RedisOptions;
        if (node.socketPath) {
            config = {
                path: node.socketPath,
                password: node.password,
                connectTimeout: node.connectTimeout || 5000,
                db: node.database as any as number,
                lazyConnect: true,
            };
        } else {
            config = {
                port: node.port,
                host: node.host,
                password: node.password,
                connectTimeout: node.connectTimeout || 5000,
                db: node.database as any as number,
                family: 4,
                lazyConnect: true,
            };
        }
        if(node.useSSL){
            config.tls={
                rejectUnauthorized: false,
                ca: (node.caPath) ? fs.readFileSync(node.caPath) : null,
                cert: ( node.clientCertPath) ? fs.readFileSync(node.clientCertPath) : null,
                key: ( node.clientKeyPath) ? fs.readFileSync(node.clientKeyPath) : null,
                minVersion: 'TLSv1'
            }
        }
        // give up instead of reconnecting forever (e.g. after a wrong password)
        config.maxRetriesPerRequest = 1;
        config.retryStrategy = (times) => times > 3 ? null : Math.min(times * 500, 2000);
        this.connectTimeout = node.connectTimeout || 5000;
        this.client = new IoRedis(config);
        // ioredis prints "Unhandled error event" unless someone listens
        this.client.on("error", (err) => { this.lastError = err; });
        this.client.on("end", () => { this.conneted = false; });


    }
    query(sql: string, callback?: queryCallback): void;
    query(sql: string, values: any, callback?: queryCallback): void;
    query(sql: any, values?: any, callback?: any) {
        const param = splitRedisCommand(sql)
        const command = param.shift()
        this.client.send_command(command, param, callback)
    }
    run(callback: (client: IoRedis.Redis) => void) {

        callback(this.client)
    }

    connect(callback: (err: Error) => void): void {
        let pending = true;
        const finish = (err: Error) => {
            if (!pending) return;
            pending = false;
            clearTimeout(timer);
            this.conneted = !err;
            if (err) this.client.disconnect();
            callback(err)
        }
        const timer = setTimeout(() => finish(new Error("Connect to redis server time out.")), this.connectTimeout);
        // prefer the server's own reason (e.g. WRONGPASS) over "Connection is closed"
        this.client.connect().then(() => this.client.ping()).then(() => finish(null), (err) => finish(this.lastError || err))
    }
    beginTransaction(callback: (err: Error) => void): void {
    }
    rollback(): void {
    }
    commit(): void {
    }
    end(): void {
        this.conneted = false;
        this.client.disconnect();
    }
    isAlive(): boolean {
        return this.conneted;
    }

}
/** split a redis-cli style command line, honouring "double" and 'single' quotes */
export function splitRedisCommand(line: string): string[] {
    const args: string[] = [];
    const re = /"((?:\\.|[^"\\])*)"|'([^']*)'|(\S+)/g;
    let m: RegExpExecArray;
    const text = (line || "").trim();
    while ((m = re.exec(text))) {
        if (m[1] != null) args.push(m[1].replace(/\\(.)/g, (_, c) => c == 'n' ? '\n' : c == 't' ? '\t' : c));
        else if (m[2] != null) args.push(m[2]);
        else args.push(m[3]);
    }
    return args;
}
