<template>
  <form ref="form" @submit.prevent="save" @invalid.capture="onInvalid" class="connect">
    <header class="connect__header">
      <span class="connect__logo" v-html="icons.logo"></span>
      <h1>{{ editModel ? "Edit connection" : "Connect to server" }}</h1>
    </header>

    <section class="top-row">
      <label class="label">Name</label>
      <input class="ctl ctl--name" placeholder="Connection Name" v-model="connectionOption.name" />
      <button type="button" class="btn btn--primary" :class="{ 'btn--pressed': ui.advanced }" @click="ui.advanced = true">
        <span class="btn__icon" v-html="icons.gear"></span>Advanced<span class="dot" v-if="advancedChanged" title="Advanced options are set"></span>
      </button>
      <label class="label label--gap"><span class="required">*</span>Scope</label>
      <div class="segmented">
        <button type="button" :class="{ active: connectionOption.global }" @click="connectionOption.global = true">Global</button>
        <button type="button" :class="{ active: !connectionOption.global }" @click="connectionOption.global = false">Workspace</button>
      </div>
    </section>

    <div class="divider"></div>

    <section>
      <div class="label label--block">Server Type</div>
      <div class="types">
        <template v-for="(group, groupIndex) in typeGroups">
          <span class="types__sep" v-if="groupIndex" :key="'sep' + groupIndex">|</span>
          <button
            type="button"
            v-for="dbType in group"
            :key="dbType"
            class="type"
            :class="{ active: dbType == connectionOption.dbType }"
            :disabled="!!unavailableReason(dbType) && dbType != connectionOption.dbType"
            :title="unavailableReason(dbType)"
            @click="connectionOption.dbType = dbType"
          >
            <span class="type__icon" v-html="dbIcons[dbType] || fallbackIcon"></span>{{ typeLabels[dbType] || dbType }}
          </button>
        </template>
      </div>
    </section>

    <section class="config">
      <span class="label">Config</span>
      <div class="config__tabs">
        <button type="button" class="config__tab" :class="{ active: ui.tab == 'main' }" @click="ui.tab = 'main'">
          <span class="btn__icon" v-html="icons.gear"></span>Main
        </button>
        <button type="button" class="config__tab" v-if="supportsSSH" :class="{ active: ui.tab == 'ssh' }" @click="ui.tab = 'ssh'">
          <span class="btn__icon" v-html="icons.tunnel"></span>SSH Tunnel<span class="dot" v-if="connectionOption.usingSSH"></span>
        </button>
        <button type="button" class="config__tab" v-if="supportsSSL" :class="{ active: ui.tab == 'ssl' }" @click="ui.tab = 'ssl'">
          <span class="btn__icon" v-html="icons.lock"></span>SSL<span class="dot" v-if="connectionOption.useSSL"></span>
        </button>
      </div>
    </section>

    <!-- ============================================================ Main -->
    <div v-show="ui.tab == 'main'" ref="mainTab" class="tab-body">
      <ElasticSearch v-if="connectionOption.dbType == 'ElasticSearch'" :connectionOption="connectionOption" />
      <SQLite
        v-else-if="connectionOption.dbType == 'SQLite'"
        :connectionOption="connectionOption"
        :sqliteState="sqliteState"
        @choose="choose('sqlite')"
        @install="installSqlite"
      />
      <SSH v-else-if="connectionOption.dbType == 'SSH'" :connectionOption="connectionOption" @choose="choose('privateKey')" />

      <template v-else>
        <div class="grid">
          <template v-if="connectionOption.dbType != 'Redis' || !connectionOption.socketPath">
            <label class="label"><span class="required" v-if="connectionOption.dbType != 'Redis'">*</span>Host</label>
            <input class="ctl" placeholder="Host" :required="connectionOption.dbType != 'Redis'" v-model="connectionOption.host" />
            <label class="label"><span class="required" v-if="connectionOption.dbType != 'Redis'">*</span>Port</label>
            <div class="stepper">
              <button type="button" class="stepper__btn" title="Decrease" @click="stepPort(-1)" v-html="icons.minus"></button>
              <input class="ctl stepper__input" type="number" placeholder="Port" :required="connectionOption.dbType != 'Redis'" v-model="connectionOption.port" />
              <button type="button" class="stepper__btn" title="Increase" @click="stepPort(1)" v-html="icons.plus"></button>
            </div>
          </template>

          <template v-if="connectionOption.dbType == 'Redis'">
            <label class="label">Socket Path</label>
            <input class="ctl" placeholder="/tmp/redis.sock (optional)" v-model="connectionOption.socketPath" />
            <span></span><span></span>
          </template>

          <template v-if="connectionOption.dbType != 'Redis'">
            <label class="label"><span class="required">*</span>Username</label>
            <input class="ctl" placeholder="Username" required v-model="connectionOption.user" />
          </template>
          <label class="label">Password</label>
          <input class="ctl" placeholder="Password" type="password" v-model="connectionOption.password" />
          <template v-if="connectionOption.dbType == 'Redis'"><span></span><span></span></template>

          <template v-if="connectionOption.dbType != 'FTP' && connectionOption.dbType != 'MongoDB'">
            <label class="label">Database</label>
            <input class="ctl" placeholder="Database" v-model="connectionOption.database" />
            <template v-if="connectionOption.dbType != 'Redis'">
              <label class="label">Include DBs</label>
              <input class="ctl" placeholder="e.g. app_db,cyber_arena" v-model="connectionOption.includeDatabases" />
            </template>
          </template>
        </div>

        <SQLServer class="sub" :connectionOption="connectionOption" v-if="connectionOption.dbType == 'SqlServer'" />
        <FTP class="sub" v-if="connectionOption.dbType == 'FTP'" :connectionOption="connectionOption" />

        <div class="toggles">
          <template v-if="connectionOption.dbType === 'MongoDB'">
            <label class="toggle">
              <span class="label">Use Connection String</span>
              <el-switch v-model="connectionOption.useConnectionString"></el-switch>
            </label>
            <label class="toggle">
              <span class="label">SRV Record</span>
              <el-switch v-model="connectionOption.srv"></el-switch>
            </label>
          </template>
          <label class="toggle" v-if="supportsSSL">
            <span class="label">SSL</span>
            <el-switch v-model="connectionOption.useSSL"></el-switch>
          </label>
          <label class="toggle" v-if="supportsSSH">
            <span class="label">SSH Tunnel</span>
            <el-switch v-model="connectionOption.usingSSH"></el-switch>
          </label>
        </div>
        <div class="grid grid--wide" v-if="connectionOption.useConnectionString">
          <label class="label">Connection String</label>
          <input class="ctl" placeholder="e.g mongodb+srv://username:password@server-url/admin" v-model="connectionOption.connectionUrl" />
        </div>
      </template>
    </div>

    <!-- ============================================================ SSH -->
    <div v-show="ui.tab == 'ssh'" ref="sshTab" class="tab-body" v-if="supportsSSH">
      <label class="toggle">
        <span class="label">Use SSH Tunnel</span>
        <el-switch v-model="connectionOption.usingSSH"></el-switch>
      </label>
      <SSH :connectionOption="connectionOption" v-if="connectionOption.usingSSH" @choose="choose('privateKey')" />
      <p class="hint" v-else>Connect to the database through an SSH server.</p>
    </div>

    <!-- ============================================================ SSL -->
    <div v-show="ui.tab == 'ssl'" ref="sslTab" class="tab-body" v-if="supportsSSL">
      <label class="toggle">
        <span class="label">Use SSL</span>
        <el-switch v-model="connectionOption.useSSL"></el-switch>
      </label>
      <SSL :connectionOption="connectionOption" v-if="connectionOption.useSSL" />
      <p class="hint" v-else>Encrypt the connection; certificate paths are optional.</p>
    </div>

    <div class="banner banner--error" v-if="connect.error">
      <b>Connection error</b>
      <span>{{ connect.errorMessage }}</span>
    </div>
    <div class="banner banner--success" v-if="connect.success">
      <b>Success</b>
      <span>{{ connect.successMessage }}</span>
    </div>

    <!-- ============================================================ Advanced dialog -->
    <div class="modal" v-if="ui.advanced" @mousedown.self="ui.advanced = false" @keydown.esc="ui.advanced = false">
      <div class="modal__box" role="dialog" aria-label="Advanced">
        <div class="modal__head">
          <span class="btn__icon" v-html="icons.gear"></span><b>Advanced</b>
          <span class="modal__spacer"></span>
          <button type="button" class="icon-btn" title="Close" @click="ui.advanced = false" v-html="icons.close"></button>
        </div>
        <div class="adv">
          <label class="label">Read Only</label>
          <div class="adv__row">
            <el-switch v-model="connectionOption.readOnly"></el-switch>
            <span class="hint">Only reading statements are allowed; edits, imports and DML are refused.</span>
          </div>

          <label class="label">Remark</label>
          <div class="adv__row">
            <div class="segmented">
              <button type="button" v-for="r in remarks" :key="r.value" :class="{ active: (connectionOption.remark || '') == r.value }" @click="setRemark(r.value)">{{ r.label }}</button>
            </div>
            <span class="label label--gap">Color</span>
            <div class="swatches">
              <button type="button" v-for="c in colors" :key="c.value" class="swatch" :class="{ active: (connectionOption.color || '') == c.value }" :title="c.label" :style="{ background: c.css }" @click="setField('color', c.value)">
                <span v-if="!c.value">∅</span>
              </button>
            </div>
          </div>
          <span></span>
          <span class="hint" v-if="(connectionOption.remark || '').toLowerCase() == 'prod'">Prod: UPDATE, DELETE, DROP, TRUNCATE and ALTER ask for confirmation before they run.</span>
          <span class="hint" v-else>Shown next to the connection in the tree.</span>

          <label class="label">Save Password</label>
          <div class="adv__row">
            <div class="segmented">
              <button type="button" :class="{ active: connectionOption.savePassword !== false }" @click="setField('savePassword', true)">Yes</button>
              <button type="button" :class="{ active: connectionOption.savePassword === false }" @click="setField('savePassword', false)">No</button>
            </div>
            <span class="hint" v-if="connectionOption.savePassword === false">Asked once per VS Code session.</span>
          </div>

          <label class="label">Connect Timeout(ms)</label>
          <input class="ctl" type="number" min="0" placeholder="5000" v-model="connectionOption.connectTimeout" />

          <label class="label">Request Timeout(ms)</label>
          <input class="ctl" type="number" min="0" placeholder="10000" v-model="connectionOption.requestTimeout" />

          <template v-if="connectionOption.dbType == 'MySQL'">
            <label class="label">Timezone</label>
            <input class="ctl" placeholder="+HH:MM" v-model="connectionOption.timezone" />
          </template>

          <label class="label">Idle Config</label>
          <div class="adv__row">
            <el-switch v-model="connectionOption.idleEnabled"></el-switch>
            <span class="label label--gap">Connection Idle Timeout(s)</span>
            <input class="ctl ctl--small" type="number" min="10" placeholder="300" :disabled="!connectionOption.idleEnabled" v-model="connectionOption.idleTimeout" />
          </div>
        </div>
        <div class="modal__foot">
          <button type="button" class="btn btn--secondary" @click="resetAdvanced">Reset</button>
          <button type="button" class="btn btn--primary" @click="ui.advanced = false">Done</button>
        </div>
      </div>
    </div>

    <footer class="actions">
      <button type="button" class="btn btn--secondary" :disabled="connect.loading" @click="test">
        <span class="btn__icon" v-html="icons.plug"></span>{{ connect.testing ? "Testing…" : "Test" }}
      </button>
      <button type="submit" class="btn btn--primary" :disabled="connect.loading">
        <span class="btn__icon" v-html="icons.save"></span>{{ connect.loading && !connect.testing ? "Saving…" : "Save" }}
      </button>
      <button type="button" class="btn btn--secondary" @click="close">
        <span class="btn__icon" v-html="icons.close"></span>Close
      </button>
    </footer>
  </form>
