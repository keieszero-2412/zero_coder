# ZeroCoder sequential phase ledger

## Stage 3a — Term-Independent Routing, Auth-Gated `fetchDataset` + Cache API, IndexedDB History, Core `Database -> Learn` UI & Production `.wasm` Build Check (2026-11-28)

- **Status:** **`PASS`** (Iteration `1/3` for P0–P3/build/offline, Iteration `2/3` for `P4-C` Playwright smoke; Local-only — **NO Git writes**, **NO installs**, **NO SQL Server access**, **NO `workers/*`/`tools/*` edits**).
- **Baseline:** `feature/database-activation` @ `06ba2af03dc220c214e16e536f62b0aca9bef496` (`0` dirty entries; `.local/sql-dbs/*`, `3/3` `.bak`, and `11/11` `Lectures` SHA-256 unchanged).
- **P0 — Exact Render Path & Term-Independent Routing:**
  - Exact render path: `src/App.jsx:69` (`/`) -> `ProtectedRoute` -> `src/pages/Dashboard.jsx:1455` (`currentCourse === 'database'`). `src/pages/Learning.jsx` and `src/App.jsx` left untouched.
  - GitNexus `impact`: `termRouting.js:getDestinationUrl` (`15` impacted, `CRITICAL`), `termRouting.js:getToolsForTerm` (`27` impacted, `CRITICAL`), `Dashboard.jsx:Dashboard` (`2` impacted, `LOW`).
  - Edited: `src/utils/termRouting.js`, `src/context/TermContext.jsx`, `src/pages/Dashboard.jsx`, `tests/pdf/phase5-database-routing.test.mjs`. Promoted `Database -> Learn` (`interactive`) to shared/term-independent (`/?course=database&tool=interactive`), replacing `isEmptyScaffold: true` while preserving `Database -> Lectures`, `Programming`, and `AuthContext`/`ProtectedRoute`.
- **P1 — Auth-Gated `sqlDatasetClient.js` & Per-`uid` `sqlWorkspaceDb.js`:**
  - `src/utils/sql/sqlDatasetClient.js`: reuses `pdfService.js` Firebase ID token (`auth.currentUser.getIdToken`) and `envConfig.workerUrl` pattern (`Type B = 0`); implements single `getIdToken(true)` force-refresh + single retry on `401`, Cache API (`zerocoder-sql-dbs-v1`) lookup/storage keyed by `(id, sha256)`, stale `id` entry eviction on `sha256` change, `crypto.subtle.digest('SHA-256')` verification, `304` revalidation, and graceful `QuotaExceededError` fallback (`cacheBypassed: true`).
  - `src/utils/sql/sqlWorkspaceDb.js`: per-`uid` IndexedDB store (`zerocoder_sql_workspace_v1`, sanitized `{ activeDbId, editorTextByDb, queryHistory (<=50), savedQueries (<=100) }`) with **zero `.sqlite` bytes** and **zero query result rows**, plus safe per-`uid` memory fallback.
- **P2 & P4-A/P4-B — Core UI, CodeMirror Reuse & Worker Lifecycle:**
  - Reused `@uiw/react-codemirror` (`NotebookViewer.jsx`) + `getCodeTheme(settings.theme)` (`src/theme/CodeTheme.js`) + `@codemirror/lang-sql@6.10.0` (`MSSQL` dialect + live `buildCodeMirrorSchema`).
  - `src/hooks/useSqlWorkspace.js`: lazy-loads ONLY `adventureworks` (`0.96 MB`) on initial open (never auto-fetches `DW2019`/`DW2020`), cancels/recreates Worker on DB switch with monotonic `sessionSeqRef`/`runSeqRef` stale-response guard, calls `adapter.dispose()` on unmount, clears/re-scopes state immediately on `currentUser.uid` change, and keeps `Reset DB` backed by `adapter.reset()` (`pristineBytes` retained on main thread + transient Transferable `[copy.buffer]` copy spike of ~`44.64 MB` on `DW2019`, flagged for Stage 3b preview profiling).
  - Components: `SqlObjectExplorer.jsx` (`Subset` badge + tooltip, `Refresh`, `Reset DB`, collapsible schema/columns/PK/FK, `Select Top 1000`, `deferred_tsql` view badge `T-SQL View · Deferred` + disabled `Select Top 1000`), `SqlResultsPanel.jsx` (multi-resultset tables, `NULL` badge, `1,000`-row truncation notice, CSV copy, `Messages`, non-assertive tokenizer-driven `analyzeCollationHint` + `SQL Help` popover), `SqlPlaygroundView.jsx` (includes **`P4-A`** `Examples` insert-only dropdown and **`P4-B`** `Save / History` popover), and `src/styles/sql-playground.css`.
- **P3 & P4-C — Production `.wasm` Build, Gates & Smoke:**
  - `VITE_APP_ENV=production npm run build` (`7.29s`, zero `vite.config.js` edits): emitted local `dist/assets/sqlite3-k2cTanUO.wasm` (`879,084 B` / `411.62 kB` gzip), `dist/assets/sql.worker-DuvN2iGn.js` (`238,560 B`), `dist/assets/sqlite3-worker1-C6JN0LK7.js` (`215,225 B`), `dist/assets/sqlite3-opfs-async-proxy-DeAec6oc.js` (`32,462 B`), `dist/assets/SqlPlaygroundView-BTWQMah-.js` (`65,591 B` / `22.74 kB` gzip), `dist/assets/SqlPlaygroundView-DyH-qw39.css` (`7,228 B` / `1.57 kB` gzip); verified zero `/node_modules/` paths, zero CDN URLs, and bundled `import.meta.url` Worker/WASM resolution.
  - Verification: `python -m unittest discover -s tests/sql -p "test_*.py" -v` (`6/6 PASS`); all `36` offline `.test.mjs` files (`168/168 PASS` incl. `phase5-database-routing.test.mjs`, `sql-client-storage.test.mjs`, `sql-ui-helpers.test.mjs`; `6` live Emulator/Staging files `NOT RUN`); `npm run test:offline` (`15/15 PASS`); `node tests/pdf/g3-e2e.mjs` (`G3_E2E: PASS`, `Type B = 0`); **`P4-C`** isolated Playwright SQL smoke (`19099`/`18080`/`18787`/`4177`, seeded Gray user -> `/?course=database&tool=interactive` -> `adventureworks` auto-loaded, `DW2019` not auto-loaded, `vGetAllCategories` `Select Top 1000` disabled, `SalesLT.Product` rendered `295` rows, `sqlPhaseConsoleErrorCount = 0`, `preNavAppConsoleErrors = 0`, `pageErrorCount = 0`, `Type B = 0`); `npm run lint` (`114` warnings, `0` errors across `149` files); `node tools/agents/check-config.mjs` (`0` errors); GitNexus `detect_changes(scope: "all")`: `12` changed symbols, `9` affected processes, `4` files, `high` risk.
- **Explicitly Deferred to Stage 3b:** 6-theme visual polish, `390x844`/`820x1180` responsive polish, `vite preview` production latency & RAM peak benchmark (incl. transient Transferable copy spike on `DW2019`), full multi-DB/switch/reset/cancel/reload/collation-hint SQL Playwright E2E, production R2 upload/deploy, and real-device iOS Safari testing.

## Stage 2b-2 — Auth-Gated R2 Worker `/v1/sql-dbs/*`, Local Wrangler R2 Parity & Engine Memory Re-Measurement (2026-11-28)

- **Status:** **`PASS`** (Iteration `1/3` for P0/P2, Iteration `3/3` for P3 E2E; Local-only — **NO Git writes**, **NO SQL Server connections**, **NO `npm install`**, **NO edits to `extract-sqlite.py`, `dev-local-auth.mjs`, UI/routing, or `wrangler*.jsonc`**).
- **Baseline:** `feature/database-activation` @ `64d93a3ecbd1054144f60178fed27c78aa5c89ab` (`0` dirty entries; `.local/sql-dbs/*`, `3/3` `.bak`, and `11/11` `Lectures` SHA-256 unchanged).
- **P0-A — Engine Memory Re-Measurement & Accumulation Fix (`src/utils/sql/sql.worker.js`, `src/utils/sql/sqlEngineAdapter.js`):**
  - Added read-only `wasmMemoryBytes` telemetry in `sql.worker.js` (`sqlite3.wasm.heap8u().byteLength` fallback `wasm.memory.buffer.byteLength`) returned by `INIT` and `LOAD_DATASET`.
  - Measured `3` repeats per scenario (median, Playwright Chromium `--js-flags=--expose-gc` on isolated port `4179`) before fix:
    - Scenario (a) fresh Worker/page: `adventureworks` (`8,388,608 B` WASM / `4,503,145 B` main used / `1,484,260 B` CDP JS), `adventureworksdw2019` (`47,710,208 B` WASM / `141,881,187 B` main used / `1,482,912 B` CDP JS), `adventureworksdw2020` (`48,234,496 B` WASM / `119,406,387 B` main used / `1,482,924 B` CDP JS).
    - Scenario (b) sequential `DW2019 -> DW2020 -> DW2019` in same adapter (Before fix): `47,710,208 B -> 57,278,464 B -> 57,278,464 B` WASM (**`+20.05%`** growth over Scenario (a), `> 15%` threshold), main-thread heap `141,884,118 B -> 119,415,274 B -> 141,889,526 B`, CDP `1,510,636 B`.
  - Fix in `src/utils/sql/sqlEngineAdapter.js`: added `terminateWorker()` helper and `hasLoadedDataset` tracking so `loadDataset()` and `reset()` terminate the previous Worker before spawning a fresh Worker for `LOAD_DATASET`, plus `[copy.buffer]` Transferable in `postMessage`.
  - Re-measurement After fix (`3` repeats, median, `0` errors):
    - Scenario (a): `adventureworks` (`8,388,608 B` WASM / `3,492,936 B` main used), `DW2019` (`47,710,208 B` WASM / `95,077,650 B` main used), `DW2020` (`48,234,496 B` WASM / `80,094,530 B` main used).
    - Scenario (b): `47,710,208 B -> 48,234,496 B -> 47,710,208 B` WASM (**`0.00%`** growth vs Scenario (a)), main-thread `usedJSHeapSize` `95,080,629 B -> 80,103,501 B -> 95,086,217 B` (`~46.8 MB` main-thread reduction), CDP `1,511,488 B`.
- **P0-B — Read-Only View-Body Audit (`tools/sql/extract-sqlite.py`, `.local/sql-dbs/manifest.json`, `.sqlite`):**
  - `adventureworks` (`3` views: `vGetAllCategories`, `vProductAndDescription`, `vProductModelCatalogDescription`): manifest `definition` stored = `No`, SQLite compiled = `No`; root cause `(i)` `extract-sqlite.py:615-622` discards `vdef` after reading `sys.sql_modules` (plus `WITH SCHEMABINDING`/XML `.value()` fails regex compilation).
  - `adventureworksdw2019` (`5` views): `vDMPrep` (`1713 B`), `vTargetMail` (`1574 B`), `vTimeSeries` (`1259 B`) compiled in SQLite (`Yes`) with manifest `definition` = `No`; `vAssocSeqLineItems` & `vAssocSeqOrders` compiled = `No`, manifest `definition` = `No` (`extract-sqlite.py:615-622`).
  - `adventureworksdw2020`: `0` views.
  - Proposed minimal Stage 3 fix (unapplied): emit `"definition": vdef` in `extract-sqlite.py:620` only for `deferred_tsql` views (`~5-15 KB` in `manifest.json`, `0 B` impact on `.sqlite` `<= 45 MB` / `<= 12 MB` gzip ceiling).
- **P1/P2 — Auth-Gated Worker `/v1/sql-dbs/*` (`workers/images/src/sqlDbs.js`, `workers/images/src/index.js`, `tests/images/worker-sql-dbs.test.mjs`):**
  - Reuses existing Worker auth (`verifyToken` -> `repository.authorize` -> `['Admin', 'User']` allowlist), burst limiter, `ALLOWED_ORIGINS`, and `PRIVATE_R2` (`sql-dbs/` prefix; zero `wrangler*.jsonc` edits).
  - `GET`/`HEAD /v1/sql-dbs` returns sanitized catalog JSON (`sourceServer` stripped, `downloadPath` included, SHA-256 `ETag`, `Cache-Control: private, no-cache`, `Vary: Origin, Authorization`, `If-None-Match -> 304`).
  - `GET`/`HEAD /v1/sql-dbs/:id` validates `:id` against `/^[a-z0-9_-]{1,64}$/` + manifest allowlist (`404` on unknown/traversal, `405` + `Allow: GET, HEAD, OPTIONS` on mutations), streams `object.body` directly into `new Response(object.body, ...)` with **zero buffering**, exposes quoted lowercase `ETag` + `Content-Length` + `Cache-Control: private, no-cache` + `Vary: Origin, Authorization`, and supports strong/weak `If-None-Match -> 304`.
  - Updated `workers/images/src/index.js`: added `ETag` to `Access-Control-Expose-Headers`, `HEAD` + `If-None-Match` to `OPTIONS` preflight, and `/v1/sql-dbs*` routing.
- **P3 — Fail-Closed Local R2 Seeder & Playwright E2E (`tools/sql/upload-local-r2.mjs`, `tests/sql/upload-local-r2.test.mjs`):**
  - `buildLocalWranglerR2Args` whitelist ALWAYS emits `--local`, `--persist-to <dir>`, `-c workers/images/wrangler.local.jsonc`, and `zerocoder-images-private-local`, hard-refusing `--remote`, `-e`/`--env`, non-local config/bucket, and `CLOUDFLARE_API_TOKEN`/`CLOUDFLARE_ACCOUNT_ID`.
  - Isolated E2E (`19099` Auth / `18080` Firestore / `18787` Wrangler local R2 / `4177` Vite, pre-seeded persist dir): signed-out `401` -> seeded `Gray` `/auth` UI sign-in -> `GET /v1/sql-dbs` (`200`, `3` DBs, no `sourceServer`, `ETag`, `304`) -> all `3/3` DBs `HEAD`/`GET` (`200`, cross-origin readable `ETag`, `Cache-Control: private, no-cache`, Web Crypto `SHA-256` match, `If-None-Match -> 304`) -> loaded in `sqlEngineAdapter.js` (`adventureworks` `1,011,712 B` / `118.1 ms` dl / `32.6 ms` load / `8,388,608 B` WASM; `DW2019` `46,804,992 B` / `625.8 ms` dl / `161.7 ms` load / `47,710,208 B` WASM; `DW2020` `39,313,408 B` / `455.2 ms` dl / `118.6 ms` load / `48,234,496 B` WASM + `Q14` `[6]` + mid-query `cancel()`/`reload` recovery) with `unexpectedConsoleErrorCount = 0`, `pageErrorCount = 0`, `Type B = 0`.
