# Insight Widget – Offline-first build plan

A read-only reporting widget for 3DEXPERIENCE (3DDashboard), built so it can be developed and demoed **without any connection to the platform**:

- The widget builds the **real API requests** (3DSearch / REST modeler calls) exactly as it will in production.
- In **offline mode**, those requests are not sent. An *offline transport* answers them from a **built-in synthetic data set** (no Excel import, no files to load).
- The build output is a **single `index.html`** that runs by double-clicking it from a local folder (no web server, no internet).
- Later, the same code runs as a 3DDashboard widget on the on-premise server by switching the transport to WAFData.

---

## 1. Goals and non-goals

**Goals**
1. Users pick a concept (type), fields, relationships and filters → build datasets.
2. Users build visuals (KPI, bar, stacked bar, line, donut, table, pivot) and arrange them on boards.
3. Every data access is expressed as an HTTP request object that passes the **read-only gateway**.
4. Works fully offline on the built-in synthetic data set; switchable to the live platform without changing UI or engine code.
5. Hostable from a local folder (`file://`) and, later, from the on-premise web server.
6. **First target concepts: Issue and Change Action** (with their related items). Other concepts (e.g. steel plates) come later and must need no engine or UI code change.
7. **Low-code reporting.** Users set up every report themselves in the UI (dataset → visual → board). No report is hard-coded; example reports are test cases, not features.

**Non-goals (for now)**
- Connecting to the live platform (only the transport stub and request builders are made).
- Any write, update or delete to 3DEXPERIENCE — ever.
- Multi-user sharing of boards (later: 3DDashboard widget preferences).

---

## 2. Key design decision: one request pipeline, two transports

```
UI (boards, builders)
   │  QuerySpec  (concept, fields, filters, relations, aggregation)
   ▼
Analytics engine  ──►  Request builder  ──►  ReadOnlyGateway  ──►  Transport
(group/aggregate/       (turns QuerySpec      (allowlist, GET/       ├─ OfflineTransport       ← now
 pivot, calc fields)     into ApiRequest[])    search-POST only,     └─ WafDataTransport       ← later (on-prem)
                                               logs every call)
```

- **`ApiRequest`** = `{ method, service, path, query, body, purpose }`. It is the exact call the live widget would make.
- **`ReadOnlyGateway`** checks every `ApiRequest` before any transport sees it: method allowed, path matches the allowlist, no CSRF token header, then logs it.
- **`OfflineTransport`** interprets the request (e.g. "search type X with predicates Y, page 2") and answers it from the built-in synthetic data set in the **same response shape** the platform returns.
- **`WafDataTransport`** (stub now) will call `WAFData.authenticatedRequest` with the same `ApiRequest`.
- A **Request inspector** panel shows every generated call (method, URL, body, response size, time). It doubles as evidence for the security review.

Because the engine only ever sees responses from the gateway, switching to the platform is a config change: `transport: "offline" | "wafdata"`.

---

## 3. Running from a local folder

Opening a page via `file://` has browser restrictions. Design around them:

| Constraint | Solution |
| --- | --- |
| ES module scripts don't load from `file://` in Chrome/Edge | Bundle everything into **one `index.html`** (Vite + `vite-plugin-singlefile`): inline JS and CSS |
| `fetch()` of local files is blocked | The synthetic data set is **generated in code** inside the bundle; nothing is loaded from disk |
| No internet allowed / security review | **No CDN, no web fonts, no telemetry.** All libraries bundled; system fonts only |
| `localStorage` on `file://` is unreliable and shared | Boards and datasets saved by **Export / Import JSON** files; `localStorage` only as best-effort autosave |
| Later: hosted on the on-premise server | Same bundle; add a widget entry (`widget.html`) that reads/writes settings via widget preferences |

Deliverable check: copy `dist/` to any folder or network share → double-click `index.html` → it works with no network.

---

## 4. Synthetic data set (offline data source)

There is **no Excel or CSV import**. Offline, the transport answers from a synthetic data set that is generated in code (`src/api/transports/offline/synthetic/`) and bundled into `index.html`.

### 4.1 Generation

