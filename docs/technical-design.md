# Insight Widget – Technical design

Status: M0–M6 done (offline-first; live connection built but locked). The plan and milestones are in `../PLAN.md`; the hard rules in `../CLAUDE.md`.

## 1. Overview

A Vue 3 + TypeScript single-page app, built by Vite into one self-contained HTML file. All reporting logic runs in the browser. Data comes from a **transport** behind one **read-only gateway**:

```
UI (Vue)  ──►  engine (pure TS)  ──►  api/builders  ──►  ReadOnlyGateway  ──►  transport
                     ▲                                       │ allowlist,        ├─ offline: synthetic data, in memory
config-store ────────┘                                       │ logging           └─ wafdata: 3DDashboard WAFData (locked)
(datasets, boards, preferences)          export (CSV/XLSX/PNG)
```

## 2. Modules and boundaries

| Folder | Role | May import |
| --- | --- | --- |
| `src/api/types.ts` | Request/response shapes, shared by both transports | – |
| `src/api/builders/` | Build exact `ApiRequest`s (search and read per concept, R2026x) from endpoint config | types, platform model |
| `src/api/platform-model.ts`, `platform-mapping.ts` | The data model and where it lives on the platform; pure translation of platform responses (`docs/platform-api-findings.md`) | types |
| `src/api/gateway/` | `ReadOnlyGateway`, allowlist, request log, gateway factory | types, transports |
| `src/api/transports/offline/` | Synthetic data store and a small request interpreter | types |
| `src/api/transports/wafdata/` | Live transport over WAFData, platform config, AMD loader | types |
| `src/engine/` | Pure functions: search, expand, formulas, datasets, aggregation, visuals, boards | builders, types |
| `src/config-store/` | Parse/validate/save datasets and boards; widget preference adapter | engine |
| `src/export/` | CSV, ZIP, XLSX | engine, types |
| `src/ui/` | Vue components (`ui/report/` is the report editor) | engine, config-store, export, gateway (types) |
| `src/main.ts`, `src/widget.ts` | Entries: standalone and 3DDashboard | ui, gateway, config-store, config |

ESLint (`eslint-plugin-boundaries`) enforces this table; `scripts/static-scan.mjs` enforces the network and write rules (§5).

## 3. Data flow

1. **Search.** `engine/search.ts` pages through the platform search (ids only, `pageSize`, capped by `maxRowsPerRefresh`), reads each object through `engine/reader.ts` (once per run, at most `readConcurrency` calls at a time), then filters and sorts in the widget (`engine/query.ts`).
2. **Expand.** `engine/expand.ts` follows up to `maxExpandDepth` relationships per object (Issue → Change Action → affected/realized items): "out" from the read response's `$fields` blocks, "in" through a reverse index built once per run.
3. **Dataset.** `engine/run-dataset.ts` runs search + expand, evaluates calculated fields (`engine/formula.ts`, a hand-written parser and evaluator; no `eval`), applies the row filter, then either returns rows or a summary (`engine/aggregate.ts`: group by with date buckets, measures with their own condition and date, pivot).
4. **Visual.** `engine/visual.ts` turns the dataset rows into KPI, chart, table or pivot data after board filters and cross-filters, and gives the rows behind any point (`drillRows`).
5. **UI.** Charts use ECharts 6 (tree-shaken, canvas). Every chart has a data list with the same numbers.