- **Verification:** `python -m unittest discover -s tests/sql -p "test_*.py" -v` (`6/6 PASS`); `node --test` across all `34` offline `.test.mjs` files with `VITE_APP_ENV=local-emulator VITE_USE_FIREBASE_EMULATOR=true` (`159/159 PASS`; `6` live Emulator/Staging files `authFlows`, `metadata.integration`, `security`, `firestore-database-rules`, `phase5-audit-extended`, `phase5-staging-smoke` `NOT RUN`); `node tests/pdf/g3-e2e.mjs` (`G3_E2E: PASS`, `Type B = 0`); `npm run test:offline` (`15/15 PASS`); `npm run lint` (`114` warnings, `0` errors across `140` files); `node tools/agents/check-config.mjs` (`0` errors); `VITE_APP_ENV=production npm run build` (`PASS`, `2416` modules, `13.70s`); GitNexus `detect_changes(scope: "all")` (`4` changed symbols, `2` affected processes, `3` files, `medium` risk).
- **Explicitly Deferred to Stage 3:** UI/routing/`Database -> Learn`/Object Explorer, production bundle measurement with SQL Playground UI, client `fetchDataset` + Cache API (`QuotaExceededError` handling & eviction on `sha256` change), `extract-sqlite.py` `deferred_tsql` view `definition` emission, T-SQL CI collation default decision (`Q07`), production R2 upload/deploy, and real-device iOS Safari verification.

## Stage 2b-1 — SQLite WASM Worker Engine, Tokenizer/Parser T-SQL Transpiler & Conditional FK Index (2026-11-28)

- **Status:** **`PASS`** (Iteration `1/3`, Local-only — **NO Git writes**, **NO `workers/` / UI / routing / `vite.config.js` edits**).
- **Baseline:** `feature/database-activation` @ `2c03eed0f14ae0adcdb211bcfe3b5ff4373bb938` (`0` dirty entries; `.bak` `3/3` and `Lectures` `11/11` SHA-256 unchanged).
- **P0 — Conditional FK Indexes (`tools/sql/extract-sqlite.py`, ceiling `<= 45 MB` raw & `<= 12 MB` gzip-9):**
  - `Q14_DW20_EXISTS_SUBQUERY` `EXPLAIN QUERY PLAN` shifted from `SCAN f` (`1880.275 ms` native) to `SEARCH f USING COVERING INDEX idx_FactInternetSales_CurrencyKey (CurrencyKey=?)` (**`0.172 ms`** native, `0.979 ms` fidelity runner).
  - `adventureworks.sqlite`: `1,011,712 B` (`0.96 MB`) / `394,297 B` (`0.38 MB` gzip) — SHA-256 unchanged vs Step 0 (`8A8CD54A...ECCEAA12`).
  - `AdventureWorksDW2019.sqlite`: kept `idx_FactInternetSales_CurrencyKey` -> `46,804,992 B` (`44.64 MB`) / `8,477,688 B` (`8.08 MB` gzip); dropped 6 subsequent Fact FK indexes (`dropped_ceiling` at `47.37–47.44 MB > 45 MB`).
  - `AdventureWorksDW2020.sqlite`: kept all `6/6` Fact FK indexes -> `39,313,408 B` (`37.49 MB`) / `8,443,746 B` (`8.05 MB` gzip).
  - All `3/3` DBs passed `PRAGMA integrity_check = ok` and `PRAGMA foreign_key_check = 0`; contact columns kept unmodified per owner decision.
- **P1/P2 — Packages, Web Worker Engine & Tokenizer/Parser T-SQL Transpiler:**
  - Installed (`--save-exact --ignore-scripts`): `@sqlite.org/sqlite-wasm@3.54.1-build1` (`Apache-2.0`, published `2026-10-19`, age `39d`) and `@codemirror/lang-sql@6.10.0` (`MIT`, published `2025-09-16`, age `437d`, `peerDeps: {}`). `package-lock.json` delta: `+28 / -0` lines.
  - Added `src/utils/sql/tsqlTokenizer.js`, `src/utils/sql/tsqlTranspiler.js`, `src/utils/sql/sqliteFunctions.js`, `src/utils/sql/sql.worker.js`, `src/utils/sql/sqlEngineAdapter.js` (in-memory `sqlite3_deserialize`, module Worker, `worker.terminate()` + reload cancel/reset, `maxRows = 1000`, zero OPFS / SharedArrayBuffer / `COOP`-`COEP`, clear diagnostics for unsupported SP/Trigger/UDF/`PIVOT`/`APPLY`/`FORMAT`/`STRING_AGG`/`OFFSET ... FETCH`/`TOP ... WITH TIES`).
- **P3/P4 — Browser Measurements & View/Collation Outcomes (`Type B = 0`, `crossOriginIsolated = false`, `pageErrors = []`):**
  - `sqlite3.wasm`: `879,084 B` raw / `407,291 B` gzip-9 / `352,905 B` brotli-11.
  - Worker init: `303.9 ms` inside worker (`29113.4 ms` cold Vite optimize wall / `0.3 ms` warm); load/deserialize + CDP JS heap: `adventureworks` (`281 ms` / `151.1 ms` deser, `1.29 MB` CDP / `4.38 MB` `performance.memory`), `DW2019` (`534.8 ms` / `214.3 ms` deser, `1.54 MB` CDP / `135.65 MB`), `DW2020` (`516.4 ms` / `168.6 ms` deser, `1.75 MB` CDP / `248.34 MB`).
  - `cancel()` (`worker.terminate()` + recreate + reload `44.64 MB` `DW2019`, 5 runs): `[554.9, 441, 453.4, 414.9, 367.1] ms`, **median `441 ms`**.
  - 14/14 golden queries `ok: true` desktop (`0.8–156.7 ms`) & 4x CDP CPU throttle proxy (`0.8–132.7 ms`); real iOS Safari remains `NOT VERIFIED`.
  - P4: `3` views compiled (`vDMPrep`, `vTargetMail`, `vTimeSeries` in `DW2019`), `5` deferred (manifest lacks T-SQL view body); `zc_vn_lower` / `zc_vn_like` registered (`Q07` remains `KNOWN_DIVERGENCE` for bare `=`).
- **Locked Owner Decisions & Open Gates for Stage 2b-2:**
  - Contact columns (`EmailAddress`, `Phone`, `AddressLine1/2` in `DimCustomer`/`DimEmployee`) kept as-is (Microsoft sample data); `AdventureWorksDW2020` redistribution confirmed by instructor (**owner-stated, date: `<OWNER TO FILL>`**, agent cannot verify).
  - Open for **Stage 2b-2**: Auth-gated R2 `/v1/sql-dbs/*` Worker routes, Wrangler local R2 parity, upload `.local/sql-dbs/*.sqlite` + `manifest.json`.
- **Verification:** `unittest` (`6/6 PASS`); `extract-sqlite.py` + `benchmark-fidelity.py` (`14/14`: `13 EXACT_MATCH`, `1 KNOWN_DIVERGENCE`, `0 FAIL`, `slowQueriesOver250ms: []`); `node --test` expanded `32` non-emulator files (`150/150 PASS` with `VITE_APP_ENV=local-emulator VITE_USE_FIREBASE_EMULATOR=true`; `3` emulator files `authFlows`, `metadata.integration`, `security` & `3` live-emulator/staging files excluded/unrun); `g3-e2e.mjs` (`PASS`, `Type B = 0`); `test:offline` (`15/15 PASS`); `oxlint` (`0` errors); `check-config.mjs` (`0` errors); `vite build` (`PASS` `6.51s`, `0` app bundle delta because Stage 3 wires UI); GitNexus `detect_changes(scope: "all")`: `0` changed symbols, `low` risk.

## Stage 2a — Offline SQL Server -> `.sqlite` Extraction, Schema Manifest & Query Fidelity Benchmark (2026-11-28)

- **Status:** **`PASS`** (Iteration `1/3`, Local-only — **NO `npm install`/`pip install`**, **NO Git writes**, **NO `RESTORE DATABASE`**).
- **Baseline:** `feature/database-activation` @ `61ece8ecd04bdc040754b28491c73d15139f5718` (prior `M docs/agents/phase-ledger.md` preserved).
- **Connectivity & Read-Only Separation:** `pymssql` (`2.4.1`) failed SSPI/TDS lookup for named instance `.\SQLEXPRESS`; used `.NET System.Data.SqlClient` via PowerShell C# bridge (`Integrated Security=True;Encrypt=True;TrustServerCertificate=True`, owner-approved local-only `-C` equivalent; zero SQL Server/OS TLS edits).
- **Extraction (`tools/sql/extract-sqlite.py` -> `.local/sql-dbs/` gitignored):**
  - `adventureworks.sqlite`: Tier 1 `0.96 MB` raw (`1,011,712 B`) / `0.38 MB` gzip-9 est (`394,297 B`) -> **`Green`** (`isSubset: false`, `13` tables, `3` views deferred T-SQL).
  - `AdventureWorksDW2019.sqlite`: Tier 1 `80.36 MB` raw (`17.66 MB` gzip-9 est, Red) -> Tier 2 leaf subset on `dbo.FactProductInventory` (`0` incoming FKs, `DateKey >= 20140128`, `93,324 / 776,286` rows) -> **`44.09 MB` raw (`46,227,456 B`) / `7.92 MB` gzip-9 est (`8,301,327 B`)** -> **`Yellow`** (`31` tables, `5` views deferred T-SQL).
  - `AdventureWorksDW2020.sqlite`: Tier 1 `65.42 MB` raw (`12.69 MB` gzip-9 est, Red) -> Tier 2 leaf subset on `dbo.FactProductInventory` (`0` incoming FKs, `Date >= '2020-08-16'`, `193,314 / 773,256` rows) -> **`34.07 MB` raw (`35,729,408 B`) / `6.84 MB` gzip-9 est (`7,170,144 B`)** -> **`Yellow`** (`25` tables, `0` views).
  - All `3/3` DBs passed `PRAGMA integrity_check = ok` and `PRAGMA foreign_key_check = 0` (including SQL Server `UNIQUE` constraints mapped for FK parents like `DimDate`), with `varbinary`/`PasswordHash`/`PasswordSalt` nulled (`sanitizedColumns`).
- **Fidelity Benchmark (`tools/sql/benchmark-queries.json`, `tools/sql/benchmark-fidelity.py`):** `14/14` queries executed (`13 EXACT_MATCH`, `1 KNOWN_DIVERGENCE` [`Q07_AW_CASE_COLLATION_EDGE` CI vs CS], `0 FAIL`); `1` slow query > `250 ms` (`Q14_DW20_EXISTS_SUBQUERY`: `1614.717 ms` without non-PK FK index).
- **Routing Decision Logged for Stage 3:** `Database -> Learn` will be **term-independent** (same as `Database -> Lectures`).
- **Open Pre-R2 Owner Gates (Pending before Stage 2b R2 upload):** (1) License clearance for `AdventureWorksDW2020.bak`; (2) Keep vs mask decision for synthetic contact PII columns (`DimCustomer`/`DimEmployee` `EmailAddress`, `Phone`, `AddressLine1/2`).
- **Verification:** `unittest` (`5/5 PASS`), `extract-manifest.test.mjs` (`3/3 PASS`), `npm run test:offline` (`15/15 PASS`), `npm run lint` (`0` errors, `114` warnings across `129` files), `node tools/agents/check-config.mjs` (`0` errors); `3/3` `.bak` and `11/11` `Lectures` SHA-256 unchanged; `git status` shows zero `.local/` entries.

## Stage 1 P0 Catch-Up — Local `.\SQLEXPRESS` Probe (Owner-Approved `-C`) & Supply-Chain Audit (2026-11-28)

- **Status:** **`PASS`** (Local-only, Read-Only Audit + Ledger entry — **NO `npm install`**, **NO Git writes**, **NO `RESTORE DATABASE`**).
- **Baseline:** `feature/database-activation` @ `61ece8ecd04bdc040754b28491c73d15139f5718` (with 3 pre-existing `dev:local-auth` uncommitted files preserved untouched; only `docs/agents/phase-ledger.md` modified by this task).
- **Owner-Approved `-C` Usage (`P0-A`):** Connected read-only to `.\SQLEXPRESS` (`Microsoft SQL Server 2025 (RTM-GDR) 17.0.1155.3 Express Edition`) using `sqlcmd 17.0.1000.7` with `-E -C` (zero SQL Server/OS TLS config edits).
  - `RESTORE HEADERONLY` & `FILELISTONLY` succeeded directly on all `3/3` `.bak` files in `D:\FTU\3.1\DATABASE\BAK` (`0` copy/restore needed; all 3 DBs already attached and matched by `DatabaseName` + `LogicalName`):
    1. `adventureworks.bak` (`11.12 MB` file) -> `adventureworks` (compat `150`, `13` tables, `3` views, `12` FKs, `TotalDataMB: 1.86 MB`, `FILELISTONLY` Data `72.00 MB` / Log `72.00 MB`, non-`dbo` schema `SalesLT`, `9` SPs + `3` UDFs in `sys.sql_modules`; **Green** candidate).
    2. `AdventureWorksDW2019.bak` (`97.12 MB` file) -> `AdventureWorksDW2019` (logical `AdventureWorksDW2017`, compat `140`, `31` tables, `5` views, `44` FKs, `TotalDataMB: 83.48 MB`, `FILELISTONLY` Data `136.00 MB` / Log `72.00 MB`, `3` UDFs; **Red** candidate — `FactProductInventory` `30.05 MB` / `776k` rows, `FactResellerSales` `13.07 MB`, `FactInternetSales` `9.68 MB` -> recommend subsetting in Stage 2a).
    3. `AdventureWorksDW2020.bak` (`18.69 MB` file) -> `AdventureWorksDW2020` (compat `130`, `25` tables, `0` views, `37` FKs, `TotalDataMB: 63.15 MB`, `FILELISTONLY` Data `170.00 MB` / Log `338.00 MB`, `8` SPs + `2` UDFs; **Red** candidate — `FactProductInventory` `29.39 MB` / `773k` rows -> recommend subsetting in Stage 2a).
- **Supply-Chain Audit (`P0-B`):** Both pinned candidates pass the `>= 14 days` maturity gate as of `2026-11-28`:
  - `@sqlite.org/sqlite-wasm@3.54.1-build1` (`Apache-2.0`, published `2026-10-19`, age `39d`, `engines: >=22`, `peerDeps: {}`, `unpackedSize: 3,017,489 B`, `8` files, `.tgz`: `953.4 KB` containing single `.wasm`: `package/dist/sqlite3.wasm`).
  - `@codemirror/lang-sql@6.10.0` (`MIT`, published `2025-09-16`, age `437d`, `peerDeps: {}` compatible with lockfile `@codemirror/*`, `unpackedSize: 146,145 B`, `9` files, `.tgz`: `39.6 KB`).
- **Verification:** `node tools/agents/check-config.mjs` (`0` errors); `3/3` `.bak` and `11/11` `Lectures` PDF SHA-256 unchanged; `%TEMP%` artifacts cleaned (`Test-Path = False`).

## Clean Stray `firebase-export-*` Directory & Fix `dev:local-auth` Wrangler 45s Timeout (2026-11-28)