</template>

<script>
import ElasticSearch from "./component/ElasticSearch.vue";
import SQLite from "./component/SQLite.vue";
import SQLServer from "./component/SQLServer.vue";
import SSH from "./component/SSH.vue";
import FTP from "./component/FTP.vue";
import SSL from "./component/SSL.vue";
import { dbIcons, icons, fallbackIcon } from "./icons";
import { getVscodeEvent } from "../util/vscode";
let vscodeEvent;
/** options of the Advanced dialog */
const advancedDefaults = () => ({
  readOnly: false,
  remark: "",
  color: "",
  savePassword: true,
  // empty = driver defaults (shown as placeholders)
  connectTimeout: null,
  requestTimeout: null,
  idleEnabled: false,
  idleTimeout: 300,
});
export default {
  name: "Connect",
  components: { ElasticSearch, SQLite, SQLServer, SSH, SSL, FTP },
  data() {
    return {
      icons,
      dbIcons,
      fallbackIcon,
      ui: {
        tab: "main",
        advanced: false,
      },
      connectionOption: {
        host: "127.0.0.1",
        dbPath: "",
        port: "3306",
        user: "root",
        authType: "default",
        password: "",
        encoding: "utf8",
        database: null,
        usingSSH: false,
        showHidden: false,
        includeDatabases: null,
        dbType: "MySQL",
        encrypt: true,
        connectionUrl: "",
        socketPath: "",
        srv: false,
        esAuth: "none",
        global: true,
        key: null,
        // scheme: "http",
        timezone: "+00:00",
        ...advancedDefaults(),
        ssh: {
          host: "",
          privateKeyPath: "",
          port: 22,
          username: "root",
          type: "password",
          watingTime: 5000,
          algorithms: {
            cipher: [],
          },
        },
      },
      sqliteState: false,
      type: "password",
      typeGroups: [
        ["MySQL", "PostgreSQL", "SqlServer", "SQLite", "Exasol"],
        ["Redis", "MongoDB", "ElasticSearch"],
        ["SSH", "FTP"],
      ],
      typeLabels: { SqlServer: "SQL Server" },
      remarks: [
        { value: "", label: "None" },
        { value: "Dev", label: "Dev" },
        { value: "Test", label: "Test" },
        { value: "Prod", label: "Prod" },
      ],
      colors: [
        { value: "", label: "No color", css: "transparent" },
        { value: "green", label: "Green", css: "#3fb950" },
        { value: "blue", label: "Blue", css: "#3794ff" },
        { value: "yellow", label: "Yellow", css: "#d29922" },
        { value: "orange", label: "Orange", css: "#e8853d" },
        { value: "red", label: "Red", css: "#f85149" },
        { value: "purple", label: "Purple", css: "#a371f7" },
      ],
      connect: {
        loading: false,
        testing: false,
        success: false,
        successMessage: "",
        error: false,
        errorMessage: "",
      },
      editModel: false,
    };
  },
  computed: {
    advancedChanged() {
      const o = this.connectionOption;
      return !!(o.readOnly || o.remark || o.color || o.savePassword === false || o.idleEnabled
        || (o.connectTimeout && o.connectTimeout != 5000) || (o.requestTimeout && o.requestTimeout != 10000));
    },
    supportsSSH() {
      return this.connectionOption.dbType != "SSH" && this.connectionOption.dbType != "SQLite";
    },
    supportsSSL() {
      return ["MySQL", "PostgreSQL", "MongoDB", "Redis", "ElasticSearch"].includes(this.connectionOption.dbType);
    },
  },
  mounted() {
    vscodeEvent = getVscodeEvent();
    vscodeEvent
      .on("edit", (node) => {
        this.editModel = true;
        // connections saved before the Advanced dialog existed lack its fields (v-model needs them)
        const defaults = advancedDefaults();
        for (const key of Object.keys(defaults)) {
          if (node[key] === undefined || node[key] === null) node[key] = defaults[key];
        }
        this.connectionOption = node;
      })
      .on("connect", (data) => {
        this.editModel = false;
        // start with the server type used last time
        if (data && data.lastDbType && this.typeGroups.some((g) => g.includes(data.lastDbType)) && !this.unavailableReason(data.lastDbType)) {
          this.connectionOption.dbType = data.lastDbType;
        }
      })
      .on("choose", ({ event, path }) => {
        switch (event) {
          case "sqlite":
            this.connectionOption.dbPath = path;
            break;
          case "privateKey":
            this.connectionOption.ssh.privateKeyPath = path;
            break;
        }
        this.$forceUpdate();
      })
      .on("sqliteState", (sqliteState) => {
        this.sqliteState = sqliteState;
      })
      .on("error", (err) => {
        this.showResult(false, err);
      })
      .on("testResult", ({ success, message }) => {
        this.showResult(success, message);
      })
      .on("success", (res) => {
        this.showResult(true, res.message);
        this.connectionOption.connectionKey = res.connectionKey;
        this.connectionOption.key = res.key;
        this.connectionOption.isGlobal = this.connectionOption.global;
      });
    vscodeEvent.emit("route-" + this.$route.name);
  },
  destroyed() {
    clearTimeout(this.requestTimer);
    vscodeEvent.destroy();
  },
  methods: {
    /** why a server type cannot be used on this machine ("" when it can) */
    unavailableReason(dbType) {
      if (dbType == "SQLite" && !this.sqliteState) {
        return "The sqlite3 command is not installed (e.g. sudo apt install sqlite3). Reopen this form after installing it.";
      }
      return "";
    },
    showResult(success, message) {
      clearTimeout(this.requestTimer);
      this.connect.loading = false;
      this.connect.testing = false;
      this.connect.success = success;
      this.connect.error = !success;
      this.connect.successMessage = success ? message : "";
      this.connect.errorMessage = success ? "" : message;
    },
    startRequest(testing) {
      // never leave the form spinning if the extension does not answer
      // (e.g. the extension host still runs older code without the handler)
      clearTimeout(this.requestTimer);
      const timeout = (parseInt(this.connectionOption.connectTimeout, 10) || 5000) + 15000;
      this.requestTimer = setTimeout(() => {
        this.showResult(false, `No answer after ${Math.round(timeout / 1000)}s. If the extension was just rebuilt, reload the window (Developer: Reload Window) and try again.`);
      }, timeout);
      this.connect.loading = true;
      this.connect.testing = testing;
      this.connect.success = false;
      this.connect.error = false;
    },
    setField(key, value) {
      this.$set(this.connectionOption, key, value);
    },
    setRemark(value) {
      this.setField("remark", value);
      // pick the usual color for the remark unless one was chosen
      const defaults = { Dev: "green", Test: "yellow", Prod: "red" };
      if (!this.connectionOption.color || Object.values(defaults).includes(this.connectionOption.color)) {
        this.setField("color", defaults[value] || "");
      }
    },
    resetAdvanced() {
      const defaults = advancedDefaults();
      for (const key of Object.keys(defaults)) this.setField(key, defaults[key]);
      this.setField("timezone", "+00:00");
    },
    installSqlite() {
      vscodeEvent.emit("installSqlite");
      this.sqliteState = true;
    },
    test() {
      if (!this.$refs.form.reportValidity()) return;
      this.startRequest(true);
      vscodeEvent.emit("test", { connectionOption: this.connectionOption });
    },
    save() {
      if (!this.$refs.form.reportValidity()) return;
      this.startRequest(false);
      vscodeEvent.emit("save", { connectionOption: this.connectionOption });
    },
    stepPort(delta) {
      const port = parseInt(this.connectionOption.port, 10) || 0;
      this.connectionOption.port = Math.min(65535, Math.max(1, port + delta));
      this.$forceUpdate();
    },
    // a required field on a hidden tab blocks submit silently: show that tab
    onInvalid(event) {
      for (const [tab, ref] of [["ssh", "sshTab"], ["ssl", "sslTab"], ["main", "mainTab"]]) {
        if (this.$refs[ref] && this.$refs[ref].contains(event.target)) {
          this.ui.tab = tab;
          return;
        }
      }
    },
    choose(event) {
      let filters = {};
      switch (event) {
        case "sqlite":
          filters["SQLiteDb"] = ["db"];
          break;
        case "privateKey":
          filters["PrivateKey"] = ["key", "cer", "crt", "der", "pub", "pem", "pk"];
          break;
      }
      filters["File"] = ["*"];
      vscodeEvent.emit("choose", {
        event,
        filters,
      });
    },
    close() {
      vscodeEvent.emit("close");
    },
  },
  watch: {
    "connectionOption.dbType"(value) {
      if (!this.supportsSSH && this.ui.tab == "ssh") this.ui.tab = "main";
      if (!this.supportsSSL && this.ui.tab == "ssl") this.ui.tab = "main";
      if (this.editModel) {
        return;
      }
      this.connectionOption.host = "127.0.0.1";
      switch (value) {
        case "MySQL":
          this.connectionOption.user = "root";
          this.connectionOption.port = 3306;
          this.connectionOption.database = null;
          break;
        case "PostgreSQL":
          this.connectionOption.user = "postgres";
          this.connectionOption.encrypt = false;
          this.connectionOption.port = 5432;
          this.connectionOption.database = "postgres";
          break;
        case "Oracle":
          this.connectionOption.user = "system";
          this.connectionOption.port = 1521;
          break;
        case "SqlServer":
          this.connectionOption.user = "sa";
          this.connectionOption.encrypt = true;
          this.connectionOption.port = 1433;
          this.connectionOption.database = "master";
          break;
        case "ElasticSearch":
          this.connectionOption.host = "127.0.0.1:9200";
          this.connectionOption.user = null;
          this.connectionOption.port = null;
          this.connectionOption.database = null;
          break;
        case "Redis":
          this.connectionOption.port = 6379;
          this.connectionOption.user = null;
          this.connectionOption.database = "0";
          break;
        case "MongoDB":
          this.connectionOption.user = null;
          this.connectionOption.password = null;
          this.connectionOption.port = 27017;
          break;
        case "FTP":
          this.connectionOption.port = 21;
          this.connectionOption.user = null;
          break;
        case "SSH":
          break;
        case "Exasol":
          this.connectionOption.user = "sys";
          this.connectionOption.port = 8563;
          this.connectionOption.database = null;
          break;
      }
      this.$forceUpdate();
    },
    "connectionOption.connectionUrl"(value) {
      let connectionUrl = this.connectionOption.connectionUrl;

      const srvRegex = /(?<=mongodb\+).+?(?=:\/\/)/;
      const srv = connectionUrl.match(srvRegex);
      if (srv) {
        this.connectionOption.srv = true;
        connectionUrl = connectionUrl.replace(srvRegex, "");
      }
      const userRegex = /(?<=\/\/).+?(?=\:)/;
      const user = connectionUrl.match(userRegex);
      if (user) {
        this.connectionOption.user = user[0];
        connectionUrl = connectionUrl.replace(userRegex, "");
      }
      const passwordRegex = /(?<=\/\/:).+?(?=@)/;
      const password = connectionUrl.match(passwordRegex);
      if (password) {
        this.connectionOption.password = password[0];
        connectionUrl = connectionUrl.replace(passwordRegex, "");
      }

      const hostRegex = /(?<=@).+?(?=[:\/])/;
      const host = connectionUrl.match(hostRegex);
      if (host) {
        this.connectionOption.host = host[0];
        connectionUrl = connectionUrl.replace(hostRegex, "");
      }

      if (!this.connectionOption.srv) {
        const portRegex = /(?<=\:).\d+/;
        const port = connectionUrl.match(portRegex);
        if (port) {
          this.connectionOption.port = port[0];
          connectionUrl = connectionUrl.replace(portRegex, "");
        }
      }

      this.$forceUpdate();
    },
  },
};
</script>

