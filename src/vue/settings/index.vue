<template>
  <div class="settings">
    <header class="settings__header">
      <span class="settings__logo" v-html="icons.gear"></span>
      <h1>Settings</h1>
    </header>

    <div class="cards">
      <!-- ============================================================ Connection Configuration -->
      <section class="card">
        <div class="card__head">
          <h2>Connection Configuration</h2>
        </div>
        <div class="row" v-for="scope in scopes" :key="scope.value">
          <span class="row__label">{{ scope.label }}</span>
          <div class="row__actions">
            <button type="button" class="btn btn--secondary" title="Edit the connection config JSON" @click="emit('editConnections', scope.value)">
              <span class="btn__icon" v-html="icons.edit"></span>Edit
            </button>
            <button type="button" class="btn btn--secondary" :title="`Export ${scope.label.toLowerCase()} connections to a JSON file`" @click="emit('exportConnections', scope.value)">
              <span class="btn__icon" v-html="icons.export"></span>Export
            </button>
            <button type="button" class="btn btn--secondary" :title="`Import connections from a JSON file into the ${scope.label.toLowerCase()} scope`" @click="emit('importConnections', scope.value)">
              <span class="btn__icon" v-html="icons.import"></span>Import
            </button>
          </div>
        </div>
      </section>

      <!-- ============================================================ Other -->
      <section class="card">
        <div class="card__head">
          <h2>Other</h2>
        </div>
        <div class="row row--wrap">
          <button type="button" class="btn btn--secondary" @click="emit('closeAllConnections')">
            <span class="btn__icon" v-html="icons.close"></span>Close All Connections
          </button>
          <button type="button" class="btn btn--secondary" @click="emit('clearCache')">
            <span class="btn__icon" v-html="icons.trash"></span>Clear Cache
          </button>
          <button v-if="issueUrl" type="button" class="btn btn--secondary" @click="emit('reportIssue')">
            <span class="btn__icon" v-html="icons.bug"></span>Report Issue
          </button>
        </div>
      </section>

      <!-- ============================================================ switch cards -->
      <section class="card" v-for="card in cards" :key="card.title">
        <div class="card__head">
          <h2>{{ card.title }}</h2>
          <button type="button" class="icon-btn" title="Reset to defaults" @click="reset(card)" v-html="icons.reset"></button>
        </div>
        <div class="row" v-for="item in card.items" :key="item.key">
          <span class="row__label">{{ item.label }}</span>
          <input
            v-if="item.type == 'number'"
            class="ctl ctl--number"
            type="number"
            min="1"
            :value="value(item)"
            @change="setNumber(item, $event.target)"
            @keyup.enter="$event.target.blur()"
          />
          <el-switch v-else :value="value(item)" @change="setValue(item, $event)"></el-switch>
        </div>
      </section>
    </div>

    <transition name="fade">
      <div class="toast" v-if="toast">{{ toast }}</div>
    </transition>
  </div>
</template>

<script>
import { getVscodeEvent } from "../util/vscode";
let vscodeEvent;

const svg = (body) =>
  `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export default {
  name: "settings",
  data() {
    return {
      loaded: false,
      issueUrl: "",
      config: {},
      grid: {},
      toast: null,
      toastTimer: null,
      scopes: [
        { label: "Workspace", value: "workspace" },
        { label: "Global", value: "global" },
      ],
      cards: [
        {
          title: "Editor",
          items: [
            { key: "disableSqlCodeLen", label: "Enable Editor Code Lens", inverse: true },
            { key: "highlightSQLBlock", label: "Highlight SQL Code block at cursor" },
          ],
        },
        {
          title: "SQL",
          items: [
            { key: "defaultSelectLimit", label: "Default rows per page / select limit", type: "number" },
            { key: "preferConnectionName", label: "Prefer connection name" },
          ],
        },
        {
          title: "TreeView",
          items: [
            { key: "showUser", label: "Show User" },
            { key: "showView", label: "Show View" },
            { key: "showQuery", label: "Show Query" },
            { key: "showProcedure", label: "Show Procedure" },
            { key: "showFunction", label: "Show Function" },
            { key: "showTrigger", label: "Show Trigger" },
          ],
        },
        {
          title: "Result",
          items: [
            { key: "autoCount", label: "Get total row count when viewing table data", grid: true },
            { key: "showCostTime", label: "Show cost time", grid: true },
            { key: "controllerColumn", label: "Show checkbox column", grid: true },
            { key: "rowNumbers", label: "Show row numbers", grid: true },
          ],
        },
      ],
      icons: {
        gear: `<svg width="28" height="28" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1"><circle cx="8" cy="8" r="2.2"/><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1"/><circle cx="8" cy="8" r="4.6"/></svg>`,
        reset: svg(`<path d="M2.5 8a5.5 5.5 0 1 0 1.7-4"/><path d="M2.5 2.5v3h3"/>`),
        edit: svg(`<path d="M10.5 2.5l3 3L6 13H3v-3z"/>`),
        export: svg(`<path d="M8 10V2M5 5l3-3 3 3"/><path d="M2.5 10v3.5h11V10"/>`),
        import: svg(`<path d="M8 2v8M5 7l3 3 3-3"/><path d="M2.5 10v3.5h11V10"/>`),
        close: svg(`<path d="M4 4l8 8M12 4l-8 8"/>`),
        trash: svg(`<path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4"/>`),
        bug: svg(`<rect x="4.5" y="5" width="7" height="8.5" rx="3.5"/><path d="M8 7v6.5M4.5 8.5H2M14 8.5h-2.5M4.5 11.5l-2 1.5M11.5 11.5l2 1.5M5 5.5L3 3.5M11 5.5l2-2M6 5V4a2 2 0 0 1 4 0v1"/>`),
      },
    };
  },
  mounted() {
    vscodeEvent = getVscodeEvent();
    vscodeEvent
      .on("settingsData", ({ config, grid, issueUrl }) => {
        this.issueUrl = issueUrl || "";
        this.config = config || {};
        this.grid = grid || {};
        this.loaded = true;
      })
      .on("toast", (message) => this.showToast(message));
    vscodeEvent.emit("route-" + this.$route.name);
  },
  destroyed() {
    vscodeEvent.destroy();
  },
  methods: {
    emit(event, data) {
      vscodeEvent.emit(event, data);
    },
    value(item) {
      const source = item.grid ? this.grid : this.config;
      const raw = source[item.key];
      return item.inverse ? !raw : raw;
    },
    setValue(item, value) {
      const stored = item.inverse ? !value : value;
      // optimistic update, the extension answers with the real state
      this.$set(item.grid ? this.grid : this.config, item.key, stored);
      vscodeEvent.emit(item.grid ? "updateGrid" : "updateConfig", { key: item.key, value: stored });
      this.showToast("Saved");
    },
    setNumber(item, input) {
      const value = parseInt(input.value);
      if (!(value > 0)) {
        input.value = this.value(item);
        return;
      }
      input.value = value;
      this.setValue(item, value);
    },
    reset(card) {
      vscodeEvent.emit(
        "reset",
        card.items.map((item) => item.key)
      );
    },
    showToast(message) {
      this.toast = message;
      clearTimeout(this.toastTimer);
      this.toastTimer = setTimeout(() => (this.toast = null), 1800);
    },
  },
};
</script>