- **Status:** **PASS** (Iteration `1/3`, Local-only — **NO `git commit`/`push`**).
- **Baseline & Cleanup:** Verified `feature/database-activation` @ `738c330e8712c36aed1278d9b9120623e7e7917d`, snapshotted metadata (no contents) to `%TEMP%`, verified `0` tracked files (`git ls-files`), and deleted stray `firebase-export-1795801859045XqMFuA/` (`Test-Path = False`; `.local/seed-credentials.json` and `.local/dev-state/` preserved and verified via `git check-ignore -v`).
- **Root Causes Confirmed:**
  1. `firebase-tools/lib/emulator/hubExport.js:24` creates `firebase-export-<ts>` relative to `process.cwd()` without `try/finally` cleanup; `tools/dev-local-auth.mjs` spawned Emulators and `exportEmulatorState` with repo-root `cwd`, leaving `firebase-export-*` in repo root whenever teardown aborted mid-export.
  2. `waitForWorkerReady` hardcoded a `45000ms` overall timeout and a `1500ms` per-request `AbortSignal.timeout` while `wrangler@4.165.0` first `GET /v1/images/bad` took `1518ms` warm (`6214ms` boot; `wrangler@4.168.0` `15311ms` boot / `1474ms` first request), discarding probe diagnostics, skipping `WORKER_PORT` pre-check and `WRANGLER_SEND_METRICS=false`, and checking `getExitInfo().exited` only after `await fn()`.
- **Fixes (`tools/dev-local-auth.mjs`, `tests/firebase/dev-local-auth.test.mjs`):**
  - Added `resolveBoundedTimeoutMs` (`WORKER_READY_TIMEOUT_MAX_MS = 120000`, `LOCAL_WORKER_TIMEOUT_MS` default `90000` capped at `120000`), `waitForWorkerReady` (`5000ms` probe timeout, `getDiagnostics`, returns `{ readyMs }`), pre-probe exit check in `waitForCheck`, `WRANGLER_SEND_METRICS: 'false'`, `assertPortAvailable(WORKER_PORT, ..., { envVar: 'LOCAL_WORKER_PORT' })`, and global npm Wrangler lookup fallback.
  - Added `buildEmulatorSpawnConfig` (`--config <absFirebaseJson>` + `cwd = .local/dev-state` or `tmpdir()` in `--verify`) and `cleanupStrayEmulatorExports`, wired into `exportEmulatorState` and `cleanup()`.
  - Added `3` unit tests (`11` total) covering `resolveBoundedTimeoutMs`, `waitForWorkerReady` fail-fast/diagnostics, and `buildEmulatorSpawnConfig` / `cleanupStrayEmulatorExports`.
- **Verification:** `node --test tests/firebase/dev-local-auth.test.mjs` (`11/11 PASS`); `node tools/dev-local-auth.mjs --verify` (`DEV_LOCAL_AUTH_VERIFY: PASS`, `workerReadyMs`: `5249` initial / `5388` restart, `typeA: 188`, `typeB: 0`, `0` stray `firebase-export-*`, `0` listening ports on `9099,8080,8787,5174`); `npm run lint` (`0` errors, `114` warnings across `128` files); `node tools/agents/check-config.mjs` (`0` errors).

## Phase A (GitNexus Re-Index) + Phase B (New `oxlint` Debt Reduction) + Phase C (Gate G5 Scoped Cleanup) (2026-11-28)

- **Baseline HEAD:** `bf0e21eb4e0c141d56fa2a4103c81b3e23459be2` (`feature/database-activation`, `0` dirty entries).
- **Phase A (Re-Index Only):** **PASS** — `run.cjs analyze --index-only` indexed `305` files (`4,714` nodes, `14,028` edges, `168` clusters, `360` flows) at `bf0e21eb4e0c141d56fa2a4103c81b3e23459be2` (`0` untracked artifacts; final sync executed right after Ledger commit).
- **Phase B (`oxlint` New Warning Cleanup):** **PASS** (Iteration `1/3`, commit `b913135` / `b91313518b494e6c5bcd5b970d5dda459e28a96f`):
  - Diff against parent commits (`01e9e22` for `bbd435f`, `bbd435f` for `cb2ddca`) isolated **7** newly introduced warnings (`20` HEAD scoped vs `13` parent scoped; `0` new in Notes). Fixed all `7`: `src/components/pdf/PdfWorkspace.jsx` (`6` × `react(refs)` moved into `useLayoutEffect`), `src/components/pdf/PdfPageCanvas.jsx` (`1` × `react-hooks(exhaustive-deps)` captured `canvasEl = canvasRef.current` in setup). Intentionally skipped all `13` pre-existing scoped warnings (`set-state-in-effect`, `purity`, `only-export-components`, `preserve-manual-memoization`, `refs` in `Notes.jsx`).
  - `oxlint` delta: `121 -> 114` warnings (`0` errors; breakdown: `react(set-state-in-effect): 39`, `eslint(no-unused-vars): 25`, `react(only-export-components): 22`, `eslint(no-useless-escape): 16`, `react-hooks(exhaustive-deps): 7`, `react(purity): 2`, `eslint(no-control-regex): 1`, `react(preserve-manual-memoization): 1`, `react(refs): 1`).
  - Checkpoint 1: combined `node --test` (`28` files: `130/130 PASS`), `g3-e2e.mjs` (`G3_E2E: PASS` on retry 1, isolated ports `0` listening), `check-config.mjs` (`0` errors), `vite build` (`PASS` in `20.93s`), GitNexus `detect_changes(scope: "all")` (`2` changed symbols, `8` affected, `high`, `partial: false`, `truncated: false`).
- **Phase C (Gate G5 Tracked Audit & Scoped Cleanup):** **PASS** (Iteration `1/3`, commit `21fb59d` / `21fb59d105e800ae44eb559f033f6575debc99b7`):
  - Tracked `*.log` (`agy.log`, `firebase-debug.log`, `firestore-debug.log`): `0` tracked (`0` `git rm --cached`, already untracked/ignored).
  - Removed (`git rm --`): `1` file — `midterm_problems_dump.json` (`104,001 B`, SHA-256 `F142826409BF702A8C9013BB73CA72C30F177E5A136901024FFE22F238AFC42F`, `0` `git grep` hits; recovery: `git show b91313518b494e6c5bcd5b970d5dda459e28a96f:midterm_problems_dump.json`).
  - Held (`[KEEP / NEEDS OWNER DECISION]`, `103` files): `add-admin.mjs` (`A6` + contract ref), `test-auth.*`/`test-fs*` (`4` files, `env-guard.test.mjs`), `test_regex.js` (`PENDING_APPROVAL`, not in §4.1 bullet 2), `scratch/upload_quizzes_to_firestore.mjs` (`A6` + `env-guard.test.mjs` + inventory), `scratch/` offline core & data (`14` files with script/doc refs), and `82` remaining `scratch/*` files referenced by `docs/agents/reports/2026-11-09-inventory.json`.
  - Checkpoint 2: `dev-local-auth.test.mjs` (`8/8 PASS`), combined `node --test` (`130/130 PASS`), `test:offline` (`15/15 PASS`), `check-config.mjs` (`0` errors), `npm run lint` (`0` errors, `114` warnings), `vite build` (`PASS` in `12.41s`), GitNexus `detect_changes(scope: "all")` (`changed_files: 1`, `changed_count: 0`, `partial: false`, `truncated: false`).

## Scoped Cleanup, `.gitignore` Hardening & 6 Atomic Local Commits (2026-11-27)

- **Status:** **PASS** (Iteration `1/3`, Local-only — **NO `git push`**).
- **Approved Cleanup & `.gitignore`:**
  - Deleted strictly the 2 owner-approved files resolved under repo root: `tools/firebase/set-local-admin-claim.mjs` and `docs/agents/plans/2026-11-20-task1-authentication.md` (preserving `.local/seed-credentials.json`, `.local/dev-state/`, and tracked Gate G5 files in `scratch/`).
  - Updated `.gitignore` to add explicit `.local/`, `playwright-report/`, and `test-results/`, verified via `git check-ignore -v`.
- **Import-Order Adjustment:** Moved `src/components/AdminPanel.jsx` from Commit 2 (`24 -> 23` files) into Commit 3 (`21 -> 22` files) because it directly imports newly added `src/components/database/AdminPdfManager.jsx` (zero source code modified).
- **Atomic Code Commits (`feature/database-activation`, baseline `9d01f9c`):**
  - `0b32016` — `feat(env): update gitignore, fail-closed envGuard and staging config` (`10` files)
  - `dc10d33` — `fix(auth): harden sole-admin access policy, rules and worker API` (`23` files)
  - `01e9e22` — `feat(database): activate database lectures library, admin pdf lifecycle and local bootstrap` (`22` files)
  - `bbd435f` — `fix(pdf): align TextLayer, add delete/restore, fullscreen and responsive toolbar` (`12` files)
  - `cb2ddca` — `fix(notes): preserve focus/IME state and DIV line breaks during sync` (`6` files)
  - Commit 6 (`4` governance files: `AGENTS.md`, `AGENT-EXECUTION-CONTRACT.md`, `MASTER-EXECUTION-PLAN.md`, `phase-ledger.md`) committed cleanly right after `check-config.mjs`.
- **Post-Cleanup Verification (`PASS`; live Emulator/Playwright E2E `NOT RUN` — zero runtime code changed since prior verified run):**
  - `node --test tests/firebase/dev-local-auth.test.mjs`: `8/8 PASS` (`0` fail, `0` skipped)
  - Combined `node --test` (`28` files expanded): `130/130 PASS` (`0` fail, `0` skipped)
  - `npm run test:offline`: `15/15 PASS` (`0` fail, `0` skipped)
  - `npm run lint` (`oxlint`): `0` errors (`121` warnings across `128` files)
  - `VITE_APP_ENV=production npm run build`: `PASS` (`2416` modules, `5.65s`)
  - `node tools/agents/check-config.mjs`: `0` errors; dynamic source PDF SHA-256 check (`11/11`): `MISMATCHES=0`.

## Phase A (Contract Sync) + Phase B (Read-Only Git Working Tree Audit & Cleanup Plan) (2026-11-27)

- **Phase A Status:** **PASS** (Iteration `1/3`; Phase B blocked by Phase A: **No** — independent).
  - Synced `docs/agents/AGENT-EXECUTION-CONTRACT.md` for items `2.2.1`–`2.2.8` (`Missing`/`Ambiguous` clauses tightened/clarified without weakening safety boundaries, `A1`–`A7` taxonomy, or hardcoding environment constants/counts): Git read-only allowlist (`Section 7`), Deletion Safety Guard resolving under repo root + `git check-ignore` + protecting `.local/seed-credentials.json` (`Section 11 A5`), Managed Process Teardown reconciled dynamically against `firebase.json`/runtime configs (`Section 2`), fail-closed env guard + secret/raw-diff redaction (`Section 2`, `Section 11 A3`), Lean Skill Loading (`Section 8`), independent phases/Cut Line/Scoped Approval Gate/iteration cap (`Section 6`, `Section 10`), PowerShell glob/unique-count/repro/`NOT VERIFIED` rules (`Section 3`, `Section 5`), and dynamic source-corpus counting (`Section 2`).
  - Read-only contradiction check across `AGENTS.md`, `.agents/rules/`, and `docs/agents/MASTER-EXECUTION-PLAN.md` found zero direct safety conflicts (`MASTER-EXECUTION-PLAN.md` Session 1–5 historical scope remains superseded for newer bug-fix/maintenance tasks via task addendums).
  - Verified via `node tools/agents/check-config.mjs` (`0` errors).
- **Phase B Status:** **PASS** (Iteration `1/3`; strictly read-only — `0` files deleted, `0` Git writes).
  - Inventoried all `78` entries in `git status --porcelain -uall` (`43` `[ M]`, `35` `[??]`): `76` `[KEEP / COMMIT]` across 6 proposed atomic commit units, `0` `[ADD TO .gitignore]` inside `-uall` (proactive `.gitignore` gaps noted for `playwright-report/`, `test-results/`, explicit `.local/`), `1` `[DELETE CANDIDATE]` (`tools/firebase/set-local-admin-claim.mjs`, `0` static refs via `Select-String`, manual CLI/dynamic-ref caveat noted), and `1` `[NEEDS OWNER DECISION]` (`docs/agents/plans/2026-11-20-task1-authentication.md`). Pre-existing tracked Gate G5 candidates (`scratch/`, root scripts/dumps) remain tracked under Gate G5.
  - Hygiene & security scans: `0` CRITICAL secret findings (`5` checked literals confirmed as public Firebase Web client `apiKey`, dummy Turnstile test key, or local-only test passwords); `0` user-specific absolute paths in `src/` & `workers/`; `0` binaries `> 500 KB` in working tree; `package.json` `[ M]` (emulator-scoped dev scripts only), `package-lock.json` clean; `.local/` & `.local/dev-state/` verified ignored; `11` read-only source PDFs in `D:\FTU\3.1\DATABASE\Lectures` verified untouched (`11/11` SHA-256 unchanged).
  - Next gates required: `[G5 CLEANUP APPROVAL]` and `[GIT WRITE APPROVAL]`.

## Fix PDF `TextLayer` Alignment + `Delete Page` + Fullscreen Mode + Toolbar UX (2026-11-27)

- **Status:** **PASS** (Iteration `1/3`, Local-only).
- **Changes (within authorized scope):**
  - **P0 (`src/components/pdf/PdfPageCanvas.jsx`, `src/styles/pdf-workspace.css`):** Ported scoped `pdfjs-dist@6.5.438` `.textLayer` CSS rules onto `.zc-pdf-text-layer` (including `[data-main-rotation="90"|"180"|"270"]` and Emerald-Teal `::selection`), passed `--scale-factor`, `--user-unit`, `--total-scale-factor`, `--scale-round-x/y` CSS vars on `.zc-pdf-page-stage` and `.zc-pdf-text-layer`, omitted `.zc-pdf-text-layer` on blank pages, and cleared inline `width`/`height`/`data-main-rotation` before re-rendering.
  - **P1 (`src/components/pdf/PdfWorkspace.jsx`, `tests/pdf/phase3-workspace.test.mjs`):** Replaced `Hide Page`/`Hidden (N)` with `Add Page`, `Delete Page`, and conditional `Deleted (N)` (`N > 0` only, accessible `aria-haspopup="menu"`, `aria-expanded`, conditional `aria-controls`, `ArrowUp`/`ArrowDown`/`Home`/`End`/`Enter`/`Esc` focus management), unified session-only Undo/Redo stack (`{ annotations, pages, currentPage }`, including `Restore` actions), preserved `pageId` annotations across delete/restore (excluding hidden pages in `exportFlattenedPdf`), and extended `tests/pdf/phase3-workspace.test.mjs` (`pdfjs-dist` text extraction confirming hidden markers excluded).
  - **P2 (`src/components/pdf/PdfWorkspace.jsx`, `src/styles/pdf-workspace.css`):** Added Native `requestFullscreen()` + CSS fallback (`.is-fullscreen-fallback`, `position: fixed; inset: 0; width: 100dvw; height: 100dvh; z-index: 10050`) with `document.body.style.overflow` snapshot/restore, `fullscreenchange` sync, fit-scale recomputation, and single-dispatcher `Escape` precedence (`window` `handleKeyDown` using refs).
  - **P3 (`src/components/pdf/PdfToolbar.jsx`, `src/components/pdf/PdfAnnotationLayer.jsx`, `src/components/pdf/PdfWorkspace.jsx`, `src/styles/pdf-workspace.css`):** Reorganized two-row toolbar (`role="separator"`, clickable zoom `% -> 100%`, conditional inline color/pen-width controls, prominent primary `Export PDF`, top-level popover slot, and mobile `overflow-x: auto` with `Export PDF` in initial `390px` viewport).
