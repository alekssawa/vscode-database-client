# Database Client (Custom)

A database client for Visual Studio Code. It is a fork of [vscode-database-client](https://github.com/cweijan/vscode-database-client) (MIT) with a reworked result grid, a redesigned connection form and many fixes.

**PostgreSQL** and **Redis** are the primary, tested targets. MySQL/MariaDB, SQL Server, SQLite, MongoDB, Elasticsearch, Exasol, FTP and SSH connections are still available and behave as in the original project.

## Features

### PostgreSQL result grid
- Editable grid: inline editing, insert a row inline or through a dialog, duplicate, delete. Changes are collected and applied with one *Save*.
- Range selection with the mouse, Shift+click or Shift+arrows. Copy as TSV, CSV, JSON, INSERT or UPDATE, and paste blocks from Excel or Google Sheets.
- Row form (`›` or Shift+Space): every field of a row with a NULL toggle and previous/next navigation.
- Foreign keys: hover a value and click ↗ to open the referenced row.
- Table tabs:
  - **Properties**: size, estimated rows, columns, indexes, foreign keys, *referenced by*, constraints, triggers.
  - **DDL**: generated from `pg_catalog`.
  - **ER diagram**: the table and its neighbours, with pan and zoom, SVG export, and double-click to open a table.
- **EXPLAIN / EXPLAIN ANALYZE** shown as a plan tree. It shows self time per node and highlights row misestimates. ANALYZE runs only for read-only statements.
- Saved filters and sorts per table, auto refresh, import from CSV / XLSX / JSON (with upsert), export.
- Display settings: row numbers, row height, font, borders, column types and hidden columns.

### Redis
- Key tree grouped by `:` prefixes (uses `SCAN`, safe on large databases).
- Key view for string, hash, list, set and zset: edit, add or delete members, rename, and change TTL. Saving a string keeps its TTL.
- Terminal with quoted arguments (`SET a "hello world"`) and server status with auto refresh.

### Connections
- Connection form with Test / Save. The last used database type is remembered.
- **Advanced** options:
  - Read Only: blocks writes from the editor, the grid and import.
  - Remark *Dev / Test / Prod* with a colour shown in the tree.
  - Don't save password: the password is asked once per session.
  - Connect and request timeouts.
  - Close idle connections.
- Connections marked **Prod** ask for confirmation before `UPDATE`, `DELETE`, `DROP`, `TRUNCATE` and `ALTER`.

### Other
- SQL editor with CodeLens *Run*, query history, a settings page (⚙ in the view title), connection export and import.

## Usage

1. Open the **Database** view in the activity bar and click **+** to add a connection.
2. Click a table to open it in the grid. Right-click cells for copy, filter, NULL and navigation actions.
3. Open a new SQL file from a connection or database node, then run a statement with *Run* above it, or with Ctrl+Enter.

## Development

```bash
npm install
npm run dev        # webpack watch: extension, Vue webviews and the React grid
# press F5 in VS Code to start an Extension Development Host
npm run build      # production build
npm run package    # create a .vsix (requires @vscode/vsce)
```

## License

MIT (see the LICENSE file). Original work © 2019-2021 Weijan Chen.
