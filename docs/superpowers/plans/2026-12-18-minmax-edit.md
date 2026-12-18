# Min/Max Update Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement task-by-task. Steps use checkbox syntax.

**Goal:** Edit one SKU's stock limits in MySQL explicitly from Analisis Stok.
**Architecture:** Existing SELECT-only adapter remains untouched. A separate optional writer account uses fixed MySQL prepared statements and an atomic compare-and-set on SKU, base unit and original values; SQLite records attempts before writes and read-back verification afterward. Local admin middleware exposes only this operation; the warehouse terminal has no write route.
**Tech Stack:** Node 24, React, TypeScript, node:sqlite, existing MySQL 8.4 CLI.
**Spec:** docs/superpowers/specs/2026-12-18-minmax-edit-design.md

## Global constraints
- Single SKU, base unit only; no auto/bulk stock changes. Only barang.stokmin and barang.stokmax UPDATE privileges.
- Reject malformed/negative/out-of-range values, min > max, unknown fields and no-op; existing expected values may be null/negative so invalid master thresholds can be corrected. Decimal(15,2) precision.
- Localhost admin only; keep warehouse terminal and read account unchanged. Disable editing on an isolated preview.
- MyISAM cannot roll back; log durable pending before UPDATE and verify actual values. Do not retry an uncertain write automatically.
- Back up modified code and SQLite; no real SKU edits during tests; no push or executable compilation.

## Review focus
- Stale expected values or changed unit: reject, never overwrite.
- Quoted SKU or injected keys: prepared parameters; exact binary key and unit comparison.
- Network interruption after UPDATE: history shows uncertain; reload source.
- No writer configuration: fail closed, read still works.
- Permission boundary: test isolated user cannot update stock/price or insert/delete.

### Task 1: Core writer and audit
Files: src/utils/stockLimitEdit.ts, server/minmax-write.ts, tests/minmax-write.test.ts.
- [x] Write tests for normalizeStockLimitEdit(input), editStockLimits(input, writer, audit) and real SQLite audit rows: success, stale, invalid, uncertain.
- [x] Run node --test tests/minmax-write.test.ts and observe RED.
- [x] Implement fixed parameterized SQL adapter and SQLite audit; return verified values only.
- [x] Run targeted tests; run isolated MySQL adapter test with synthetic row and restricted grants.

### Task 2: Route and UI
Files: server/vite-workspace.ts, src/components/MinMaxEditor.tsx, src/components/MinMaxAnalysisView.tsx.
- [x] Test isolated API and browser fixture behavior: edit/preview, invalid values, cancellation, save, conflict, history.
- [x] Add local GET status/history and POST single SKU edit guarded by existing local origin checks. Keep preview disabled unless direct isolated adapter integration test.
- [x] Add Edit in Min / Max cell (six columns retained), popup input/Use recommendation/review/save, status and history; refresh row from verified result.
- [x] Run full tests, lint, build and browser smoke.

### Task 3: Install capability
Files: .env.minmax.example, README.md (local .env.minmax.local is untracked).
- [x] Verify administrative metadata and no update triggers, grant only column-level SELECT/UPDATE to distinct local writer account; random password stored exclusively in ignored local config.
- [x] Verify grant scopes and read-only check, no production data change. Restart admin dev server only if needed; verify live status; keep warehouse service unchanged.
- [x] Review git diff, report tests/risks; no push.