- **Verification:**
  - Playwright E2E (`db-lecture-01`, `113%`/`100%`/`Rotate 90°`, `daylight`/`midnight`/`oceanic` × `1440x900`/`820x1180`/`390x844`): **PASS** (P0 `centerDeltaPx` improved from `-20.17px` / `-9.76px` pre-edit to `-1.27px` at `113%` p1, `-0.09px` at `113%` p2, `-0.31px` at `100%` p1, `-0.30px` at `100%` p2, `+1.80px` at `Rotate 90°` p2, `-1.20px` in fallback fullscreen p2; P1 reload + 46p export + keyboard restore + Gray 47p isolation PASS; P2 Native + Fallback Fullscreen + `Esc` 1/2/3 + `overflow='auto'` restore PASS; P3 `0` horizontal overflow, `0` clipped buttons, `9` PNG screenshots, `0` `pageErrors`, `Type B = 0`).
  - `tests/firebase/dev-local-auth.test.mjs`: **8/8 PASS**; `dev-local-auth.mjs --verify` (`8788/4175`): **PASS** (`0` port leaks); Combined `node --test`: **130/130 PASS**; `tests/pdf/g3-e2e.mjs`: **PASS**; `npm run test:offline`: **15/15 PASS**; `tests/firebase/*.test.mjs`: **22/22 PASS** (emulator state + `11/11` PDFs restored afterward); `node tools/agents/check-config.mjs`: **0 errors**; `npm run lint`: **0 errors** (`121` warnings); `VITE_APP_ENV=production npm run build`: **PASS**; `impeccable detect`: `0` primary / `37` advisory findings; GitNexus `detect_changes(scope: "all")`: `282` changed symbols, `105` affected processes, `43` files, `partial: false`, `truncated: false`; `11/11` source PDF SHA-256 unchanged.
- **Not Verified / Out of Scope:** Real OS browser fullscreen gestures & non-headless trackpad/touch; unrun themes `blush`, `carbon`, `amber`; cross-tab live merge sync (existing `BroadcastChannel` conflict banner only); `dev:local-auth` startup check not re-invoked directly (pre-existing stack on `9099, 8080, 8787, 5173` reused & restored).

## Fix `dev:local-auth` Auto-Bootstrap `409 Conflict` & Vite Startup Timeout (2026-11-27)

- **Status:** **PASS** (Iteration `1/3`, Local-only).
- **Root Causes Fixed:**
  1. `tools/import-local-database-lectures.mjs` queried raw Firestore Emulator REST (`database_lectures`), missed split-brain state where Wrangler `.local/dev-state/wrangler` persisted R2 objects (`pdfs/v1/database-lectures/...`) while `.local/dev-state/emulator` had `0` `database_lectures` docs, and retried deterministic `operationId` triggering `workers/images/src/pdfs.js` `If-None-Match: *` `409 Conflict`. Replaced existence lookup with authenticated `adminApi.listPdfMetadata()` (`GET /v1/pdfs?metadata=1`) and exported `reconcileSingleLecture` (handling split-brain `409` retry with fresh `operationId` when `getPdfMetadata` returns `404`, metadata publish repair, and missing-R2 `replacePdf`), keeping `workers/images/src/pdfs.js` unchanged.
  2. `tools/dev-local-auth.mjs` spawned `npx vite --host 127.0.0.1` via `shell: true` with hardcoded `35000ms` timeout and HTTP-only `5173` check. Switched to direct `node_modules/vite/bin/vite.js` spawn with `--host` (dual-stack `127.0.0.1` + `localhost`) `--mode local-emulator`, raised timeout to `90000ms` (`LOCAL_VITE_TIMEOUT_MS`), added fast-fail TCP `checkPortAvailable` / `assertPortAvailable` (`127.0.0.1` + `::1`), and exported Emulator state immediately after Stage 2B uploads/updates plus safe `shouldExportEmulators` shutdown sync.
- **Verification:** `dev-local-auth.test.mjs`: `8/8 PASS`; Warm Restart on `.local/dev-state`: `uploaded: 0, skipped: 11, failed: 0, verified: 11` (`0` 409s, `11/11` source PDFs including `9/9` original + `Lecture 10` & `Lecture 11`, Playwright `Blue` `11/11` + `Admin` `11/11` + `db-lecture-01` `<canvas>` Worker `200`, `localhost:5173` `200`, `pageErrors=0`, `workerHttpErrors=0`, `Type B=0`; `1` pre-existing unrelated `Notes` Firestore Emulator `409 ALREADY_EXISTS` log noted on warm run, `0` on second restart); Guarded Cold Start (only `.local/dev-state` removed, `.local/seed-credentials.json` preserved): `uploaded: 11, skipped: 0, failed: 0` -> Second Restart: `uploaded: 0, skipped: 11, failed: 0`; `dev-local-auth.mjs --verify`: `PASS`; `node --test` suites: `130/130 PASS`; `g3-e2e.mjs`: `PASS`; `test:offline`: `15/15 PASS`; `tools/firebase/run.mjs`: `22/22 PASS`; `check-config.mjs`: `0` errors; `oxlint`: `0` errors (`115` warnings); `VITE_APP_ENV=production npm run build`: `exit 0`; `9/9` original source PDF SHA-256 unchanged; all managed ports (`9099, 8080, 8787, 5173, 8788, 4175`) freed (`0` listening).

## Notes Editor (Phase A) + PDF Workspace Fixes (Phase B1) & New Tools (Phase B2) (2026-11-27)

- **Phase A (`PASS`, Iteration `1/3`):** Added `'DIV'` to `ALLOWED_TAGS` in `src/utils/notesStorage.js` so `contentEditable` line breaks (`<br>`, `<p>`, `<div>`) survive sanitization/autosave, and guarded `editor.innerHTML` hydration in `src/pages/Notes.jsx` against active focus (`document.activeElement === editor`) and IME composition (`onCompositionStart`/`onCompositionEnd`). TDD failing reproduction (`REPRO_EXIT: 1`, caret jumped `162/175`) -> passing (`tests/regression/notes-editor.test.mjs`: `1/1 PASS`; Playwright 7-line + IME + `Synced` + reload: `caretOffsetFromStart=208/208`, `lines=7/7`). Physical Telex/VNI keyboard IME remains `NOT VERIFIED` (manual check).
- **Phase B1 (`PASS`, Iteration `1/3`):** Fixed Eraser PDF-space hit-testing, 100% English PDF Workspace UI, sliding-window virtualization (`visible ± 2`, max `<= 7` live `<canvas>` elements, solid `#ffffff` fill, `data-render-state="rendered"`), HiDPI clamping (`DPR <= 2.5`, `area <= 8,000,000` px in `src/utils/pdf/pdfConfig.js`), `TextLayer` pointer pass-through in `Select` mode, removed Export/Import JSON UI from `PdfWorkspace.jsx` (retaining `pdfWorkspaceDb.js` helpers/legacy compatibility), and compact sticky-note pin (`28x28px`) + popover (`240px` width).
- **Phase B2 (`PASS`, Iteration `1/3`):** Bumped IndexedDB schema to v3 (`src/utils/pdf/pdfWorkspaceDb.js`, non-destructive `pageId`/`pages` migration), added Free-Text annotation tool (`type: 'text'`) with local `@fontsource/noto-sans` + `@pdf-lib/fontkit` flattening, and per-user `Add Blank Page` / `Hide Page` (last-page disabled guard `"Cannot hide the last remaining page"`) / `Hidden` restore popover (`src/components/pdf/PdfWorkspace.jsx`, `src/utils/pdf/pdfExport.js`). Verified on real `db-lecture-01` (47p) & `db-lecture-02` (65p) with `orig-10` annotation `pageId` stability after hiding `orig-5`, `47`-page flattened export, `Gray` user isolation (`47` pages untouched), `9/9` R2 + `9/9` source SHA-256 unchanged, and scoped `Impeccable` check (`daylight`, `midnight`, `oceanic` x `390x844`, `820x1180`, `0` overflow; `blush`, `carbon`, `amber` unrun).

## Phase A (`dev:local-auth` Persistence & 9-PDF Auto-Bootstrap) + Phase B (B2.1 & B2.2 Closure) (2026-11-26)

- **Phase A (`PASS`, Iteration `2/3`):** Consolidated Emulator (`--import` / `--export-on-exit` under `.local/dev-state/emulator`) and Wrangler R2 (`--persist-to` under `.local/dev-state/wrangler`) under git-ignored `.local/dev-state`, extended `assertLocalSeedSafe` + `assertVerifiedPersistPath` in `tools/dev-local-auth.mjs`, and exported `bootstrapLocalDatabaseLectures` + `waitForBootstrapDependencies` in `tools/import-local-database-lectures.mjs`. Verified Cold Start (`uploaded: 9, verified: 9`), Restart Persistence (`uploaded: 0, skipped: 9, verified: 9`, `4` unique Auth accounts), Missing Source fallback (`warningLogged: true`, `9/9` preserved), Readiness timeout (`300ms` expiry error), and clean-stop PID/port (`9099`/`8080`/`8787`/`5173`) teardown (`Emulator UI` disabled in `firebase.json`).
- **Phase B — B2.1 (`PASS`, Iteration `1/3`):** Enforced required `expectedUpdateTime` (strict RFC3339 UTC string, opaque comparison + Firestore `currentDocument.updateTime` precondition in `acquirePdfLock`) on `PUT /v1/pdfs/:lectureId` (`workers/images/src/pdfs.js`, `workers/images/src/metadata.js`, `workers/images/src/index.js`), added admin-only `GET /v1/pdfs?metadata=1` and `GET /v1/pdfs/:lectureId?metadata=1` (checked after `isSoleAdmin`), and aligned `src/utils/pdfService.js` + `src/components/database/AdminPdfManager.jsx`. Verified via unit/concurrency/lock tests (`tests/pdf/*.test.mjs`: `65/65 PASS`) and 2-context Admin Playwright E2E on `db-lecture-01` (`Context B`: `200`, `Context A` stale: `409` `STALE_UPDATE_TIME`, `Context B` data preserved, `db-lecture-01` restored, `9/9` R2 + `9/9` source SHA-256 unchanged, `0` page errors, `Type B = 0`). Known limitation: Firestore Emulator only; live Firestore pending Staging gate.
- **Phase B — B2.2 (`PASS`, Iteration `1/3`):** Verified existing `POST /v1/pdfs/:lectureId/reconcile` (`workers/images/src/pdfs.js:208-237`) deleted only scoped orphan `__b2-orphan-test/orphan-sample.pdf` and preserved `9/9` active `db-lecture-*` R2 SHA-256 hashes and `9/9` source PDFs in `D:\FTU\3.1\DATABASE\Lectures`.

## Active Gap Register (2026-11-26)

| ID | Scope | Status | Gate / Notes |
|---|---|---|---|
| **B1** | Artifact Audit & Gate-Bound Disposition (`verify-all-objectives-e2e.mjs`, `output.txt`, prior-run artifacts) | `PASS` (B1a/B1b session artifacts) / `BLOCKED` (pre-existing `scratch/` G5-pending) | `verify-all-objectives-e2e.mjs` & `output.txt` live outside repo; `scratch/verify_*.cjs` kept untouched pending G5 |
| **B2** | Real Imported PDF Text-Layer Search & Scoped Admin Lifecycle (`db-lecture-01`..`db-lecture-09`) + 2-context concurrency + Cold Restore | `PASS` | Restore Rehearsal `PASS` (`immutableMatch: true`); text-layer `9/9` (`db-lecture-05` `"Foreign"`, `db-lecture-01` `"trong"`); Cold Restore `9/9` R2 + `9/9` source SHA-256 `PASS` |
| **B3** | UI/UX Runtime Verification via Playwright (6 themes x 2 viewports `390x844`, `820x1180` x 4 modified views, ARIA + `getBoundingClientRect()`, `200%` zoom) | `PASS` | Fixed `.zc-notes-floating-trigger` mobile `42px->44px` (Iter 1); `12/12` matrix + `200%` zoom `0` overflow, `0` clipped menus, `0` unjustified findings |
| **B4** | Remaining Auth & Routing Browser E2E (Gray registration, runtime `bypassGrayCode`, Programming Lectures `Mid-term` + `Final-term` zero-regression) | `PASS` | `bypassGrayCode` grants Gray only, never overrides Red; `15` Jupyter labs + `Topic 1` Mid-term verified; `0` leftover B4 accounts after restore |
| **B5** | Data Honesty Classification (`Database Cheatsheet`, `Database Tests`, `Database Learning`) | `CONTENT PENDING` | Separated from unprovided domain datasets |

## Local Remediation — Auth Access, Database Completion & Term-Independent Lectures (PASS, 2026-11-26)

Status: **PASS** (Local & Isolated Emulator/Worker/Browser E2E PASS; Staging/Production live runtime & real Turnstile CDN remain `NOT VERIFIED`; zero commits, pushes, deploys, or G5 cleanup).

Root Causes Fixed:
- **Auth technical failures misclassified as Red Code:** `src/context/AuthContext.jsx` caught Firestore read errors in `syncUserState` and `checkEmailStatus` as `role: 'Unauthorized', colorCode: 'Red'` (and `src/components/GlobalHeader.jsx` defaulted falsy `colorCode` to `'Red'`). Updated `AuthContext.jsx` to emit `role: 'Unavailable', colorCode: null, authorizationStatus: 'AUTHORIZATION_UNAVAILABLE'` (and `Unverified` / `VERIFICATION_UNAVAILABLE` on pre-auth fallback errors), updated `GlobalHeader.jsx` to display `Status: Unavailable`, updated `src/components/ProtectedRoute.jsx` to fail-closed on missing/unavailable access, updated `src/pages/Unauthorized.jsx` to distinguish `Status: Unavailable` (with `Retry Verification`) from `Status: Red Code` and `Status: Invalid Grant`, and aligned `firestore.rules` `member()` bypass field from `bypassBlueCode` to `bypassGrayCode`.
- **Database Scaffold & Term-coupled Lectures:** `src/utils/termRouting.js` marked Database as `SCAFFOLD` and placed `lectures` under `database:mid:lectures` and `database:final:lectures`; `src/pages/Dashboard.jsx` passed `term={currentTerm === 'final' ? 'final-term' : 'mid-term'}` to `<DatabaseLecturesView />` and keyed the workspace by `currentTerm`, hiding/remounting the 9 real lectures (`mid-term` metadata) whenever `final-term` was selected. Added shared `database:lectures` destination (`/?course=database&tool=lectures`), removed `term` filtering from `Dashboard.jsx` / `DatabaseLecturesView.jsx` (`term = null`) and `GlobalHeader.jsx` (`handleTermSwitch` preserves `Database -> Lectures` and open PDF), defaulted Home → Database entry to `lectures`, indexed `Database / Lectures` once in `src/context/TermContext.jsx`, and replaced `.gitkeep` scaffold text in `Dashboard.jsx` with honest unavailable-content copy for Cheatsheet/Tests/Learning (keeping `Tests` and `Learning` Term-dependent).

