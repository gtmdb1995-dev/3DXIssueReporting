# Insight Widget – Technical design

Status: M0–M6 done (offline-first; live connection built but locked). The plan and milestones are in `../PLAN.md`; the hard rules in `../CLAUDE.md`. New to the code? Start with `developer-guide.md`. Platform calls still to verify: `platform-apis.md`.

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
| `src/api/builders/` | Build exact `ApiRequest`s (search, also "linked to" for relations; classification; types) from endpoint config | types |
| `src/api/gateway/` | `ReadOnlyGateway`, allowlist, request log, gateway factory | types, transports |
| `src/api/transports/offline/` | Synthetic data store and a small request interpreter | types |
| `src/api/transports/wafdata/` | Live transport over WAFData, platform config, AMD loader | types |
| `src/engine/` | Pure functions: search, relations through the index, classification reads, board plan, request cache, formulas, datasets, aggregation, visuals, boards | builders, types |
| `src/config-store/` | Parse/validate/save datasets and boards; widget preference adapter | engine |
| `src/export/` | CSV, ZIP, XLSX | engine, types |
| `src/ui/` | Vue components (`ui/report/` is the report editor) | engine, config-store, export, gateway (types) |
| `src/main.ts`, `src/widget.ts` | Entries: standalone and 3DDashboard | ui, gateway, config-store, config |

ESLint (`eslint-plugin-boundaries`) enforces this table; `scripts/static-scan.mjs` enforces the network and write rules (§5).

## 3. Data flow

0. **Only indexed data.** `engine/schema.ts usableSchema` keeps only attributes flagged `indexed`, plus classification attributes. The search selects, filters and sorts on indexed attributes only (a dataset filter on anything else is a dataset problem, never a request).
1. **Search.** `engine/search.ts` turns conditions into a search body and pages through results (`pageSize`, capped by `maxRowsPerRefresh`).
2. **Relations through the index.** `engine/expand.ts followViaIndex` follows up to `maxExpandDepth` relationships (Issue → Change Action → affected/realized items) with searches "objects linked to any of these ids" (`linkedTo`), one per batch of `relatedBatchSize` ids. Each (object, relationship) is followed once per run.
2b. **Classification attributes.** Indexed ones come with the search. Others are read per object (`engine/classification.ts`), only when used, at most `maxClassificationReads` objects per refresh; above that the run stops with a message asking for a filter.
3. **Dataset.** `engine/run-dataset.ts` runs search + relations + classification reads, evaluates calculated fields (`engine/formula.ts`, a hand-written parser and evaluator; no `eval`), applies the row filter, then either returns rows or a summary (`engine/aggregate.ts`: group by with date buckets, measures with their own condition and date, pivot).
4. **Visual.** `engine/visual.ts` turns the dataset rows into KPI, chart, table or pivot data after board filters and cross-filters, and gives the rows behind any point (`drillRows`).
5. **UI.** Charts use ECharts 6 (tree-shaken, canvas). Every chart has a data list with the same numbers.

**Report visuals (M7).** A visual built in the report editor keeps its wells in `VisualDef.report` (root object type or dataset, axis, values, legend, filters, columns). `engine/model.ts` lists the fields: the root's own, then those of objects one or two relationships away (field ids like `resolvedBy_state`). `engine/report.ts` compiles the wells into a dataset (root search + one related field with output `each` per related field used) and the visual's group, measures, series and condition (filters become formulas in the engine's own language). Output `each` gives one row per related object; measures count each object once (by `$id`, and by the related object for related values) and drill-downs list each object once. The board works out a plan first (`engine/board-plan.ts`): only the fields that visuals, board filters and the drill-down list use; one root search per object type shared by every report visual of that type; and the visuals' filters pushed into that search (an OR of each visual's filters on indexed attributes, only when every visual of the type has one). It runs the open tab only; `engine/request-cache.ts` keeps answers for `cacheSeconds`, Refresh empties the cache at most once per `minRefreshSeconds`, and while editing, runs wait for a short pause.

## 4. Configuration and settings

- `config/endpoints.json`, `config/app.json`, `config/platform.json`: build-time JSON, strictly validated at start-up.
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

## 6. Build

- `npm run build` = type check, `vite build` (→ `dist/index.html`, with a strict CSP meta: `connect-src 'none'`), `vite build --mode widget` (→ `dist/widget.html`, policy set by the web server), then `scripts/check-dist.mjs`: exactly these two files, no external references, no module chunks; the CSP check for `index.html`.
- `vite-plugin-singlefile` inlines all JS and CSS. System fonts only.

## 7. The 3DDashboard entry (`src/widget.ts`)

1. Without the UWA `widget` object: offline app with a banner (the file was opened outside 3DDashboard).
2. With it: wait for `onLoad`, switch storage to widget preferences.
3. If `liveProblems()` reports anything (flag off, `TODO_VERIFY` left): offline app with a banner naming the reason.
4. Otherwise load WAFData through the dashboard's AMD `require`, build the live gateway, mount in Live mode. On error: offline with an error banner.

**To verify in the platform spike:** the `widget` object and its `onLoad` event, `widget.getValue/setValue` and their size limits, the AMD `require` and module name, WAFData option names and response handling, the search response shape (including the `linkedTo` question and `linkedFrom` answer, and which index fields hold relationships and classification attributes) and the classification response against `src/api/types.ts`, how the type schema says which attributes are indexed, and the three endpoint paths.

## 8. Testing

| Suite | Where | What |
| --- | --- | --- |
| Read-only | `tests/readonly/` | Gateway rules, endpoint config, builders through the gateway, red-team requests, live transport with a fake WAFData, preference adapter, static scan |
| Unit | `tests/unit/` | Engine, formulas, aggregation, visuals, boards, exports, synthetic data, config store, smoke mount |
| End-to-end | `tests/e2e/` | Playwright on `file://dist/index.html` and `dist/widget.html` with a fake dashboard host |

CI (`.github/workflows/ci.yml`) runs typecheck, lint + static scan, unit tests, build and e2e on every push.

## 9. Known limits

- Relations are followed through the index with batched searches; whether the platform's index can answer "linked to these ids" (and in which field) is to be verified in the platform spike.
- Classification attributes that are not indexed cost one database read per object; above `maxClassificationReads` objects a report must be filtered first. Asking for such attributes to be indexed removes the reads.
- Space relations (M10): the relation names, whether the index holds space assignments, implement relations and the part–volume link, and the drag format for the native client (3DXContent, `envId`, `contextId`) are illustrative until the platform spike. Drag only hands data to the browser (`dataTransfer`); nothing is sent to the platform.
- Everything runs in memory in the browser; `maxRowsPerRefresh` (5,000) keeps it responsive.
- No server-side caching or scheduling: a board is computed when opened or refreshed.