- **Deterministic:** a seeded random generator, so the same seed and "as of" date always give the same data (tests use a fixed date; the app uses today, so "open" and "overdue" look realistic).
- **Fictional only:** generic people ("Demo User 01"), generic item names. Never real object names or values (CLAUDE.md rule 5).

### 4.2 Concepts, attributes and relationships

- `Issue`: id, name, title, maturity state, priority, owner, created, due date, closed date.
- `Change Action`: id, name, title, maturity state, severity, responsible, created, due date, completed date.
- `Item`: the Engineering Items / documents the other two point to (id, name, title, revision, item type, maturity state, mass, so there is a number to sum).
- Relationships (both directions can be followed):
  - `reportedAgainst`: Issue → Item
  - `resolvedBy`: Issue → Change Action
  - `affectedItem`: Change Action → Item
  - `realizedItem`: Change Action → Item (the next revision of an affected item)
- Space relations (M10, illustrative names, `TODO_VERIFY`): `Logical System`, `Logical Part` (the instance identifier, e.g. `100A001`), `Design Space` (Design Space Reference), `Physical Volume`, `Physical Part`, `Catalog Part`, with
  - `inSystem`: Logical Part → Logical System
  - `spaceAssignment`: Logical Part → Design Space (the intended space)
  - `intendedPart`: Logical Part → Catalog Part (the intended part)
  - `implementRelation`: Logical Part → Physical Part
  - `inVolume`: Physical Part → Physical Volume (the volume somewhere between the part and its system in the physical tree)
  - `volumeSpace`: Physical Volume → Design Space
- A schema (concepts, attributes, data types `string|number|date|enum|person|bool`, enum values) is part of the data set and answers the schema request.

### 4.3 What the data must contain (for the low-code test reports)

Open and closed items, overdue items, Issues without a CA, CAs without affected items, every maturity state, and created dates spread over 12+ months.

Attribute names, maturity states and relationship names are **illustrative**. In the platform spike they are aligned with the real names of our release in configuration, not in engine or UI code.

---

## 5. Request builders (the "API calls")

The request builders turn a `QuerySpec` into the platform calls. Endpoint paths live in **`config/endpoints.json`**, not in code, because they must be verified against our release in the Phase 1 platform spike.

```jsonc
// config/endpoints.json  – placeholders, VERIFY against your release's developer docs
{
  "search":   { "service": "3dsearch", "method": "POST", "path": "TODO_VERIFY/search",  "readOnly": true },
  "classification": { "service": "3dspace", "method": "GET", "path": "TODO_VERIFY/{type}/{id}/classification" },
  "typeInfo": { "service": "3dspace",  "method": "GET",  "path": "TODO_VERIFY/types" }
}
```

Builders to implement:
- `buildSchemaRequests()`: list concepts and attributes.
- `buildSearchRequests(spec, page)`: type, predicates, selected attributes, paging (page size configurable, default 100; hard cap per refresh, default 5,000).
- Relations are followed **through the index** (M9): a search with `linkedTo` ("objects of type X linked via R to any of these ids"), one search per batch of ids, max depth 2, in either direction (e.g. Issue → CA via `resolvedBy`, and CA → its Issues in reverse). The index fields that hold relationships are `TODO_VERIFY`.
- `buildClassificationRequest(type, id, attributes)`: classification attributes that are not indexed, one object per call, only when used and capped per refresh (M9).

The offline transport must support exactly these request kinds. Any other request → error "not supported offline", so gaps show up early.

---

## 6. Read-only guarantee (testable offline)

- `ReadOnlyGateway` is the **only** module allowed to call a transport (enforced by an ESLint rule: no imports of transports outside the gateway).
- Allowed: `GET` to allowlisted paths; `POST` only to endpoints flagged `"readOnly": true` (search).
- Rejected: `PUT`, `PATCH`, `DELETE`, any non-allowlisted path, any request carrying a CSRF/security-token header.
- The widget never calls a token or CSRF endpoint.
- **Tests:**
  - unit tests per rule;
  - a "red team" test that tries every forbidden method and path;
  - a static scan in CI that fails if the source contains `PUT`/`PATCH`/`DELETE` request construction or `fetch(` / `XMLHttpRequest` outside the transport folder.

---