Verification (after edits):
- Unit/integration/PDF/auth/env-guard suites: **126/126 PASS** (`0` fail, `0` skipped); `npm run test:offline`: **15/15 PASS**; `node tools/firebase/run.mjs`: **20/20 PASS**.
- `node tools/dev-local-auth.mjs --verify`: **PASS** (`Type B = 0`); `node tests/firebase/sole-admin-e2e.mjs`: **PASS** (`Type B = 0`); `node tests/pdf/g3-e2e.mjs`: **PASS** (`Type B = 0`).
- Full objectives Playwright E2E (`verify-all-objectives-e2e.mjs` with all 9 real PDFs from `D:\FTU\3.1\DATABASE\Lectures`): **PASS** (Sole Admin `Green`, `blue1@ftu.edu.vn` `Blue`, `blue.emailonly@ftu.edu.vn` `Blue`, `gray@gmail.com` `Gray`, `red@gmail.com` & unlisted `Red`, Anonymous redirect, Firestore outage → `Status: Unavailable` + Retry recovery, Scenarios A & B Term-independent Lectures, real PDF Workspace annotation + reload persistence + User A/B isolation + flattened export `1,172,736 B`, source PDFs `9/9` untouched, `0` page errors, `Type B = 0`).
- `npm run lint`: **0 errors** (`114` warnings); `VITE_APP_ENV=production npm run build`: **PASS**; `node tools/agents/check-config.mjs`: **0 errors**; `impeccable detect`: `0` primary findings.

## Gate G5 — Pre-Cleanup Audit & Owner Approval Plan (Review PASS / Execution NOT STARTED, 2026-11-24)

Status: **G5 Pre-cleanup Review: PASS** | **G5 Cleanup Execution: NOT STARTED** | **Owner Approval: PENDING** (zero files deleted, moved, merged, or refactored; all `59` working-tree lines preserved).

Audit Summary (Reused G4 Inventory + Targeted Verification):
- **Branch / HEAD:** `feature/database-activation` @ `9d01f9c56714ceca55da6e2838691f5d15fb0a33`.
- **GitNexus Evidence (Indexed Commit vs Dirty Tree):** `zero_coder` graph was indexed `2026-11-20T09:30:23.964Z` at commit `9d01f9c5` (`295` files, `4108` nodes, `11767` edges, `290` processes) and does NOT include post-`9d01f9c5` dirty/untracked G0–G4 working-tree files (`NOT VERIFIED` by graph alone; paired with `git grep`/source scan). Targeted graph checks: `scratch/dashboard_old.jsx:Dashboard` (`impactedCount: 0, risk: UNKNOWN`), `scratch/clean_problems.js:problems` (`impactedCount: 0, risk: UNKNOWN`), `add-admin.mjs` (`incoming: {}`, `outgoing: src/utils/accessPolicy.js`). Untracked logs/dumps/non-JS artifacts are `NOT VERIFIED` in GitNexus and verified `0` runtime/test references via source scan.
- **Protected `test:offline` Chain:** `package.json:13` (`npm run test:offline`) executes `scratch/run_offline_tests.cjs` -> preloads `scratch/offline_guard.cjs` -> runs `scratch/test_latexHelper.cjs`, `scratch/test_render.cjs`, `scratch/test_unified.cjs`, `scratch/test_markdown_offline.cjs` (`6` files = `KEEP`).
- **Protected `env-guard` Allowlist:** `tests/regression/env-guard.test.mjs:443-447` lists `scratch/upload_quizzes_to_firestore.mjs`, `test-auth.js`, `test-auth.mjs`, `test-fs.mjs`, `test-fs-write.mjs`.
- **Lint Accounting (`oxlint --format json`, `0` errors):** Total **`114`** warnings = **Behavioral: `73`** (`39` `react(set-state-in-effect)`, `22` `react(only-export-components)`, `7` `react-hooks(exhaustive-deps)`, `2` `react(purity)`, `1` `eslint(no-control-regex)`, `1` `react(preserve-manual-memoization)`, `1` `react(refs)`) + **Low-risk: `41`** (`25` `eslint(no-unused-vars)`, `16` `eslint(no-useless-escape)`).
- **Standardized Classification (`107` inventoried files; `Owner Decision` tracked separately):**
  - `KEEP`: `8` files (`6` `scratch/` `test:offline` core [`Owner Decision: APPROVED_DEFAULT`], plus `add-admin.mjs` and `scratch/upload_quizzes_to_firestore.mjs` [`Owner Decision: PENDING_APPROVAL`, excluded from all deletion batches]), plus `4` Vite `INEFFECTIVE_DYNAMIC_IMPORT` sites and `73` behavioral lint warnings.
  - `DELETE` (`Owner Decision: PENDING_APPROVAL`): `99` files split into functional sub-batches (`Batch 1`: `5` root logs/dumps/regex; `Batch 2`: `4` root Firebase scripts + allowlist cleanup; `Batch 3A`: `scratch/dashboard_old.jsx` [`1`]; `Batch 3B`: scratch quiz/problem migration & audit scripts [`35`]; `Batch 3C`: scratch mock/hint update & cache scan scripts [`14`]; `Batch 3D`: scratch AI/KaTeX/CSS/UI/Python one-off test scripts [`31`]; `Batch 3E`: scratch static `.txt`/`.json`/`.png` artifacts [`9`]).
  - `REFACTOR` (`Owner Decision: PENDING_APPROVAL`, optional `Batch 4`): `41` low-risk lint warnings (`25` `no-unused-vars`, `16` `no-useless-escape`).
- **Batch-Scoped Rollback Policy:** Before executing any approved batch, capture exact per-batch file snapshots and `git diff` for only that batch's file list; never run broad `git checkout -- scratch/` or `git checkout -- src/` that could overwrite the `59` existing working-tree entries.

## Gate G4 — Scope Reconciliation & Read-Only Inventory (2026-11-24)

Status: **PASS (Preflight & Inventory Only — No Cleanup Execution)**; repository-wide cleanup/reorganization is strictly held for **G5** per owner decision.

Scope Reconciliation:
- `MASTER-EXECUTION-PLAN.md` Session 4 defines `Project cleanup and reorganization`, whereas the active Gate sequence (`G0 -> G1 [Phase 0C] -> G2 [Task 1] -> G3 [Task 2] -> G4 -> G5 -> G6`) places **G4** before **G5**. Per the authoritative owner decision, **repository-wide cleanup/reorganization is executed only in G5**; pre-G5 gates may only clean temporary artifacts created by the session itself.
- **G4 Scope:** Read-only discovery, inventory, GitNexus impact reference preservation, and preparation/planning only. Zero deletions, moves, `scratch/` cleanup, root script/log removal, or lint/dynamic-import refactors were executed in G4.

Preserved Read-Only Inventory (deferred to G5):
- `scratch/` (`97` files, including `scratch/run_offline_tests.cjs` referenced by `package.json:13`, `scratch/upload_quizzes_to_firestore.mjs` in `tests/regression/env-guard.test.mjs:443`, and `scratch/dashboard_old.jsx`).
- Root ad-hoc scripts/dumps/logs (`add-admin.mjs`, `test-auth.js`, `test-auth.mjs`, `test-fs-write.mjs`, `test-fs.mjs`, `test_regex.js`, `midterm_problems_dump.json`, `agy.log`, `firebase-debug.log`, `firestore-debug.log`).
- `npm run lint` (`114` warnings, `0` errors), Vite `build` (`4` `INEFFECTIVE_DYNAMIC_IMPORT` warnings), and GitNexus `detect_changes(scope: "all")` baseline (`26` changed files, `40` affected, `risk_level: critical` driven by G0–G3 working tree).

## Gate G3 — Task 2: Database PDF Editor + PDF Workspace (Acceptance Verified PASS, 2026-11-24)

Status: **PASS** (Local & Isolated Emulator/Worker Browser E2E PASS + Independent G3 Acceptance Verification PASS; live Staging/Production deployment & `20 MiB` Cloudflare Worker isolate memory benchmark remain `NOT VERIFIED`).

Audit Findings & Fixes Implemented:
- **Admin lifecycle & metadata transition (`PUT /v1/pdfs/:lectureId` JSON):** Extracted `validatePdfMetadataFields` in `workers/images/src/pdfs.js`, added transactional `commitPdfMetadata` in `workers/images/src/metadata.js`, and added `updatePdfMetadata` in `src/utils/pdfService.js` so `draft <-> published <-> archived` and metadata edits never re-upload binary bytes or increment binary `version`.
- **Orphan R2 reconciliation (`POST /v1/pdfs/:lectureId/reconcile`):** Added Sole Admin reconciliation endpoint in `workers/images/src/pdfs.js` (never deleting active `locked.r2Key`, while scrubbing `locked.r2Key` from `orphanR2Keys` if ever self-referenced), lock-aware `clearPdfOrphans(..., { releaseLockToken })` in `workers/images/src/metadata.js`, and `reconcilePdf` in `src/utils/pdfService.js`.
- **Download integrity & version header:** Added `X-PDF-Version` in `workers/images/src/pdfs.js` and `Access-Control-Expose-Headers` in `workers/images/src/index.js`; `pdfService.downloadPdf` always computes actual SHA-256 over downloaded bytes and exposes `reportedVersion`, and `DatabaseLecturesView.jsx` rejects both `sha256` and `reportedVersion` mismatches against Firestore metadata.
- **Scoped UI / Impeccable audit & fixes:** Added Publish/Unpublish, Archive, inline Edit metadata, Reconcile Orphans buttons, accessible `aria-label` attributes, and theme tokens in `src/components/database/AdminPdfManager.jsx`; added `touch-action: none` (`.zc-pdf-ann-layer.interactive-draw`) plus `onLostPointerCapture`/`onBlur` cleanup in `src/components/pdf/PdfAnnotationLayer.jsx` and `src/styles/pdf-workspace.css`. Untouched `firestore.rules`, Programming Lectures, Notes, and Pyodide flows.

Verification (Local / Isolated Emulator & Worker):
- Extracted shared `createPdfWorkerFixture` from `tests/pdf/worker-pdfs.test.mjs` into `tests/pdf/pdf-worker-fixture.mjs` and updated `tests/pdf/worker-compensation.test.mjs` and `tests/pdf/g3-admin-lifecycle.test.mjs` imports to eliminate duplicate top-level test execution.
- `node --test tests/pdf/*.test.mjs`: **63 unique / 63 executed PASS** (`0` fail, `0` skipped, `0` duplicates).
- `node --test tests/regression/env-guard.test.mjs tests/images/*.test.mjs tests/pdf/*.test.mjs tests/migration/*.test.mjs tests/regression/phase5-regression.test.mjs tests/integration/phase3-app.test.mjs`: **122 unique / 122 executed PASS** (`0` fail, `0` skipped, `0` duplicates).
- `npm run test:offline`: **15 unique / 15 executed PASS** (`0` fail, `0` skipped, `0` duplicates).
- `node tests/pdf/g3-e2e.mjs` (isolated Auth `19099`, Firestore `18080`, Worker bridge `18787`, Vite `4177` -> freed): **PASS** (`TC-09` & `TC-10` rules verified; Admin + User + Workspace + 6 themes + `390x844` mobile + Programming intact; `Type A=1821`, **`Type B=0`**, `Type C=2`).
- `impeccable detect --json` on modified UI targets: exit `0` (`0` primary findings).
- `npm run lint`: **0 errors**, `114` warnings (`126` files); `VITE_APP_ENV=production npm run build`: **PASS** (`5.34s`); `node tools/agents/check-config.mjs`: **0 errors** (`37` markdown files, `107` links, `12` skills).
- **GitNexus Risk Provenance:** `detect_changes(scope: "all")` `critical` (`26` files, `40` affected) reflects `21` pre-existing G0–G2 dirty files (`34` flows); G3 touches `6` tracked + `2` untracked source files (`6` scoped flows) with backwards-compatible props/exports verified by direct caller search.

## Gate G2 — Task 1: Authentication / Access Code & Sole Admin Audit (Finalized PASS, 2026-11-24)

Status: **PASS** (Local & Isolated Emulator verification PASS; explicit `NOT VERIFIED` boundaries preserved below).

Scope & Root Causes Fixed:
- Resolved the 5 pre-existing Task 1 failures carried at the end of G1 (`115/120` end-of-G1 → `122/122 PASS` after G2 across `tests/images/*.test.mjs`, `tests/integration/phase3-app.test.mjs`, `tests/migration/phase4-migration.test.mjs`, `tests/regression/*.test.mjs`, and `tests/pdf/*.test.mjs`): `git diff` provenance confirmed `src/utils/accessPolicy.js` had been hardened prior to G0 (`INVALID_GRANT` for rogue `admin: true` or non-admin `Green`, explicit `adminClaimVerified`/`authorizationStatus` on Sole Admin, canonical `bypassGrayCode`); updated `phase3-app.test.mjs:104,:183`, `phase2-auth-hardening.test.mjs:15,:34`, and `phase8-access-migration-audit.test.mjs:21,:54` to match these stricter fail-closed assertions.
- Replicated Worker HTTP `400` in browser and Worker traces (`bad..email@example.com`, malformed JSON, non-JSON `Content-Type`) and verified distinct `400`/`403`/`404`/`409`/`503` UI classification (`Access Code: Unverified`, never fake grants or `Red`).
- Added deterministic offline local Turnstile stub across `src/pages/Auth.jsx` (`envConfig.useEmulator`), `workers/images/src/index.js`, `workers/images/wrangler.local.jsonc`, and `vite.config.js` (`TURNSTILE_SITEVERIFY_URL=local-stub`) covering success (`200`), rejection (`403`), replay (`403`), and timeout/unavailable (`503`) with `0` requests to `challenges.cloudflare.com`.
- Strengthened stale-session guards in `src/context/AuthContext.jsx` (`syncSeqRef.current += 1` in `login`, `register`, and `logout`) and `src/pages/Auth.jsx` (`if (reqSeq !== lookupSeqRef.current) return;` before resetting `turnstileToken`).
- Sole Admin / Access Audit (Local): compared immutable historical Production backup (`prod-auth-access-remediation-backup.json`: `17` Auth accounts, `1` Sole Admin `y2um...j4i2`, `9` post-remediation `user_access` [`6` Blue, `3` Gray], `7` deleted unsubstantiated) against Local Emulator (`demo-zerocoder-r2`) dry-run (`planUserAccessRepair`: `totalAccounts: 11`, `plannedWrites: 2` `CONFIRMED_BLUE` `create_user_access`, `0` writes executed); live Production/Staging reconciliation remains `chưa đối chiếu được`.
- Sole Admin Isolated Browser E2E & UI Clarity Fix (`tests/firebase/sole-admin-e2e.mjs`, `src/components/GlobalHeader.jsx:925`): discovered `.zc-command-header .header-btn-label` has `display: none` in CSS so `"Admin Claim Missing"` was hidden visually while header only showed `Code: Green`; updated `statusLabel` to `Code: Green (Admin Unverified)` when `authorizationStatus === 'ADMIN_CLAIM_MISSING'`. Verified both branches in Chrome against isolated Emulators (`19099`/`18080`, Vite `4176`) without altering shared Emulator state (`9099`/`8080`):
  - **Missing `admin: true` claim:** JWT `admin !== true`, `authorizationStatus === 'ADMIN_CLAIM_MISSING'`, `role === 'User'`, header displays `Code: Green (Admin Unverified)` (`textContent` includes `Admin Claim Missing`), `0` Admin buttons, `0` Admin dialogs.
  - **Valid `admin: true` claim:** JWT `sub === SOLE_ADMIN_UID` & `admin === true`, `authorizationStatus === 'AUTHORIZED'`, `role === 'Admin'`, header displays `Code: Green` (no unverified warning), `Admin Dashboard` button (`count === 1`) opens `AdminPanel` dialog (`0` page errors), persists across `page.reload()`, signs out cleanly.

