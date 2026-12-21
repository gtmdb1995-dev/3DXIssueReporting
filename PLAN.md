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
 pivot, calc fields)     into ApiRequest[])    GET only (R2026x),    └─ WafDataTransport       ← later (on-prem)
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
- A schema (concepts, attributes, data types `string|number|date|enum|person|bool`, enum values) is part of the data set and answers the schema request.

### 4.3 What the data must contain (for the low-code test reports)

Open and closed items, overdue items, Issues without a CA, CAs without affected items, every maturity state, and created dates spread over 12+ months.

Attribute names, maturity states and relationship names are **illustrative**. In the platform spike they are aligned with the real names of our release in configuration, not in engine or UI code.

---

## 5. Request builders (the "API calls")

The request builders turn a `QuerySpec` into the platform calls. Endpoints live in **`config/endpoints.json`** (method, service) and their paths in **`config/platform-values.json`** (every value to verify, one file), not in code. *As built (R2026x):* they are the documented 3DSpace services (Issue `dsiss`, Change Action `dslc`, Engineering `dseng`), all `GET`, behind a `TODO_VERIFY/` prefix until the platform spike has called them. Details, costs and open points: `docs/platform-api-findings.md`.

```jsonc
// config/endpoints.json (excerpt): which calls, all GET on 3DSpace
{ "issueSearch": { "service": "3dspace", "method": "GET" }, "issueRead": { "service": "3dspace", "method": "GET" } }
// config/platform-values.json (excerpt): documented R2026x paths, still locked by the TODO_VERIFY/ prefix
{ "endpoints": { "issueSearch": { "_what": "...", "_howToCheck": "...", "path": "TODO_VERIFY/resources/v1/modeler/dsiss/issue/search" } } }
```

Builders:
- `buildSearchRequest(concept, page)`: `$searchStr` (optional), `$top`, `$skip` (page size configurable, default 100, max 1000; hard cap per refresh, default 5,000). The platform search takes no filter or sort: the engine applies those after reading (`engine/query.ts`).
- `buildReadRequest(concept, id, fields)`: one object, with relationship blocks via `$fields` (e.g. Issue `resolvedBy`, Change Action `proposedChanges`).
- The schema is not loaded: it is the model in `src/api/platform-model.ts`. Relationships are followed by `engine/reader.ts` (out: read with `$fields`; in: reverse index over the `from` objects).

The offline transport must support exactly these request kinds. Any other request → error "not supported offline", so gaps show up early.

---

## 6. Read-only guarantee (testable offline)

- `ReadOnlyGateway` is the **only** module allowed to call a transport (enforced by an ESLint rule: no imports of transports outside the gateway).
- Allowed: `GET` to allowlisted paths; `POST` only to endpoints flagged `"readOnly": true` (none in use since the R2026x rework).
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
├─ THIRD_PARTY.md            # bundled libraries, versions, licences
├─ index.html, widget.html   # page templates: standalone (src/main.ts) and 3DDashboard (src/widget.ts)
├─ vite.config.ts            # widget build: two readable single-file pages in dist/
├─ vite.node.config.ts       # Node.js build of the passport login (dist-node/)
├─ .env.example              # passport login settings (placeholders; .env is git-ignored)
├─ config/
│  ├─ endpoints.json         # the only endpoints the gateway allows (method, service)
│  ├─ platform-values.json   # defaults of the values to verify (TODO_VERIFY); real ones in the widget settings
│  ├─ platform.json          # the WAFData module, timeout, preference cap
│  ├─ app.json               # transport, live lock, page size, caps
│  └─ reports/               # team reports (boards + datasets) shipped with the widget
├─ data-local/               # never committed – .gitignored
├─ examples/                 # example board and datasets (synthetic), used by tests
├─ src/
│  ├─ main.ts                # standalone entry (index.html)
│  ├─ widget.ts              # 3DDashboard entry (widget.html)
│  ├─ ui/                    # boards, datasets, report editor, request inspector
│  ├─ engine/                # queries, filters, formulas, aggregate, visuals, decks
│  ├─ api/
│  │  ├─ types.ts            # ApiRequest, ApiResponse
│  │  ├─ platform-model.ts   # concepts, attributes, relationships and their endpoints
│  │  ├─ platform-mapping.ts # platform response ↔ engine objects
│  │  ├─ builders/           # search and read request builders
│  │  ├─ gateway/            # ReadOnlyGateway + allowlist (passport.ts: Node.js only)
│  │  └─ transports/
│  │     ├─ offline/         # synthetic data set, in-memory store, request interpreter
│  │     ├─ wafdata/         # live, inside 3DDashboard (locked by liveTransportEnabled)
│  │     └─ passport/        # Node.js login through 3DPassport (not in the widget pages)
│  ├─ config-store/          # boards/datasets JSON, team reports, widget preferences
│  └─ export/                # CSV, XLSX, PowerPoint
├─ scripts/                  # check-dist, output-notes (map + API list in the output),
│                            # widget-preferences (the widget settings), static-scan,
│                            # security-package, passport-check
├─ test/                     # committed test build of the two pages (see test/README.md)
├─ tests/
│  ├─ unit/
│  ├─ readonly/              # gateway red-team tests + static scan
│  └─ e2e/                   # Playwright on file://dist/index.html
└─ docs/
   ├─ user-guide.md
   ├─ demo-script.md
   ├─ admin-install.md
   ├─ technical-design.md
   ├─ platform-api-findings.md
   ├─ security-readonly.md
   └─ archive/              # superseded briefs, kept for reference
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
*As built:* the live transport is locked twice (`liveTransportEnabled: false` and any `TODO_VERIFY` path or URL, `config/platform.json` holds the service URLs). *Update 2026-12-21:* the platform values are widget settings that the admin fills in on the platform (no rebuild, nothing real in git); the build allows live (`liveTransportEnabled: true`), and the widget stays locked until its *Live connection* setting is on, every address and path is filled in without `TODO_VERIFY`, and a security context is set. The owner approved one narrow write exception: the widget saves its own boards and datasets as two widget preferences, size-capped, through `src/config-store/widget-preferences.ts` only (CLAUDE.md rule 1, scan rule `preference-write`). Docs in `docs/`; `npm run security-package` assembles the package and fails if anything is missing or the scan finds anything.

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