<style scoped>
.connect {
  display: flex;
  flex-direction: column;
  gap: 14px;
  max-width: 940px;
  margin: 0 auto;
  padding: 24px 32px 40px;
  color: var(--vscode-foreground);
  font-size: 14px;
}

.connect__header {
  display: flex;
  align-items: center;
  gap: 14px;
}

.connect__header h1 {
  margin: 0;
  font-size: 26px;
  font-weight: 400;
}

.connect__logo {
  display: inline-flex;
}

/* ---------------------------------------------------------- controls */
.label {
  white-space: nowrap;
  color: var(--vscode-foreground);
}

.label--block {
  display: block;
  margin-bottom: 8px;
}

.label--gap {
  margin-left: 16px;
}

.required {
  margin-right: 4px;
  color: var(--vscode-charts-red, #f14c4c);
}

.ctl {
  height: 32px;
  width: 100%;
  min-width: 0;
  padding: 0 8px;
  box-sizing: border-box;
  border: 1px solid var(--vscode-input-border, rgba(128, 128, 128, 0.35));
  border-radius: 4px;
  outline: none;
  background: var(--vscode-input-background);
  color: var(--vscode-input-foreground);
  font: inherit;
}

.ctl:focus {
  border-color: var(--vscode-focusBorder);
}

.ctl::placeholder {
  color: var(--vscode-input-placeholderForeground);
}

.ctl--name {
  width: 220px;
}

input[type="number"]::-webkit-outer-spin-button,
input[type="number"]::-webkit-inner-spin-button {
  -webkit-appearance: none;
  margin: 0;
}

.btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 12px;
  border: 1px solid transparent;
  border-radius: 4px;
  cursor: pointer;
  font: inherit;
  font-size: 13px;
}