Verification (Local / Offline):
- `node --test tests/images/*.test.mjs tests/integration/phase3-app.test.mjs tests/migration/phase4-migration.test.mjs tests/regression/*.test.mjs tests/pdf/*.test.mjs`: **122/122 PASS**.
- `node tests/regression/env-guard.test.mjs`: **20/20 PASS**; `npm run test:offline`: **15/15 PASS**; `node --test --test-concurrency=1 tests/firebase/*.test.mjs`: **14/14 PASS**.
- `node tests/firebase/localhost-auth-e2e.mjs`: **PASS**; `LOCAL_WORKER_PORT=8788 LOCAL_VITE_PORT=4175 node tools/dev-local-auth.mjs --verify`: **PASS** (`Type A=182, Type B=0, Type C=2`); `node tests/firebase/sole-admin-e2e.mjs`: **PASS** (`Type A=407, Type B=0, Type C=2`, isolated ports `4176`/`18080`/`19099` freed).
- `npm run lint`: **0 errors**, `114 warnings` (`123` files, matches baseline); `VITE_APP_ENV=production npm run build`: **PASS** (`18.68s`); `node tools/agents/check-config.mjs`: **0 errors**.

Explicit `NOT VERIFIED` Limits (not promoted to PASS):
- Historical pre-Session-1 HTTP 400 incident root cause (`NOT VERIFIED` — original request/response logs unavailable).
- Real Cloudflare Turnstile CDN (`challenges.cloudflare.com`) integration (`NOT VERIFIED` — forbidden in Local/Offline mode).
- Live Staging and Production runtime / Sole Admin state (`NOT VERIFIED` — Local-only boundary).

## Gate G1 — Phase 0C: Environment Guard (2026-11-23)

Status: **PASS** (Local-only Environment Guard hardened and verified; 5 pre-existing Task 1 `resolveAccess` test mismatches in `phase3-app.test.mjs`, `phase2-auth-hardening.test.mjs`, and `phase8-access-migration-audit.test.mjs` carried forward to Gate G2 with 0 G1 regressions).

Scope: Added `### Phase 0C — Environment Guard (Gate G1)` to `MASTER-EXECUTION-PLAN.md`, hardened `src/config/envGuard.js`, `src/config/firebase.js`, `src/components/EnvironmentBanner.jsx` (Vanilla CSS + ARIA), `src/utils/imageService.js`, `src/utils/pdfService.js`, `src/context/AuthContext.jsx`, `vite.config.js`, `package.json`, `.env.staging.local.example`, `tools/dev-local-auth.mjs`, `tests/firebase/localhost-auth-e2e.mjs`, `tests/regression/env-guard.test.mjs`, and `tests/regression/auth-flow-red-green.test.mjs`.

Verification (Local / Offline):
- `node tests/regression/env-guard.test.mjs`: **20/20 PASS** (includes missing/invalid `VITE_APP_ENV`, anti-bypass URLs/hostnames/ports/IPv6/case/trailing dots, `production + DEV=true`, `assertValidBuildEnv`, init-order `getApps().length === 0`, repo-wide static check).
- Mutation check on `isLoopbackHostname`: **MUTANT_EXIT=1 → RESTORE_EXIT=0** (`20/20 PASS`).
- `npm run test:offline`: **15/15 PASS**.
- G1 regression/unit/worker suites (`auth-flow-red-green`, `auth-bypass-graycode`, `phase5-regression`, `tests/images/*.test.mjs`, `tests/migration/phase4-migration.test.mjs`, `tests/pdf/worker-*.test.mjs`): **PASS** (0 failures after updating coupled `VITE_LOCAL_PREAUTH_URL` static check).
- `node --test --test-concurrency=1 tests/firebase/*.test.mjs`: **14/14 PASS** against running Local Emulators (`127.0.0.1:8080`, `9099`).
- Build gate: `npm run build` fails cleanly when `VITE_APP_ENV` unset (`exit 1`) and when `VITE_USE_FIREBASE_EMULATOR=false` is defined (`exit 1`); **PASS** (`exit 0`) with `VITE_APP_ENV=production` and emulator var unset.
- `npm run lint`: **0 errors**, `114 warnings` (matches baseline `114`).
- `node tools/agents/check-config.mjs`: **0 errors**; `git check-ignore -v .env.staging.local`: `.gitignore:13:*.local`.
- Playwright Local E2E (`http://127.0.0.1:5175/auth`, `--mode local-emulator`): **PASS** (`PW_EXIT=0`, Type A = `116`, Type B = `0`, Type C = `2` static assets explicitly aborted, `PAGE_ERRORS: []`, ports `5173`/`5175` FREE).

## Gate G0 — Continuation Session Init & Phase 0B Gate Verification (2026-11-23)

Status: **PASS** (Phase 0B structural configuration check PASS with `0 errors`; historical Phase 0B host interactive smoke tests remain BLOCKED per checkpoint `763f0c1`).

Baseline & environment verified before G1 edits:
- **Branch / HEAD:** `feature/database-activation` @ `9d01f9c56714ceca55da6e2838691f5d15fb0a33` (`21` dirty tracked files, `27` untracked files preserved untouched; snapshot saved outside repo).
- **Phase 0B verifier:** `node tools/agents/check-config.mjs` → `37` Markdown files, `107` local links, `12` skill entries, `0 errors`.
- **Ports:** `5173` FREE; `5174`, `8080`, `8787`, `9099` occupied by pre-running `npm run dev:local-auth` (`demo-zerocoder-r2`).
- **GitNexus:** `zero_coder` bound to `D:\PROJECT\ZEROCODER` (`lastCommit: 9d01f9c`, 0 commits behind HEAD); `detect_changes(scope: "all")`: `21` files, `181` symbols, `27` processes, `risk_level: "critical"`, no `partial`/`truncated`.
- **Baseline Lint:** `npm run lint` → `0 errors`, `114 warnings` (`122` files).

## Task 1 — Authentication / Access Code HTTP 400 Final Acceptance Audit (2026-11-23)

Status: **PASS WITH LIMITATION (Local verification PASS; original pre-Session-1 HTTP 400 request evidence not recoverable)**.

Scope: Local-only final acceptance audit of Task 1 (`src/context/AuthContext.jsx`, `src/pages/Auth.jsx`, `workers/images/src/index.js`, `tools/dev-local-auth.mjs`, `tests/regression/auth-flow-red-green.test.mjs`, `tests/images/worker.test.mjs`, `tests/firebase/localhost-auth-e2e.mjs`). No Staging/Production writes, no commits, no Task 2 edits, and no repository cleanup.

Audit findings:
- **Request contract & HTTP 200 browser flow:** Verified `Auth.jsx` → `AuthContext.checkEmailStatus()` sends `POST` with `Content-Type: application/json` and `{ email, projectId, turnstileToken? }` to `/v1/auth/email-status` (`http://127.0.0.1:8787/v1/auth/email-status` in `dev-local-auth.mjs --verify` and `/v1/auth/email-status` via Vite middleware in `localhost-auth-e2e.mjs`). Valid requests with `projectId: "demo-zerocoder-r2"` and Turnstile token returned HTTP `200` in real Chromium browser flows for `Green`, `Blue`, `Gray`, and `Red`.
- **Fail-closed 400/403/503 handling:** Confirmed `AuthContext.jsx` classifies `400` (`INVALID_REQUEST`), `403` (`SECURITY_REJECTED`), `404` (`ENDPOINT_NOT_FOUND`), `409` (`CONFIGURATION_MISMATCH`), and `503`/network/timeout (`VERIFICATION_UNAVAILABLE`) with `colorCode: null`, `accessVerified: false`, `registrationEligible: false`, and `preAuthLookupRestricted: true` (never creating fake grants or converting technical errors into `Red`).
- **Original HTTP 400 evidence limitation:** Search across `docs/agents/` and `D:\PROJECT\ZEROCODER-RESEARCH` found no preserved raw request/response log from the user's original pre-Session-1 HTTP 400 incident. Current Worker validation (`workers/images/src/index.js`) returns HTTP `400` only for non-JSON `Content-Type`, malformed JSON body, or invalid email syntax/characters, and returns HTTP `200` for valid Local frontend payloads.
- **Verification (Local):**
  - `node --test tests/regression/auth-flow-red-green.test.mjs tests/regression/auth-bypass-graycode.test.mjs tests/regression/phase5-regression.test.mjs tests/images/worker.test.mjs`: **20/20 PASS**
  - `npm run test:offline`: **15/15 PASS**
  - `node tools/firebase/run.mjs`: **14/14 PASS** (Local Emulators)
  - `node tests/firebase/localhost-auth-e2e.mjs` (under `firebase emulators:exec`): **PASS**
  - `node tools/dev-local-auth.mjs --verify` (fixed `firebase.js`/`wrangler.js` resolution + `--ip 127.0.0.1` + added real Worker 400/403 & Sole Admin sign-in checks): **PASS** (`DEV_LOCAL_AUTH_VERIFY: PASS`, `preAuthRequestCount: 6`)
  - `npm run lint`: **0 errors** (`113` warnings); `npm run build`: **PASS** (`35.87s`); `node tools/agents/check-config.mjs`: **0 errors**

Remaining work: Owner decision to commit Task 1 or proceed to Task 2 (Database PDF Editor); Staging/Production live verification remains out of scope for Local-only Task 1.

## Session 1 / Phase 0 — Initial audit and canonical execution contract (2026-11-20)

Status: **IN PROGRESS — governance deliverables created; no product implementation**.

Scope: initial discovery, preservation audit, canonical Agent Contract, master plan,
and mandatory entrypoint reference. Task 1 Authentication and Task 2 PDF Editor
activation are explicitly deferred to later sessions. The user's five-session order
supersedes conflicting older task sequencing; the repository's Phase 0B cleanup gate
remains required before Task 1.

Evidence recorded before edits:

- Branch/HEAD: `feature/database-activation` at `9d01f9c`.
- Working tree: 18 modified/untracked application, Worker, rules, config, and test
  areas; all pre-existing changes are preserved.
- Research inputs inventoried under `D:\PROJECT\ZEROCODER-RESEARCH`, including
  `DATABASE-ACTIVATION-CONTRACT-v4.0.md`, the v4.0 audit/architecture/plan/progress
  set, and the historical v3.5 PDF contract.
- GitNexus bound repository: `zero_coder` at `D:\PROJECT\ZEROCODER`; index was
  reported 26 commits behind HEAD. `detect-changes --scope all` reported 18 files,
  43 symbols, 22 affected processes, and Critical risk. Results remain incomplete
  until freshness is established and UNKNOWN findings are source-confirmed.
- Source audit confirmed the current pre-auth chain and existing PDF/database
  foundation code, but no HTTP 400 root cause or full functional E2E PASS was
  claimed from source presence alone.

Deliverables created in this Session 1:

- [AGENT-EXECUTION-CONTRACT.md](AGENT-EXECUTION-CONTRACT.md) — canonical governance
  contract with protocol, prompts, skills policy, reporting, and safety rules.
- [MASTER-EXECUTION-PLAN.md](MASTER-EXECUTION-PLAN.md) — sequential Session 1–5
  scope, gates, acceptance criteria, blockers, and owner approvals.
- [AGENTS.md](../../AGENTS.md) — mandatory contract reference added to the entrypoint.

Verification: documentation-only change; product tests/build were not run because
Session 1 does not change product code. `node tools/agents/check-config.mjs` and
final Git diff/status review remain required before reporting Session 1 complete.

## Current instructions

- Entry point: [AGENTS.md](../../AGENTS.md).
- Execution contract: [phase-execution.md](../../.agents/rules/phase-execution.md).
- Architecture: Firebase Authentication, Spark and Firestore for structured data;
  Cloudflare R2 for persistent user images. No Firebase Cloud Storage, Blaze, or
  additional databases. Original image bytes and existing user data must survive.
- Phase 1–6 definitions: the [definitive implementation plan](plans/2026-11-09-firebase-r2-implementation.md),
  supplied by the user after Phase 0B. The former Firebase Storage proposal is superseded.

## Phase 0 — Agent rules and skills synchronization

Status: **PASS for repository configuration**, with downstream plan input pending.

Baseline: `430e960` with a clean worktree. This checkout does not contain the
previous conversation's Firebase implementation commits or saved plan. Do not
claim those changes are present or reapply the superseded Storage architecture.

Scope: repository agent configuration and this ledger only. No application code,
Firebase/R2 data, service resources, billing, or deployment changes.

| Acceptance criterion | Result |
|---|---|
| Concise authoritative project entry point | AGENTS entry point; CLAUDE compatibility pointer |
| Exact sequential phase rule persists | One active phase, explicit criteria, local work/tests/review, phase-only commit, complete report before next phase |
| No false completion/production claims | PASS requires verified criteria; external operations BLOCKED; local/mock/Emulator evidence labelled |
| Task-specific skill routing | Version-controlled index selects GitNexus, Superpowers, Impeccable and Ponytail workflows |
| Preserve customizations and directory layout | Existing custom rules body preserved; six identical Claude skill bodies replaced with redirects; paths/frontmatter retained |
| Installed references and commands | 31 relative links validated across 18 configuration files; 12 referenced global skills found; six canonical redirects validated; existing CLI help and index-only flag verified |
| No routine instruction reload/install | Reuse loaded instructions; external guidance read only for missing/changed/conflicting requirements; no global install or repository copy |

Conflicts resolved explicitly:

- Latest Spark/Firestore/R2 requirement supersedes the former Firebase Storage/
  Blaze design. This phase records the constraint; implementation is not claimed.
- User's direct-execution and sequential phase requirements take precedence over
  generic design-approval, worktree and parallel-execution suggestions.
- Preserve incumbent six-theme UI conventions over generic redesign suggestions.
- GitNexus index-only mode prevents generated entry points/skill copies from
  overwriting this configuration. MCP remains preferred to the installed CLI.

Verification: local reference/preservation assertions passed. GitNexus
`detect_changes(scope: all)` completed with no partial/truncated flag; no indexed
code symbols changed. Configuration Markdown is not fully represented by the
graph, so source diff and link checks supplied the relevant evidence. Whitespace
and staged scope must pass before checkpoint. No application build, Emulator run
or production verification is claimed for this documentation-only phase.

Checkpoint: the commit containing this report. Retrieve with
`git log --follow --format=%h -- docs/agents/phase-ledger.md`.

Historical Phase 0 checkpoint: `f7d05c8`. Phase 0B relocates this ledger;
the command above follows the rename rather than identifying Phase 0 alone.