**Report visuals (M7).** A visual built in the report editor keeps its wells in `VisualDef.report` (root object type or dataset, axis, values, legend, filters, columns). `engine/model.ts` lists the fields: the root's own, then those of objects one or two relationships away (field ids like `resolvedBy_state`). `engine/report.ts` compiles the wells into a dataset (root search + one related field with output `each` per related field used) and the visual's group, measures, series and condition (filters become formulas in the engine's own language). Output `each` gives one row per related object; measures count each object once (by `$id`, and by the related object for related values) and drill-downs list each object once. The board runs one query per distinct compiled dataset and shares equal ones.

## 4. Configuration and settings

- `config/endpoints.json`, `config/app.json`, `config/platform.json`, `config/platform-values.json`: build-time JSON, strictly validated at start-up. `platform-values.json` holds the defaults (`TODO_VERIFY`) of every value to verify on the platform (3DSpace address, endpoint paths, attribute names). Inside 3DDashboard the real values come from the widget settings (`scripts/widget-preferences.ts` declares them; `src/widget.ts` applies them once at start through `usePlatformValues`); `src/api/platform-values.ts` merges the active values into the endpoint templates, the platform config and the model.
- Datasets and boards: versioned JSON (`schemaVersion: 1`), validated on load and import (`config-store/datasets.ts`, `config-store/boards.ts`).
- Storage: `localStorage` in the standalone page (best effort), widget preferences inside 3DDashboard (`config-store/widget-preferences.ts`: two fixed names, size cap). The UI talks to one `KeyValueStorage`, chosen by the entry.
- Board files (`kind: "insight-widget/boards"`) embed the datasets they use; import renames clashing datasets instead of overwriting.
- Team reports: `config/reports/*.json` (board files plus optional `status`, `owner`, `description`) are inlined by `import.meta.glob(..., { eager: true })` in `src/ui/library.ts` and parsed by `config-store/library.ts`. Copying gives the board a new id and merges its datasets like an import.
- Checks: `engine/validate.ts` (`checkBoards`) checks boards and datasets against the schema (unknown types, fields, filter values, board filters, drill-through targets), with edit-distance suggestions. Used on import and for team reports; a unit test runs it on every team report.
- Visual settings added in M8 (all optional): `drillTo` (tab id), `top` (bar, stacked bar, donut; `topN` folds the rest into `OTHER_KEY` and keeps `otherKeys` for drilling and cross-filtering), `target` (KPI; `kpiStatus`), `highlights` (table; filter rules from `engine/filters.ts` with a level, computed to `levels` per cell).
- Drill-through filters the target tab by object id: an `ActiveFilter` on `ROW_ID`, which every dataset has.
- Single-visual mode: `{ board, visual }` stored as `view` inside the boards setting (same storage key and preference name as the boards).

## 5. Read-only design

See `security-readonly.md` for the full control list. In short:

- `ReadOnlyGateway` is the only caller of a transport. It snapshots each request (`structuredClone`), allows only `GET` and `POST` to endpoints flagged `readOnly`, matches the path against the endpoint allowlist, rejects token headers/fields, limits body size, and logs every decision (shown in the Request inspector).
- The live transport checks again: the request must match its endpoint and method, and the URL must stay under the service base URL.
- The live transport is locked by a flag and by any `TODO_VERIFY` placeholder.

### Login with user name and password (Node.js only)

`src/api/transports/passport/` logs in through 3DPassport for Node.js processes:

- `ThreeDXClient` keeps the session (axios with a tough-cookie jar), adds the `SecurityContext` header, logs in on the first call (once, also with parallel calls), logs in again once after a 401, retries 502/503 (twice, 1 s then 2 s), and times out after 60 s. Errors: "3DPassport authentication failed", "Security Context not authorized", "3DSpace proxy timeout".
- Login is a pluggable `AuthenticationProvider`. The default `CasPassportProvider` gets the login ticket, posts the CAS form with `service` = 3DSpace (the redirect hands the ticket to 3DSpace, which sets its session cookie), and checks the 3DPassport session cookie. Paths and cookie name can be overridden per release.
- `createPassportTransport` sends gateway-approved requests with this client; `src/api/gateway/passport.ts` builds the gateway (`createPassportGateway`, same locks as the WAFData gateway) and `checkPassportLogin` (login and logout only).
- Built separately (`vite.node.config.ts` → `dist-node/passport.js`) for `npm run passport:check`; not exported from `src/api/gateway/index.ts`, so the widget pages never contain it.

## 6. Build

- `npm run build` = type check, `vite build` (→ `dist/index.html`, with a strict CSP meta: `connect-src 'none'`), `vite build --mode widget` (→ `dist/widget.html`, policy set by the web server), then `scripts/check-dist.mjs`: exactly these two files, no external references, no module chunks; the CSP check for `index.html`.
- `vite-plugin-singlefile` inlines all JS and CSS. System fonts only.

## 7. The 3DDashboard entry (`src/widget.ts`)

1. Without the UWA `widget` object: offline app with a banner (the file was opened outside 3DDashboard).
2. With it: wait for `onLoad`, switch storage to widget preferences.
3. If `liveProblems()` reports anything (flag off, `TODO_VERIFY` left): offline app with a banner naming the reason.
4. Otherwise load WAFData through the dashboard's AMD `require`, build the live gateway, mount in Live mode. On error: offline with an error banner.

**To verify in the platform spike:** the `widget` object and its `onLoad` event, `widget.getValue/setValue` and their size limits, the AMD `require` and module name, WAFData option names and response handling, the response shapes against `src/api/platform-mapping.ts`, and the six endpoint paths.

## 8. Testing

| Suite | Where | What |
| --- | --- | --- |
| Read-only | `tests/readonly/` | Gateway rules, endpoint config, builders through the gateway, red-team requests, live transport with a fake WAFData, preference adapter, static scan |
| Unit | `tests/unit/` | Engine, formulas, aggregation, visuals, boards, exports, synthetic data, config store, smoke mount |
| End-to-end | `tests/e2e/` | Playwright on `file://dist/index.html` and `dist/widget.html` with a fake dashboard host |

CI (`.github/workflows/ci.yml`) runs typecheck, lint + static scan, unit tests, build and e2e on every push.

## 9. Known limits

- Every object is read with its own call (the R2026x searches return ids only), and filters run in the widget; large datasets are slow. Reverse relationships read every object of the other type once per run.
- Everything runs in memory in the browser; `maxRowsPerRefresh` (5,000) keeps it responsive.
- No server-side caching or scheduling: a board is computed when opened or refreshed.