.btn:disabled {
  opacity: 0.6;
  cursor: default;
}

.btn--primary {
  background: var(--vscode-button-background);
  color: var(--vscode-button-foreground);
}

.btn--primary:hover:not(:disabled),
.btn--pressed {
  background: var(--vscode-button-hoverBackground);
}

.btn--secondary {
  background: var(--vscode-button-secondaryBackground, #3a3d41);
  color: var(--vscode-button-secondaryForeground, #fff);
}

.btn--secondary:hover:not(:disabled) {
  background: var(--vscode-button-secondaryHoverBackground, #45494e);
}

.btn__icon {
  display: inline-flex;
}

/* ---------------------------------------------------------- top row */
.top-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}

.segmented {
  display: inline-flex;
  border-radius: 4px;
  overflow: hidden;
  border: 1px solid var(--vscode-input-border, rgba(128, 128, 128, 0.35));
}

.segmented button {
  height: 30px;
  padding: 0 16px;
  border: none;
  background: var(--vscode-input-background);
  color: var(--vscode-disabledForeground, #888);
  cursor: pointer;
  font: inherit;
  font-size: 13px;
}

.segmented button.active {
  background: var(--vscode-button-background);
  color: var(--vscode-button-foreground);
}

.divider {
  height: 1px;
  background: var(--vscode-editorGroup-border, rgba(128, 128, 128, 0.25));
}

/* ---------------------------------------------------------- server types */
.types {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 6px;
}

.types__sep {
  margin: 0 4px;
  opacity: 0.5;
}

.type {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 6px;
  border: none;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--vscode-foreground);
  cursor: pointer;
  font: inherit;
}

.type:hover {
  color: var(--vscode-textLink-activeForeground, var(--vscode-foreground));
}

.type:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.type:disabled:hover {
  color: var(--vscode-foreground);
}

.type.active {
  border-bottom-color: var(--vscode-foreground);
}

.type__icon {
  display: inline-flex;
}

/* ---------------------------------------------------------- config tabs */
.config {
  display: flex;
  align-items: center;
  gap: 12px;
}

.config__tabs {
  display: flex;
  gap: 2px;
}

.config__tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 10px;
  border: 1px solid transparent;
  border-radius: 4px 4px 0 0;
  background: transparent;
  color: var(--vscode-foreground);
  cursor: pointer;
  font: inherit;
}

.config__tab.active {
  border-color: var(--vscode-editorGroup-border, rgba(128, 128, 128, 0.35));
  border-bottom-color: var(--vscode-editor-background);
  background: var(--vscode-editor-background);
}

/* ------------------------------------------------------------ Advanced dialog */
.modal {
  position: fixed;
  inset: 0;
  z-index: 50;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding-top: 10vh;
  background: rgba(0, 0, 0, 0.35);
}

.modal__box {
  display: flex;
  flex-direction: column;
  gap: 14px;
  width: min(620px, 94vw);
  padding: 14px 16px;
  border: 1px solid var(--vscode-editorWidget-border, rgba(128, 128, 128, 0.35));
  border-radius: 6px;
  background: var(--vscode-editorWidget-background);
  box-shadow: 0 8px 24px var(--vscode-widget-shadow, rgba(0, 0, 0, 0.4));
}

.modal__head,
.modal__foot {
  display: flex;
  align-items: center;
  gap: 8px;
}

.modal__foot {
  justify-content: flex-end;
}

.modal__spacer {
  flex: 1;
}

.icon-btn {
  display: inline-flex;
  padding: 3px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--vscode-foreground);
  cursor: pointer;
}