Remaining work: obtain the actual Phase 1–6 plan, define Phase 1 acceptance criteria,
and implement only Phase 1 after delivering the Phase 0 report. The specific plan
question has been asked; missing phase definitions block dependent implementation.

## Phase 0B — Configuration consolidation

Status: local cleanup VERIFIED; interactive Claude/Antigravity host smoke tests
BLOCKED. No overall PASS or production verification is claimed.

Scope: agent/tool configuration, documentation organization, ignored local state
and a configuration verifier. No application-source or database implementation.

Acceptance: one authoritative entry point, tool-required discovery paths preserved,
working local references and rule/skill metadata, root design context preserved,
safe history retention, phase-only commit, and explicit host-test limitations.

Changes: required Antigravity rule frontmatter, Claude native shared import,
canonical agent documentation under this directory, portable product-document
links, targeted ignore rules, and a dependency-free structural checker. Six Claude
skill wrappers and Impeccable configuration/design sidecar remain at required paths.

See the [Phase 0B report](reports/2026-11-09-phase-0b.md) and its per-item inventory
for evidence, retention decisions and the final layout. The inventory is one-time;
normal sessions use the entry point/index, not a repeated full scan.

Phase 0B checkpoint: `763f0c1`. Phase definitions were subsequently supplied by the
user; the linked definitive plan now resolves that input blocker.

## Phase 1 — Database and storage audit

Status: PASS for read-only audit deliverables; implementation and activation are
not included in this status. Scope and acceptance follow the definitive plan.

Deliverables: the definitive Phase 1–6 plan, source/deployed storage inventory,
four-code access map, dependency analysis, current/target architecture diagrams,
data-loss/concurrency risks and migration acceptance requirements in the
[Phase 1 report](reports/2026-11-09-phase-1-storage-audit.md).

Production read evidence: active Firebase project, billing disabled, one free-tier
Firestore database, eight root collection counts and sampled schemas, deployed
permissive rules, no Storage buckets, Storage API disabled, and 17 Auth accounts
with zero custom-admin claims. GET and read-only query POST only; no data changes.
Actual browser stores and Cloudflare resources were not inspected.

Verification: documentation checker passed (27 Markdown files, 75 local links,
12 skill entries); existing image validation tests passed 2/2. No application
build, Emulator execution, browser workflow or live upload success is claimed.
The checkpoint is the commit containing the Phase 1 report; retrieve its hash with
`git log -1 --format=%h -- docs/agents/reports/2026-11-09-phase-1-storage-audit.md`.

External gates: approved production administrator UID/claim bootstrap, reviewed
historical grants, Cloudflare R2/Worker provisioning and explicit release approval.
Next: Phase 2 local security/R2 foundation, only after the Phase 1 report is delivered.

## Phase 2 — Security foundation and R2 infrastructure

Status: **PASS for local security foundation, Worker infrastructure and emulator-verified rules**.
Live Cloudflare deployment and production Firestore rule updates remain BLOCKED.

Deliverables:
- Deployed configuration: `firestore.rules`, `firestore.indexes.json`, `firebase.json`
- Authenticated Cloudflare Worker: `workers/images/src/firebaseToken.js`, `metadata.js`, `index.js`
- Client utilities: `src/utils/imageOriginal.js`, `imageStorage.js`, `accessPolicy.js`, `authActions.js`
- Configuration templates: `workers/images/wrangler.jsonc.example`, `workers/images/.env.example`
- Test suites: `tests/images/` (14 unit tests), `tests/firebase/` (11 emulator tests)
- Documentation: [Phase 2 report](reports/2026-11-10-phase-2-security-r2.md)

Verification:
- Image storage and token tests: 14/14 passed
- Firebase Auth & Firestore security emulator tests: 11/11 passed
- Offline regression tests: 15/15 passed
- Config link verification: 27 files, 75 links verified (0 errors)
- Linter (`oxlint`) and production build (`vite build`): passed with 0 errors
The checkpoint is the commit containing the Phase 2 report; retrieve its hash with
`git log -1 --format=%h -- docs/agents/reports/2026-11-10-phase-2-security-r2.md`.

External gates:
- Cloudflare R2 bucket and Worker deployment authorization
- Google Cloud IAM service account credentials for production Firestore metadata
Next: Phase 3 application integration.

## Phase 3 — Application integration

Status: **PASS for local application integration, Notes Firestore synchronization, and dual legacy/R2 image support**.
Live Cloudflare deployment and R2 bucket provisioning remain BLOCKED.

Deliverables:
- Notes Firestore synchronization: `src/utils/notesStorage.js`, updated `src/pages/Notes.jsx`
- Feedback R2 integration: `src/components/FeedbackWidget.jsx`, `src/components/AdminPanel.jsx`
- Shared image service & cache: `src/utils/imageService.js`, updated `src/utils/notesImages.js`
- Firebase Storage removal: removed from `src/config/firebase.js` and `src/utils/notesImages.js`
- Phase 2 hardening: server-side UID & traversal checks in `workers/images/src/metadata.js`
- Test suites: `tests/integration/phase3-app.test.mjs` (7 tests), `tests/images/metadata.test.mjs` (regression)
- Documentation: [Phase 3 report](reports/2026-11-10-phase-3-application-integration.md)

Verification:
- App integration tests: 7/7 passed
- Image storage and token tests: 15/15 passed
- Offline regression tests: 15/15 passed
- Config link verification: 28 files, 77 links verified (0 errors)
- Linter (`oxlint`) and production build (`vite build`): passed with 0 errors
The checkpoint is the commit containing the Phase 3 report; retrieve its hash with
`git log -1 --format=%h -- docs/agents/reports/2026-11-10-phase-3-application-integration.md`.

External gates:
- Cloudflare R2 bucket and Worker deployment authorization
- Google Cloud IAM service account credentials for production Firestore metadata
Next: Phase 4 legacy data migration.

## Phase 4 — Legacy data migration

Status: **PASS for local migration tooling, durable backups, dry-run, idempotency, transactional/revision conflict protection, and rollback tests**.
Actual production data migration remains BLOCKED pending Cloudflare R2 provisioning and owner authorization.

Deliverables:
- Data URL parser & magic-byte validator: `src/utils/migration/dataUrl.js`
- Idempotent, resumable migration engine, durable backups & rollback: `src/utils/migration/legacyMigration.js`
- Transactional Firestore migration adapter: `src/utils/migration/firestoreAdapter.js`
- Migration regression test suite: `tests/migration/phase4-migration.test.mjs` (14 tests, transactional fixtures & post-audit hardening)
- Documentation: [Phase 4 report](reports/2026-11-12-phase-4-migration.md)

Verification:
- Migration regression tests: 14/14 passed (hardened post-audit)
- App integration tests: 7/7 passed
- Image storage and token tests: 15/15 passed
- Phase 5 regression tests: 4/4 passed
- Offline regression tests: 15/15 passed
- Config link verification: 31 files, 84 links verified (0 errors)
- Linter (`oxlint`) and production build (`vite build`): passed with 0 errors
The checkpoint is the commit containing the Phase 4 report; retrieve its hash with
`git log -1 --format=%h -- docs/agents/reports/2026-11-12-phase-4-migration.md`.

External gates:
- Cloudflare R2 bucket and Worker deployment authorization
- Explicit owner authorization to execute production migration
Next: Phase 5 admin, functionality and regression verification.

## Phase 5 — Staging infrastructure, least-privilege IAM, and integration verification

Status: **PASS for staging infrastructure, least-privilege IAM, Worker deployment, and 14 live smoke tests**.
Production deployment remains gated for Phase 6.

- **Scope:** Provision isolated staging Firebase (`zerocoder-staging`, Spark, `nam5`) and private Cloudflare R2 bucket (`zerocoder-images-staging`, APAC); create custom least-privilege Google IAM roles (6 exact permissions; 0 delete permissions); deploy staging Cloudflare Worker (`zerocoder-images-staging.zerocoder-dev.workers.dev`); execute 14 real integration smoke tests covering upload, download, SHA-256 byte equality, cross-user isolation, admin-only feedback, quota, global budget, cleanup locks, and production isolation.
- **Key deliverables:**
  - Staging Worker configuration: `workers/images/wrangler.staging.jsonc`, `workers/images/wrangler.staging.jsonc.example`, `workers/images/.env.staging.example`.
  - Staging integration test suite: `tests/integration/phase5-staging-smoke.test.mjs` (14 real integration smoke tests against live staging infrastructure).
  - Least-privilege IAM audit & staging reports: `docs/agents/reports/2026-11-12-iam-staging-audit.md`, `docs/agents/reports/2026-11-12-phase-5-staging-report.md`.
  - Runtime compatibility fixes: `workers/images/src/firebaseToken.js` (`redirect: 'manual'`), `workers/images/src/metadata.js` (support `zerocoder-staging`).
  - Hardening: `.gitignore` protects `.dev.vars`, `workers/images/.dev.vars`, and `.wrangler/`.
- **Verification:**
  - Real integration smoke tests (`tests/integration/phase5-staging-smoke.test.mjs`): **14/14 PASS** (0 fail, 59.56s).
  - Unit, integration & regression tests: **40/40 PASS** (0 fail, 4.22s).
  - Offline test suite (`npm run test:offline`): **15/15 PASS** (0 fail, 2.62s).
  - Config link verification (`node tools/agents/check-config.mjs`): **0 errors** (33 markdown files, 92 local links, 12 skill entries).
  - Linter (`npm run lint`): **0 errors** (111 pre-existing warnings).
  - Production build (`npm run build`): **PASS** (built in 18.37s).
  - GitNexus `detect_changes(scope: "all")`: **low risk**, 0 changed symbols, 0 affected processes.
  - Production isolation: verified 404 on `zerocoder-8cb6b`, zero credentials tracked or leaked.
- **Reports:**
  - [2026-11-12-iam-staging-audit.md](reports/2026-11-12-iam-staging-audit.md)
  - [2026-11-12-phase-5-staging-report.md](reports/2026-11-12-phase-5-staging-report.md)
  - [2026-11-12-phase-5-regression.md](reports/2026-11-12-phase-5-regression.md)
The checkpoint is the commit containing this report.

Next: Phase 6 — Production Readiness, Migration Run & Cutover Plan.

## Phase 6 — Local Codebase Remediation & Final Verification

Status: **COMPLETE (Local Remediation, Post-Remediation Security Audit & Final Verification PASS; Live Production Provisioning & Cutover BLOCKED awaiting explicit owner approval)**.

- **Scope (Locally Executable Remediations & Final Verification Completed):**
  - **Single-Admin pinning across all enforcement layers (`ISS-001`, `ISS-002`, `PA-001`–`PA-004`):** Pinned sole admin UID (`y2umaD5NGygETtZEnuuUzus6j4i2`) in `src/utils/accessPolicy.js` (`resolveAccess` & `isTrustedSoleAdmin`), `firestore.rules:L5` (`admin()` via `firestore-rules-author`), Cloudflare Worker (`workers/images/src/metadata.js` & `workers/images/src/index.js`), `src/context/AuthContext.jsx`, `src/components/GlobalHeader.jsx` (`isSoleAdmin` and `'Red'` default badge fallback instead of `'Green'`), `src/components/AdminPanel.jsx` (`if (!isSoleAdmin) return null;`), `src/pages/Dashboard.jsx` & `src/pages/Workspace.jsx` (`has2809Access` UID pinning), plus read-only guard in `add-admin.mjs`. Both `users/{uid}.role = "Admin"` spoofing and spurious `admin: true` claims on any other UID are denied across client, rules, and Worker layers.
  - **Auth lifecycle, pre-auth lookup, verification & profile healing (`ISS-004`, `ISS-005`, `ISS-011`, `PA-004`, `PA-005`):**
    - Switched `src/context/AuthContext.jsx` to `onIdTokenChanged` (fallback `onAuthStateChanged`), exposed `emailVerified` and `refreshUser()`, added `pendingRegistrationRef` + `updateDoc` fallback to prevent missing-profile heal vs `register` race, enforced canonical `{ role: 'User', colorCode: 'Red' }` on `users/{uid}` creation, returned pre-login prompt for `SOLE_ADMIN_EMAIL` and `preAuthLookupRestricted: true` when unauthenticated Step-1 lookups hit `permission-denied` under hardened `firestore.rules`, and read canonical `user_access/{uid}` + `settings/auth`.
    - Updated `src/pages/Auth.jsx` (`getDoc` guard on `auth/email-already-in-use` heal, `activeUser` + `emailVerified` guard in `handleRequestAccess`, optional username & Forgot Password visibility when `preAuthLookupRestricted`), `src/utils/authActions.js` (80-char username slice in `register` & `requestAccess`), and `src/pages/Unauthorized.jsx` (in-app email verification via `sendEmailVerification` + `refreshUser`, `access_requests/{uid}` submission for `Gray`/`Blue`, and auto-redirect when upgraded out of `Red`).
    - Aligned `access_requests` writes/listeners/dismiss updates (including legacy `email`/`email.toLowerCase()` compatibility in `GlobalHeader.jsx`, `UserNotificationModal.jsx`, and UID-backed approval in `AdminPanel.jsx`), and capped `username` to 80 chars in `AIAssistant.jsx` and `LearningAIChat.jsx`.
  - **Feedback R2 ID, edit image preservation, Notes sequential sync & UI cleanup (`ISS-003`, `ISS-009`, `PA-005`):**
    - Fixed `src/components/FeedbackWidget.jsx` to reuse one `targetId` for R2 `parentId` and `doc(db, 'feedbacks', targetId)`, merged `existingImageIds` when editing existing feedback (max 3), suppressed legacy Base64 buttons only when `imageMigration?.status === 'verified' && imageIds?.length > 0 && isImagesConfigured()` in both `FeedbackWidget.jsx` and `AdminPanel.jsx`, added `URL.revokeObjectURL` cleanup via `filePreviews` and `openImagePreview`, sliced `senderName` to 80 chars, and surfaced clear permission-denied warning feedback on `handleDeleteFeedback`.
    - Serialized per-note Firestore writes/soft-deletes via `enqueueNoteSync`, capped `imageIds` to `200`, and propagated remote `deletedIds` in `src/utils/notesStorage.js`; updated `src/pages/Notes.jsx` to pass explicit `targetId` into `persist(nextNotes, targetId)` across `createNote`, `updateNote`, `insertImages`, `deleteNote`, `flush`, and `Ctrl+S` (and merge remote updates by `revision` / `deletedIds`).
  - **Config templates, policy confirmation & expanded test coverage (`ISS-006`, `ISS-012`):** Updated `workers/images/wrangler.jsonc.example` (`"name": "zerocoder-images"`), `workers/images/.env.example` (`FIREBASE_CLIENT_EMAIL`), removed dead `AdminPanel` state from `src/pages/Dashboard.jsx`, confirmed `feedbacks` `allow delete: if false;` (`firestore.rules:L120`) and `users/{uid}/notes` `allow read: if owner(uid);` (`firestore.rules:L44`), and expanded `tests/images/*`, `tests/integration/phase3-app.test.mjs`, `tests/regression/phase5-regression.test.mjs`, and `tests/firebase/security.test.mjs`.