**M9 – Login with user name and password (3DPassport, Node.js)**
From the original brief (`docs/archive/passport-login-brief.md`), login part only (the Zone Query part is out of scope). The owner approved the change to the hard rules in CLAUDE.md (rules 1–6) for this.
*As built:* `src/api/transports/passport/`: `ThreeDXClient` (cookie session, `SecurityContext` header, automatic login, re-login after 401, retry on 502/503, 60 s timeout), pluggable `AuthenticationProvider` with `CasPassportProvider`, config from environment variables, pino logging with redaction. `src/api/gateway/passport.ts`: `createPassportGateway` (same locks as the live widget) and `checkPassportLogin`. `npm run passport:check` tests a real login. Tests in `tests/readonly/passport.test.ts`. To verify on our release: CAS paths, cookie name, `SecurityContext` format.

**M10 – PowerPoint export for meetings (escalation, Change Control Board)**
Decision: no hard-coded meeting exports (goal 7, low-code). A deck is made from a board; the standard meetings are team reports in `config/reports/` with deck settings, so users copy and adapt them like any other report.
1. *Board → deck (done, step 1).* `src/export/pptx.ts`: own PPTX writer on the existing ZIP writer (no library, no network, deterministic; no `docProps/core.xml`, whose Dublin Core namespace URLs the static scan forbids). `src/export/board-deck.ts`: pure layout: cover (board, date, filters), per tab an overview slide (KPI tiles + first two charts), other charts one per slide as PNG (drawn off-screen by `src/ui/boards/chart-image.ts`), tables paginated (14 rows, 10 slides max, highlights keep their icon). "PowerPoint" button on the board. Tests: `tests/unit/pptx.test.ts`, `tests/e2e/pptx.spec.ts`.
2. *Deck settings on a board (done, step 2).* Optional `deck` block in the board JSON: `skip` (visual ids left out), `tableRows`, `maxTableSlides`, and `rowSlides` (one slide per row of a table visual: title columns as slide title, the other columns as "Field | Value", highlights kept). Types and checks in `src/engine/deck.ts` (`describeDeck` in `board.ts`, part of `describeBoard`), parsing in `src/config-store/boards.ts`, layout in `src/export/board-deck.ts`, editor `src/ui/boards/DeckSettingsEditor.vue` (settings of deleted visuals are dropped). Tests: `tests/unit/deck-settings.test.ts`, `tests/e2e/pptx.spec.ts`.
3. *Standard meeting decks as team reports (done, step 3).* `std-1-change-control-board.json`: one slide per agenda item, the long item table left out of the deck. New `std-7-escalations.json`: Issues with the **Escalation** switch on, not Closed and past their due date (the owner's definition), with days overdue, context, reported-against items and the resolving Change Action; one slide per Issue. The switch is a new Issue attribute `escalated` (bool), read from `TODO_VERIFY:Escalation` until the spike (see `docs/platform-api-findings.md` item 12); the synthetic data sets it on its own random stream, so no other synthetic value changed.
*Review and structure (done).* Code review fixes: settings follow the visuals on every edit (a table that becomes a chart loses its row slides, so Save is never blocked; a left-out table loses them too), KPI tiles continue on a second overview slide after three rows, table pages and row fact sheets break on the estimated height of wrapped rows, and the button shows "Preparing…". Modules: `src/engine/deck.ts` (types, limits, checks and the pure edits the panel and the board editor share; `describeDeck` in `board.ts` calls it), `src/export/xml.ts` (escaping shared by XLSX and PPTX), `src/export/slide-parts.ts` (shapes, cells, row height) ← `table-slides.ts` (paged tables, row fact sheets) ← `board-deck.ts` (the plan per tab), `src/ui/boards/pptx-export.ts` (computes the visuals, draws the charts, downloads; `BoardsView.vue` only calls it). Tests: `tests/unit/deck-edit.test.ts`.
4. *Later, if wanted:* native (editable) PowerPoint charts instead of pictures; a company slide template (colours, logo) configured in `config/`.
*Done when:* both meeting decks come out of team reports with no code specific to a meeting, and every step has unit and e2e tests.

**Later – Platform spike (on the on-premise test environment)**
Verify the endpoint templates, enable `wafdata`, compare live responses with offline responses, register as an Additional App for a pilot group.

---

## 10. Information to collect before or while building

- Which **relationships** matter (decided: Issue → reported against, Issue → resolved by CA, CA → affected items, CA → realized items) and their real names in our release.
- The real **maturity states** and attribute names of Issue and Change Action in our release (to align the synthetic names in the platform spike).
- Platform **release/FD level**, to verify the endpoint templates later.
- The first **5–10 reports** users will build themselves, to check the low-code builders cover them.
- Approval to use the listed **libraries** (licences) and any internal coding standards.