.icon-btn:hover {
  background: var(--vscode-toolbar-hoverBackground, rgba(90, 93, 94, 0.31));
}

.adv {
  display: grid;
  grid-template-columns: max-content 1fr;
  align-items: center;
  gap: 12px 16px;
}

.adv__row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}

.adv .ctl {
  max-width: 220px;
}

.ctl--small {
  width: 90px;
}

.swatches {
  display: inline-flex;
  gap: 6px;
}

.swatch {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  padding: 0;
  border: 1px solid var(--vscode-input-border, rgba(128, 128, 128, 0.5));
  border-radius: 50%;
  color: var(--vscode-descriptionForeground);
  font-size: 11px;
  cursor: pointer;
}

.swatch.active {
  outline: 2px solid var(--vscode-focusBorder);
  outline-offset: 1px;
}

.dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--vscode-charts-green, #89d185);
}

.tab-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

/* ---------------------------------------------------------- form grid */
.grid {
  display: grid;
  grid-template-columns: 140px minmax(160px, 1fr) 120px minmax(160px, 1fr);
  align-items: center;
  gap: 12px 16px;
}

.grid--wide {
  grid-template-columns: 140px 1fr;
}

.stepper {
  display: flex;
  width: 150px;
  border: 1px solid var(--vscode-input-border, rgba(128, 128, 128, 0.35));
  border-radius: 4px;
  overflow: hidden;
}