## 7. Tech stack (all bundled, no runtime downloads)

| Purpose | Choice | Licence (verify) |
| --- | --- | --- |
| Language | TypeScript | – |
| Build | Vite + `vite-plugin-singlefile` | MIT |
| UI | Vue 3 (matches Dassault's widget samples) | MIT |
| Charts | Apache ECharts (tree-shaken, canvas only) | Apache-2.0 |
| XLSX / CSV export | Own small writer in `src/export/` (no library) | – |
| Grid / table | Plain table with virtual scrolling, or a small MIT grid | MIT |
| Tests | Vitest (unit), Playwright (opens `dist/index.html` via `file://`) | Apache-2.0 / MIT |
| Lint | ESLint + `eslint-plugin-boundaries` (or similar) for module boundaries | MIT |

Keep a `THIRD_PARTY.md` listing every runtime dependency, its version and licence. This is an input to the security review.

---

## 8. Repository layout

```
insight-widget/
├─ CLAUDE.md                 # rules for Claude Code
├─ PLAN.md                   # this file
├─ THIRD_PARTY.md
├─ config/
│  ├─ endpoints.json         # request templates (TODO_VERIFY)
│  └─ app.json               # transport: "offline" | "wafdata", page size, caps
├─ data-local/               # never committed – .gitignored
├─ src/
│  ├─ main.ts                # standalone entry (index.html)
│  ├─ widget.ts              # 3DDashboard entry (later)
│  ├─ ui/                    # boards, dataset builder, visual builder, inspector
│  ├─ engine/                # QuerySpec, filters, joins, aggregate, pivot, calc fields
│  ├─ api/
│  │  ├─ types.ts            # ApiRequest, ApiResponse
│  │  ├─ builders/           # schema, search, expand request builders
│  │  ├─ gateway/            # ReadOnlyGateway + allowlist
│  │  └─ transports/
│  │     ├─ offline/         # synthetic data set, in-memory store, request interpreter
│  │     └─ wafdata/         # stub; throws "not enabled" until Phase 6
│  ├─ config-store/          # boards/datasets JSON, import/export, autosave
│  └─ export/                # CSV, XLSX, PNG of visuals
├─ tests/
│  ├─ unit/
│  ├─ readonly/              # gateway red-team tests + static scan
│  └─ e2e/                   # Playwright on file://dist/index.html
└─ docs/
   ├─ user-guide.md
   ├─ admin-install.md
   ├─ technical-design.md
   └─ security-readonly.md
```

---

## 9. Milestones for Claude Code

Each milestone ends with passing tests and a working `dist/index.html`.

**M0 – Scaffold (½ day)**
Vite + Vue + TS, single-file build, ESLint boundaries, Vitest, Playwright, `.gitignore` with `data-local/`.
*Done when:* `npm run build` → `dist/index.html` opens from `file://` and shows "Hello".

**M1 – Core types and gateway**
`ApiRequest`/`ApiResponse` types, `config/endpoints.json`, `ReadOnlyGateway` with allowlist and logging, read-only test suite and static scan.
*Done when:* every forbidden call is rejected in tests; CI scan fails on a planted `DELETE`.

**M2 – Synthetic data set**
Seeded generator for Issues, Change Actions and Items with the four relationships (§4), schema, and an in-memory store indexed by id and by relationship in both directions.
*Done when:* the data set is deterministic, referentially consistent, lifecycle-consistent (dates and states agree) and contains everything §4.3 lists, all proven by tests.

**M3 – Offline transport and request builders**
Schema, search (filters, paging, attribute selection) and expand builders; the offline interpreter answers them from the in-memory store in platform-like response shapes; Request inspector panel.
*Done when:* a QuerySpec produces visible API calls in the inspector and the correct rows come back.

**M4 – Dataset builder and engine**
Concept picker, fields, filters (AND/OR groups), relationship follow (depth 2, both directions), relationship filters ("has / has no related …", count of related), group/aggregate/pivot, date bucketing (week/month/quarter), calculated fields via a formula editor (e.g. `daysOpen = today() - created`, `overdue = dueDate < today() and state != "Closed"`), preview with count.
*Done when:* these example datasets can be built **in the UI only** (no code change) from the synthetic data set, saved as JSON and reloaded:
- open Issues and CAs per maturity state and priority/severity;
- days open and overdue count per owner/responsible;
- Issues created vs. closed per month;
- Issues without a CA, and CAs with their number of affected and realized items.

**M5 – Visuals, boards, export**
Visual builder (KPI, bar, stacked bar, line, donut, table, pivot), board layout with tabs and board filters, cross-filtering, drill-down table, export CSV/XLSX/PNG, save/load boards as JSON.
*Done when:* a user can build, in the UI only, an "Issues & Change Actions" board from the M4 example datasets (KPI tiles, state bar, overdue table, monthly trend, drill-down from CA to its affected items), and the board survives export → import.

**M6 – Platform readiness (no connection yet)**
`WafDataTransport` implemented behind the flag (disabled), `widget.html` entry, widget preference storage adapter, docs drafted (user, admin, technical, security).
*Done when:* the security review package can be assembled from repo contents.
*As built:* the live transport is locked twice (`liveTransportEnabled: false` and any `TODO_VERIFY` path or URL, `config/platform.json` holds the service URLs). The owner approved one narrow write exception: the widget saves its own boards and datasets as two widget preferences, size-capped, through `src/config-store/widget-preferences.ts` only (CLAUDE.md rule 1, scan rule `preference-write`). Docs in `docs/`; `npm run security-package` assembles the package and fails if anything is missing or the scan finds anything.

**M7 – Report editor (Power BI-like)**
Build visuals by picking a type and dragging or clicking fields onto wells (X-axis, Values, Legend, Filters, Columns), with one field list that holds the root object type and the objects one or two relationships away. Datasets stay for calculated fields ("Datasets (advanced)") and can be the root of a report.
*Done when:* a report with KPI tiles, a stacked bar, a chart on a field two objects away and a table is built with clicks and drags only, and its numbers match the M5 example board (`tests/e2e/report.spec.ts`).
*As built:* `src/engine/model.ts` (field list), `src/engine/report.ts` (wells → dataset + visual), related output `each` (one row per related object; measures and drill-downs still count each object once), `src/ui/report/ReportPane.vue`. Every field from every root only reads (`tests/readonly/report-fields.test.ts`).

**M8 – Team reports, checks, drill-through, Top N and thresholds, single-visual widget**
Ideas taken from the TECHNIA Helium / Value Components comparison, without their XML configuration or server install. Everything stays client-side, bundled and read-only.
1. *Team reports.* Report files (the normal export JSON) placed in `config/reports/` are bundled into the build (works from `file://`). They show under "Team reports" with a status (`active` or `draft`, drafts only with "Show drafts"), an owner and a description; users open them read-only and click "Copy to my reports". `src/config-store/library.ts`.
2. *Checks with clear messages.* `src/engine/validate.ts` checks a board and its datasets against the schema: unknown object types and fields (with "did you mean"), filter values that do not exist, missing datasets, drill-through targets. Used on import (the import shows the problems instead of failing silently) and for team report files (a broken file is listed with its problems; a unit test fails CI on any problem in `config/reports/`).
3. *Drill-through.* A visual can drill through to another tab: clicking a point opens that tab filtered to exactly the objects behind the point (by object id), with a "Back" chip.
4. *Top N and thresholds.* Bar, stacked bar and donut can show the top N categories plus "Other" (clickable). KPI tiles can have a target with warning/critical levels (icon + label + colour). Table visuals can highlight cells by rule (e.g. due date before today → critical).
5. *Single-visual mode.* "Show only this visual" pins one visual of a saved report; the widget then shows just that visual (with the report's filters), so a 3DDashboard can be built from several small Insight widgets. The pin is kept in the boards setting (the existing `insightBoards` preference; no new preference).
*Done when:* each item has unit tests and an e2e test (`tests/e2e/m8.spec.ts`), docs are updated, and build, lint, unit, read-only and e2e tests pass.

**M9 – Index-only reading, classification attributes, lower load**
- Data is read from the search index only. Attributes carry `indexed`; anything that is neither indexed nor a classification attribute is dropped from the schema the widget uses (`engine/schema.ts usableSchema`). Search filters and sorts only on indexed attributes (the offline index refuses others with 400).
- Relations through the index: `linkedTo` searches, one per batch of `relatedBatchSize` (100) ids, replace the per-object `object`/`expand` reads, which are removed.
- Classification attributes: indexed ones come with the search; the others are read per object (`classification` endpoint), only when a visual, filter or column uses them, at most `maxClassificationReads` (500) objects per refresh, else the run stops and asks for a filter.
- Boards (`engine/board-plan.ts`): only the fields that are used; one search per object type shared by all visuals; visual filters go into that search when every visual of that type has one; only the open tab runs; answers kept `cacheSeconds` (300) (`engine/request-cache.ts`); Refresh at most once per `minRefreshSeconds` (60); while editing, runs wait for a pause.
- Demo report: 1,254 calls (1,236 per-object reads) → 22 index searches for all three tabs; a tab seen before sends nothing.

*Done when:* `tests/unit/database-load.test.ts`, builder and gateway tests for the new requests, `tests/e2e/load.spec.ts`, and all earlier tests pass with the same report numbers.

**M10 – Space relations and drag to the native client** (branch `claude/space-relations`)
- New tab **Spaces** (`ui/spaces/SpacesView.vue`, `engine/space-report.ts`): each logical part against its intended space (logical) and where its physical part is (physical), read through the index only (one search per concept and relation batch, no per-object reads).
- Status per logical part: *Placed in intended space*, *Wrong space*, *Placed, under no volume*, *Implement relation missing* (a physical part with the same instance identifier exists but has no implement relation), *Not placed*, *No intended space*.
- Reports: status tiles, a matrix *parts per intended space × status*, and a list with search, system filter and CSV export. Clicking a tile or a matrix cell filters the list.
- Drag to the native client (`engine/drag-payload.ts`): for a part that is not placed, the intended catalog part can be dragged; the widget only hands over a 3DXContent payload (object id, type, name) plus the volume to drop it under. Inserting is done by the native client under the user's own account; the widget writes nothing. The payload format, `envId` and `contextId` are `TODO_VERIFY`.
- Demo report **Space demo** (`ui/demo-board.ts spaceDemoBoard`), built only from report visuals (fields in wells), with three tabs: *Logical design* (parts, without intended space or catalog part, per intended space by system, by kind, intended catalog parts), *Physical placement* (parts under no volume, without implement relation, a pivot of intended space (logical) × actual space (physical) that starts from the physical part so it stays within two relation steps, parts per volume) and *To place* (logical parts without an implement relation, with their intended catalog part). Its numbers match the Spaces tab (`tests/unit/demo-board.test.ts`, `tests/e2e/spaces.spec.ts`).
- Synthetic data: 5 systems, 7 design spaces, ~90 logical parts, generated from its own seed so the earlier data and report numbers are unchanged.
*Done when:* `tests/unit/space-report.test.ts` (status of every part checked against the store, call count, exact drag payload) and `tests/e2e/spaces.spec.ts` pass with all earlier tests.

**Later – Platform spike (on the on-premise test environment)**
Verify the endpoint templates, enable `wafdata`, compare live responses with offline responses, register as an Additional App for a pilot group.

---

## 10. Information to collect before or while building

- Which **relationships** matter (decided: Issue → reported against, Issue → resolved by CA, CA → affected items, CA → realized items) and their real names in our release.
- The real **maturity states** and attribute names of Issue and Change Action in our release (to align the synthetic names in the platform spike).
- Platform **release/FD level**, to verify the endpoint templates later.
- The first **5–10 reports** users will build themselves, to check the low-code builders cover them.
- For M10: the real names of the space assignment, intended part, implement relation and volume relations; whether the index holds them; how the volume level between part and system is found; and the 3DXContent drag format (`envId`, `contextId`, `serviceId`) the native client accepts.
- Approval to use the listed **libraries** (licences) and any internal coding standards.

---

## 11. Kick-off prompt for Claude Code

> Read `PLAN.md` and `CLAUDE.md`. Start with milestone M0, then M1. Before writing code for a milestone, list the files you will create and the tests that prove it is done. Stop after each milestone and summarise what works and what is open.