<style scoped>
.settings {
  max-width: 1100px;
  margin: 0 auto;
  padding: 24px 32px 40px;
  color: var(--vscode-foreground);
  font-size: 14px;
}

.settings__header {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 20px;
}

.settings__header h1 {
  margin: 0;
  font-size: 26px;
  font-weight: 400;
}

.settings__logo {
  display: inline-flex;
  opacity: 0.85;
}

/* ---------------------------------------------------------- cards */
.cards {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: start;
  gap: 16px;
}

@media (max-width: 760px) {
  .cards {
    grid-template-columns: minmax(0, 1fr);
  }

  .settings {
    padding: 16px;
  }
}

.card {
  padding: 14px 16px 8px;
  border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.25));
  border-radius: 6px;
  background: var(--vscode-editorWidget-background, rgba(127, 127, 127, 0.08));
}

.card__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 24px;
  margin-bottom: 6px;
}

.card__head h2 {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
}

.icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--vscode-descriptionForeground, #9d9d9d);
  cursor: pointer;
}

.icon-btn:hover {
  background: var(--vscode-toolbar-hoverBackground, rgba(90, 93, 94, 0.31));
  color: var(--vscode-foreground);
}

.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 40px;
  border-top: 1px solid var(--vscode-editorGroup-border, rgba(128, 128, 128, 0.18));
}

.card__head + .row {
  border-top: none;
}

.row--wrap {
  justify-content: flex-start;
  flex-wrap: wrap;
  gap: 8px;
  padding: 6px 0 8px;
}

.row__label {
  min-width: 0;
}

.row__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

/* ---------------------------------------------------------- controls (same look as the connect page) */
.btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 10px;
  border: 1px solid transparent;
  border-radius: 4px;
  cursor: pointer;
  font: inherit;
  font-size: 13px;
  white-space: nowrap;
}

.btn--secondary {
  background: var(--vscode-button-secondaryBackground, #3a3d41);
  color: var(--vscode-button-secondaryForeground, #fff);
}

.btn--secondary:hover {
  background: var(--vscode-button-secondaryHoverBackground, #45494e);
}

.btn__icon {
  display: inline-flex;
}

.ctl {
  height: 28px;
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

.ctl--number {
  width: 90px;
  text-align: right;
}

input[type="number"]::-webkit-outer-spin-button,
input[type="number"]::-webkit-inner-spin-button {
  -webkit-appearance: none;
  margin: 0;
}

.settings button:focus:not(:focus-visible) {
  outline: none;
}

/* ---------------------------------------------------------- switches: grey when off, accent when on */
.settings ::v-deep .el-switch__core {
  background: var(--vscode-input-background, #3c3c3c) !important;
  border-color: var(--vscode-input-border, rgba(128, 128, 128, 0.45)) !important;
}

.settings ::v-deep .el-switch__core:after {
  background: var(--vscode-descriptionForeground, #9d9d9d);
}

.settings ::v-deep .el-switch.is-checked .el-switch__core {
  background: var(--vscode-button-background) !important;
  border-color: var(--vscode-button-background) !important;
}

.settings ::v-deep .el-switch.is-checked .el-switch__core:after {
  background: #fff;
}

/* ---------------------------------------------------------- toast */
.toast {
  position: fixed;
  right: 20px;
  bottom: 20px;
  padding: 8px 14px;
  border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.35));
  border-radius: 4px;
  background: var(--vscode-notifications-background, #252526);
  color: var(--vscode-notifications-foreground, var(--vscode-foreground));
  box-shadow: 0 2px 8px var(--vscode-widget-shadow, rgba(0, 0, 0, 0.36));
  font-size: 13px;
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.2s;
}

.fade-enter,
.fade-leave-to {
  opacity: 0;
}
</style>