.stepper__input {
  border: none;
  border-radius: 0;
  text-align: center;
}

.stepper__btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  border: none;
  background: var(--vscode-button-secondaryBackground, #3a3d41);
  color: var(--vscode-foreground);
  cursor: pointer;
}

.stepper__btn:hover {
  background: var(--vscode-button-secondaryHoverBackground, #45494e);
}

.toggles {
  display: flex;
  flex-wrap: wrap;
  gap: 12px 40px;
}

.toggle {
  display: inline-flex;
  align-items: center;
  gap: 16px;
  cursor: pointer;
}

.hint {
  margin: 0;
  opacity: 0.7;
}

.sub {
  margin-top: -4px;
}

/* ---------------------------------------------------------- switches: grey when off, accent when on */
.connect ::v-deep .el-switch__core {
  background: var(--vscode-input-background, #3c3c3c) !important;
  border-color: var(--vscode-input-border, rgba(128, 128, 128, 0.45)) !important;
}

.connect ::v-deep .el-switch__core:after {
  background: var(--vscode-descriptionForeground, #9d9d9d);
}

.connect ::v-deep .el-switch.is-checked .el-switch__core {
  background: var(--vscode-button-background) !important;
  border-color: var(--vscode-button-background) !important;
}

.connect ::v-deep .el-switch.is-checked .el-switch__core:after {
  background: #fff;
}

.connect button:focus:not(:focus-visible) {
  outline: none;
}

@media (max-width: 760px) {
  .grid {
    grid-template-columns: 110px minmax(0, 1fr);
  }

  .connect {
    padding: 16px;
  }
}

/* ---------------------------------------------------------- legacy sub forms (SSH, SSL, SQLite, ES, FTP, SQL Server) */
.connect ::v-deep label.font-bold {
  width: 140px !important;
  margin-right: 16px !important;
  font-weight: 400;
  white-space: nowrap;
}

.connect ::v-deep .field__input {
  height: 32px;
  width: 260px;
  padding: 0 8px;
  box-sizing: border-box;
  border: 1px solid var(--vscode-input-border, rgba(128, 128, 128, 0.35));
  border-radius: 4px;
  background: var(--vscode-input-background);
  color: var(--vscode-input-foreground);
}

.connect ::v-deep .field__input:focus {
  outline: none;
  border-color: var(--vscode-focusBorder);
}

.connect ::v-deep section {
  margin-bottom: 4px;
}

/* ---------------------------------------------------------- result + actions */
.banner {
  display: flex;
  gap: 16px;
  padding: 10px 14px;
  border-left: 4px solid;
  border-radius: 2px;
  background: var(--vscode-textBlockQuote-background, rgba(127, 127, 127, 0.1));
  word-break: break-word;
}

.banner span {
  white-space: pre-line;
}

.banner--error {
  border-color: var(--vscode-inputValidation-errorBorder, #be1100);
}

.banner--success {
  border-color: var(--vscode-charts-green, #89d185);
}

.actions {
  display: flex;
  justify-content: center;
  gap: 8px;
  margin-top: 8px;
}
</style>
