# Changelog

## 1.0.0

This is the first release of the fork, based on vscode-database-client 3.9.8.

- New editable PostgreSQL result grid with:
  - range copy and paste;
  - a row form;
  - foreign key navigation;
  - Properties, DDL and ER diagram tabs;
  - EXPLAIN ANALYZE plans;
  - saved filters;
  - import and auto refresh.
- New connection form with Advanced options: read only, Dev/Test/Prod remark, don't save password, timeouts and idle close. Connections marked Prod ask for confirmation before write statements.
- A settings page.
- Single Database view: NoSQL connections now appear in the same tree.
- SQL history now records queries from the grid and from imports.
- Redis fixes:
  - list add no longer inserts an extra `0`;
  - saving a string keeps its TTL;
  - rename and delete update the tree;
  - wrong passwords no longer reconnect forever;
  - connections close properly;
  - the terminal supports quoted arguments and shows errors;
  - the status page refreshes live.
- Removed unused code, assets and dependencies.