- **Verification Status (`VERIFIED` / `NOT VERIFIED` / `BLOCKED`):**
  - **VERIFIED (Local — Final Verification Run After Last Code & Test Edits):**
    - Aggregated unit, Worker, integration, migration & regression suites (`node --test tests/images/*.test.mjs tests/integration/phase3-app.test.mjs tests/migration/phase4-migration.test.mjs tests/regression/phase5-regression.test.mjs`): **42/42 PASS** (`0` fail, `0` skipped, `3.75s`).
    - Offline math & guard suite (`npm run test:offline`): **15/15 PASS** (`0` fail, `0` skipped, `12.05s`).
    - Firebase Auth + Firestore Security Rules Emulator suite (`node tools/firebase/run.mjs`): **12/12 PASS** (`0` fail, `0` skipped, `30.66s` on `demo-zerocoder-r2`).
    - Linter (`npm run lint` / `oxlint`): **0 errors** (`110` warnings across `78` files, `890ms`).
    - Production build (`npm run build` / `vite build`): **PASS** (`2217` modules transformed, built in `37.91s`).
    - Single-Admin script check (`node add-admin.mjs` / `fake@example.com`): **PASS** (exit `0` for `y2umaD5NGygETtZEnuuUzus6j4i2`, exit `1` rejecting others).
    - Config link verification (`node tools/agents/check-config.mjs`): Re-verified after updating this ledger.
  - **NOT VERIFIED:**
    - `tests/integration/phase5-audit-extended.test.mjs` & Live Staging Cloudflare Worker Single-Admin enforcement (`zerocoder-images-staging.zerocoder-dev.workers.dev` remains on pre-pin Version `c18310c0-880f-41e7-84ba-76f56a6c86f5`, so re-running live Staging Worker tests would not test the local Worker changes without an explicit Staging redeploy).
    - Live Production runtime (`zerocoder-8cb6b`, Custom Claims, `zerocoder-images` Worker, private R2 bucket).
    - Real interactive browser E2E (`vite preview` click-through against live Identity Toolkit).
  - **BLOCKED (Zero Commits & Zero Cloud/Production Writes Executed):**
    - Git commit & Staging Worker redeploy: withheld per Phase 6 local-only instruction.
    - Phase 6.2–6.7: Production IAM (`iam.googleapis.com` currently `DISABLED`; awaiting explicit `APPROVE PHASE 6.2`), SA JSON key, Production Worker secrets/deploy, runtime verification, `y2umaD5NGygETtZEnuuUzus6j4i2` Custom Claim + approved `user_access/{uid}` backfill, `firestore.rules` cutover, Feedback `eRpyYBlZZ4QEDlWbB4JT` R2 migration, and Production frontend deploy.





## Phase 6 — Production Image Infrastructure, Feedback Migration & Complete Notes (Completed 2026-11-14)

- **Branch / Base HEAD:** `main` at `1cc19e8c51af249b33572036e09a4b4ad4885cf7` (uncommitted local Phase 6 changes + pre-existing untracked `docs/agents/reports/2026-11-13-phase-5-acceptance-audit.md` and `tests/integration/phase5-audit-extended.test.mjs` preserved; no `git commit` or `git push` run).
- **Local Implementation & Remediation:**
  - `src/utils/imageService.js`: Enforced cross-UID cache key isolation in `imageCache.get(uid, type, id)`.
  - `src/utils/notesImages.js`: Added `parentId` support in `storeNoteImage`, owner validation in `getNoteImage`, `syncPendingNoteImages(note, uid)`, and reference-aware `deleteUnusedNoteImages(notes, uid)`.
  - `src/utils/migration/legacyMigration.js`: Updated `migrateNotes` to rewrite legacy `data-image-id` attributes to canonical SHA-256 IDs in `content`, populate `imageCache.put`, and preserve idempotency.
  - `src/utils/notesStorage.js` & `src/pages/Notes.jsx`: Preserved `conflictOf`/`migrationId` on divergent revisions (`${id}-conflict-...`), cleared per-UID UI state on UID switch, wired `runCloudMigrationAndFlush`, `online` reconnect sync flush, and `deleteUnusedNoteImages`.
  - `workers/images/src/index.js` & `tests/images/worker.test.mjs`: Added cryptographic byte + SHA-256 verification and automatic `customMetadata` self-healing in R2 for REST-migrated objects lacking `customMetadata.sha256`, retaining `409` rejection on byte mismatch or corruption.
  - `.env`: Enabled `VITE_IMAGES_ENABLED=true` and `VITE_IMAGES_WORKER_URL=https://zerocoder-images.zerocoder-dev.workers.dev`.
- **Production Cloud & IAM (`zerocoder-8cb6b`, projectNumber `907038293031`):**
  - Enabled `iam.googleapis.com` (`state: ENABLED`, op `operations/acat.p2-907038293031-d2a37a0f-1fcf-416d-9c06-ae474dad4b9a`).
  - Created custom roles `projects/zerocoder-8cb6b/roles/zerocoderAuthLookupWorker` (`['firebaseauth.users.get']`) and `projects/zerocoder-8cb6b/roles/zerocoderImageMetadataWorker` (`['datastore.databases.get','datastore.entities.create','datastore.entities.get','datastore.entities.list','datastore.entities.update']`).
  - Created Service Account `zerocoder-images@zerocoder-8cb6b.iam.gserviceaccount.com` (`uniqueId: 100999932469161806657`), bound solely those 2 custom roles (`etag: BwZgOri0xOg=`), verified direct SA IAM policy `[]`, minted SA key (`79bfed776ae8b04af98a49db1f5b501f49b98e54`) into Worker secrets only (0 keys on disk).
- **Worker & Rules Deployments:**
  - Production Worker `zerocoder-images` (`workers/images/wrangler.jsonc`, R2 `zerocoder-images-private`) deployed at `https://zerocoder-images.zerocoder-dev.workers.dev` (initial `5674ec81-1bc0-4a00-b439-e9e500eef10e`, self-heal update `7cadf66d-fdea-4c91-977d-e18554bb30b1`).
  - Staging Worker `zerocoder-images-staging` (`workers/images/wrangler.staging.jsonc`) deployed at `https://zerocoder-images-staging.zerocoder-dev.workers.dev` (updated to `6f5c06ab-7f12-41f1-a448-8b150a421d4a`, `23/23` staging suite verified).
  - Production Firestore Rules (`firestore.rules`) deployed to `projects/zerocoder-8cb6b/releases/cloud.firestore` -> `projects/zerocoder-8cb6b/rulesets/17faacd2-137d-485c-9204-c41f93101025` (`updateTime: 2026-11-14T11:30:43.821475Z`, Sole Admin pinned to `y2umaD5NGygETtZEnuuUzus6j4i2`).
- **Single-Admin & Email/Password Access Alignment (`zerocoder-8cb6b`):**
  - Confirmed Sole Admin Zero (`y2umaD5NGygETtZEnuuUzus6j4i2`, `keieszero2412@gmail.com`) authenticates via Firebase Email/Password (`providerId: "password"`), not Google OAuth; restored `emailVerified: false` while preserving `customAttributes: "{\"admin\":true}"`, and verified `17` total Auth accounts with strictly `1` admin.
  - Audited previously backfilled `user_access/{uid}` grants against `authorized_emails`: kept strictly `9` substantiated documents (`6` Blue, `3` Gray, `0` Admin) and removed `7` unsubstantiated grants; set `authorized_emails/hello@gmail.com.code = "Gray"`; restored `settings/auth` (`schemaVersion: 2`, `bypassBlueCode: false`) and synced `authorized_emails/bypass@zerocoder.admin` (`bypassBlueCode: false`). Saved immutable pre/post remediation backup to `D:\PROJECT\ZEROCODER-RESEARCH\prod-auth-access-remediation-backup.json`.
  - Aligned `src/context/AuthContext.jsx` (`resolveAccess`, `emailVerified` gate before `authorized_emails` lookup, shared `syncUserState(user)`, removed `blueIdentifiers`/`hardcodedBlueEmails` and untrusted `users/{uid}.role`/`colorCode` overrides), fixed ESM import specifier `'./notesImages.js'` in `src/utils/notesExport.js`, and expanded tests in `tests/firebase/security.test.mjs`, `tests/integration/phase3-app.test.mjs`, and `tests/regression/phase5-regression.test.mjs`.
- **Production Data Backup & Feedback Migration:**
  - Saved immutable pre-migration backup snapshot to `D:\PROJECT\ZEROCODER-RESEARCH\prod-feedback-backup-eRpyYBlZZ4QEDlWbB4JT.json`.
  - Audited all 17 users (`notesInventory`: 1 note `note-1793984265504-jv4enj` under `y2umaD5NGygETtZEnuuUzus6j4i2` with `imageIds: []`, no images) and 2 `feedbacks` docs (`38Fs6YiWaMVvxS5awKiI` with 0 images; `eRpyYBlZZ4QEDlWbB4JT` owned by `BKCanQ05n0QITbhCXHVCoSIyr5i1` with 1 JPEG).
  - Migrated `feedbacks/eRpyYBlZZ4QEDlWbB4JT` JPEG (`3,256` bytes, SHA-256 `2da0887f87b0958152930a2e59eaad367289732655c90f4730f31b13f52704fd`) to `zerocoder-images-private` at `images/v1/BKCanQ05n0QITbhCXHVCoSIyr5i1/feedback/2da0887f87b0958152930a2e59eaad367289732655c90f4730f31b13f52704fd.jpg`, created `users/BKCanQ05n0QITbhCXHVCoSIyr5i1/images/2da0887f...`, updated `image_quotas` (`bytes: 3256`) & `image_budgets/global` (`bytes: 3256`), recorded `imageIds` + `imageMigration` (`runId: phase6-mig-1794656594262`, `status: 'verified'`) while preserving legacy `imageUrls` verbatim.
  - Verified R2 CLI download (`3,256` bytes, matching SHA-256), synthetic REST self-heal `200 OK` round-trip (twice), `403` cross-user denial on the migrated feedback image, and repeat-run idempotency (`IDEMPOTENT SKIP`).
- **Verification Summary (distinguishing `PASS` / `FAIL` / `NOT VERIFIED`):**
  - **PASS** — Local unit/integration/migration/regression (`node --test tests/images/*.test.mjs tests/integration/phase3-app.test.mjs tests/migration/phase4-migration.test.mjs tests/regression/phase5-regression.test.mjs`): `47/47` PASS (`0` fail, `0` skipped, `4934.38ms`).
  - **PASS** — Offline suite (`npm run test:offline`): `15/15` PASS (`0` fail, `0` skipped, `2885.79ms`).
  - **PASS** — Firebase Emulator suite (`node tools/firebase/run.mjs`): `14/14` PASS (`0` fail, `0` skipped, `41343.16ms` on `demo-zerocoder-r2`, covering Email/Password `email_verified: false` Sole Admin + `bypass OFF` rules and Notes Firestore E2E `conflictOf`).
  - **PASS** — Lint (`npm run lint`, `oxlint`): `0` errors, `108` warnings (`78` files in `2.5s`).
  - **PASS** — Production build (`npm run build`, `vite v8.2.2`): PASS (`18.99s` with `VITE_IMAGES_ENABLED=true`).
  - **PASS** — Staging Worker suite (`phase5-staging-smoke.test.mjs` + `phase5-audit-extended.test.mjs`): `23/23` PASS (`0` fail, `0` skipped, `110799.54ms`) on latest Staging Worker (`6f5c06ab-7f12-41f1-a448-8b150a421d4a`).
  - **PASS** — Live Production clean runtime & integrity check (`verify-prod-clean.mjs` + earlier `migrate-prod-feedback.mjs` / Worker `7cadf66d-...`): PASS (`authAccounts: 17`, `usersCount: 17`, `userAccessCount: 9` [`6` Blue, `3` Gray], `feedbacksCount: 2`, `quotasCount: 1`, `globalBudgetBytes: 3256`, `migratedFeedbackStatus: "verified"`, `zeroEmailVerified: false`, `zeroProviders: ["password"]`, `workerUnauthStatus: 401`, `workerBadOriginStatus: 403`).
  - **FAIL:** `0` failures in all executed automated checks.
  - **NOT VERIFIED** (no live interactive Chrome browser automation): Interactive browser DOM UI flows (live Email/Password sign-in UI for Zero, in-browser IndexedDB migration/re-sync runtime for Zero's `da91...`/`9c52...` blobs, 6-theme CSS dropdown/pointer drag resize rendering, and live Admin `GET ?owner=...` token fetch on `BKCanQ05n0QITbhCXHVCoSIyr5i1`; custom token minting via `signBlob` is unavailable with `roles/owner` only).
- **Phase 6 Notes Editor Remediation & Production Notes/R2 Image Audit (verified in current checkout):**
  - Fixed all 6 Notes Editor & R2 sync defects across [src/utils/imageStorage.js](../../src/utils/imageStorage.js) (`(...args) => globalThis.fetch(...args)` avoiding `Illegal invocation`), [src/utils/notesImages.js](../../src/utils/notesImages.js), [src/utils/notesStorage.js](../../src/utils/notesStorage.js) (`applyBlockFormatToEditor`, URL auto-link helpers, `computeEditorToolbarState`, `sanitizeNoteHtml` image/block attributes, `sessionSyncedState` sequential-save race fix), [src/utils/notesExport.js](../../src/utils/notesExport.js), [src/pages/Notes.jsx](../../src/pages/Notes.jsx) (H1/H2/H3, URL paste auto-link without `window.prompt`, `aria-pressed` toolbar sync, 4-corner drag resize, non-blocking pending IndexedDB R2 sync on hydration, `persist()` overwrite guard), [src/index.css](../../src/index.css) (`color-scheme` dark/light & readable `<select>`/`option`, heading sizes, resize handles), and [src/context/AuthContext.jsx](../../src/context/AuthContext.jsx) (forced token refresh when `SOLE_ADMIN_UID` lacks `admin` claim).
  - Live Production Firestore/R2 Audit (`zerocoder-8cb6b`, `https://zerocoder-images.zerocoder-dev.workers.dev`, `zerocoder-images-private`): confirmed `17` users, `4` Notes (all under `y2umaD5NGygETtZEnuuUzus6j4i2`), `0` Base64 images in Notes, `1` Feedback image (`2da0887f...`, `3256` bytes in Firestore + R2), and Zero's two note image refs (`da91...`, `9c52...`) absent from `users/.../images` and R2 (retained in browser IndexedDB from pre-fix `Illegal invocation` and preserved untouched). Production Notes E2E test (`verify-notes-r2-audit.mjs` + `verify-prod-clean.mjs`): **PASS** (`401` -> `400` -> `PUT 201` -> `GET 200` SHA-256 -> `403` cross-UID -> `409` linked -> `202` detach -> `200` purge; `globalBudgetBytes: 3256 -> 3323 -> 3256`, `r2CountAfter: 1`). Local verification post-edit: `51/51` unit/integration/regression, `15/15` offline, `14/14` Emulator, `0` lint errors (`109` warnings), `vite build` (`18.24s`), `check-config.mjs` (`0` errors).
  - Report: `D:\PROJECT\ZEROCODER-RESEARCH\phase6-final-completion-report.md`.
