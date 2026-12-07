# Insight Widget – Offline-first build plan

A read-only reporting widget for 3DEXPERIENCE (3DDashboard), built so it can be developed and demoed **without any connection to the platform**:

- The widget builds the **real API requests** (3DSearch / REST modeler calls) exactly as it will in production.
- In **offline mode**, those requests are not sent. An *offline transport* answers them from an **Excel export** of the platform.
- The build output is a **single `index.html`** that runs by double-clicking it from a local folder (no web server, no internet).
- Later, the same code runs as a 3DDashboard widget on the on-premise server by switching the transport to WAFData.

---

## 1. Goals and non-goals

**Goals**
1. Users pick a concept (type), fields, relationships and filters → build datasets.
2. Users build visuals (KPI, bar, stacked bar, line, donut, table, pivot) and arrange them on boards.
3. Every data access is expressed as an HTTP request object that passes the **read-only gateway**.
4. Works fully offline on Excel exports; switchable to the live platform without changing UI or engine code.
5. Hostable from a local folder (`file://`) and, later, from the on-premise web server.
6. **First target concepts: Issue and Change Action** (with their related items). Other concepts (e.g. steel plates) come later and must need no code change, only a mapping profile.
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
(group/aggregate/       (turns QuerySpec      (allowlist, GET/       ├─ OfflineExcelTransport  ← now
 pivot, calc fields)     into ApiRequest[])    search-POST only,     └─ WafDataTransport       ← later (on-prem)
                                               logs every call)
```

- **`ApiRequest`** = `{ method, service, path, query, body, purpose }`. It is the exact call the live widget would make.
- **`ReadOnlyGateway`** checks every `ApiRequest` before any transport sees it: method allowed, path matches the allowlist, no CSRF token header, then logs it.
- **`OfflineExcelTransport`** interprets the request (e.g. "search type X with predicates Y, page 2") and answers it from the loaded workbook in the **same response shape** the platform returns.
- **`WafDataTransport`** (stub now) will call `WAFData.authenticatedRequest` with the same `ApiRequest`.
- A **Request inspector** panel shows every generated call (method, URL, body, response size, time). It doubles as evidence for the security review.

Because the engine only ever sees responses from the gateway, switching to the platform is a config change: `transport: "offline" | "wafdata"`.

---

## 3. Running from a local folder

Opening a page via `file://` has browser restrictions. Design around them:

| Constraint | Solution |
| --- | --- |
| ES module scripts don't load from `file://` in Chrome/Edge | Bundle everything into **one `index.html`** (Vite + `vite-plugin-singlefile`): inline JS and CSS |
| `fetch()` of local files is blocked | User loads the Excel with a **file picker or drag-and-drop** (FileReader works on `file://`) |
| No internet allowed / security review | **No CDN, no web fonts, no telemetry.** All libraries bundled; system fonts only |
| `localStorage` on `file://` is unreliable and shared | Boards and datasets saved by **Export / Import JSON** files; `localStorage` only as best-effort autosave |
| Later: hosted on the on-premise server | Same bundle; add a widget entry (`widget.html`) that reads/writes settings via widget preferences |

Deliverable check: copy `dist/` to any folder or network share → double-click `index.html` → load the Excel file → it works with no network.

---

## 4. Excel export input

### 4.1 What we assume

Exports from 3DEXPERIENCE (3DSearch results, tables or structure exports) have a header row of attribute display names and one row per object. Exports differ per app and per release, so the widget **never hard-codes column names**. A mapping step handles this.

### 4.2 Workbook contract (normalised model)

After mapping, the engine works on this model:

- **Objects**: one sheet per concept (e.g. `Change Action`, `Plate`, `Structure Design unit`). Required columns: an **ID** (physical ID or name+revision) and **Type**. All other columns are attributes.
- **Relationships** (optional): either
  - a sheet `Relationships` with columns `fromId`, `relationship`, `toId`, or
  - a parent column in a structure export (`Level` / `Parent`), which is converted into relationships on import.
- **Schema hints** (optional): a sheet `_schema` with `concept`, `attribute`, `displayName`, `dataType` (`string|number|date|enum|person|bool`), `unit`.

### 4.3 Import flow

1. User drops one or more `.xlsx` / `.csv` files.
2. The widget lists sheets → user marks each sheet as a concept (default: sheet name).
3. Column mapping screen: pick the ID column, Type column and (optionally) parent/level column. Data types are inferred, and the user can override them.
4. The mapping is saved as a **mapping profile** (JSON) so the next export of the same kind imports in one click.
5. The data is held in memory only. Nothing is written back to the file.

### 4.4 Sample data

Create **synthetic** sample workbooks in `samples/` (never real exports). Issues and Change Actions come first:
- `issues-change-actions.xlsx`:
  - `Issue`: ID, name, title, type, maturity state, priority, owner, created, due date, closed date.
  - `Change Action`: ID, name, title, type, maturity state, severity, responsible, created, due date, completed date.
  - `Item`: the Engineering Items / documents the other two point to (ID, name, revision, type, maturity state).
  - `Relationships` sheet (`fromId`, `relationship`, `toId`) covering four links:
    - `reportedAgainst`: Issue → Item
    - `resolvedBy`: Issue → Change Action
    - `affectedItem`: Change Action → Item
    - `realizedItem`: Change Action → Item
  - Enough variety for the low-code test reports: open and closed items, overdue items, Issues without a CA, CAs without affected items, dates spread over 12+ months.
- `issues-messy.xlsx`: the same Issue data as a "messy" export (extra header rows, merged title row, Dutch decimal commas and `dd-mm-yyyy` dates, a parent/level structure instead of a `Relationships` sheet) to test mapping robustness.
- Later: `steel-plates.xlsx` (Structure Design units → Plates with thickness, material grade, mass, maturity), to prove a new concept needs only a mapping profile.

Attribute names, maturity states and relationship names in the samples are **illustrative**. They are mapped to the real names of our release by mapping profiles, never by code.

Real exports go in a git-ignored `data-local/` folder.

---

## 5. Request builders (the "API calls")

The request builders turn a `QuerySpec` into the platform calls. Endpoint paths live in **`config/endpoints.json`**, not in code, because they must be verified against our release in the Phase 1 platform spike.

```jsonc
// config/endpoints.json  – placeholders, VERIFY against your release's developer docs
{
  "search":   { "service": "3dsearch", "method": "POST", "path": "TODO_VERIFY/search",  "readOnly": true },
  "object":   { "service": "3dspace",  "method": "GET",  "path": "TODO_VERIFY/{type}/{id}" },
  "expand":   { "service": "3dspace",  "method": "GET",  "path": "TODO_VERIFY/{type}/{id}/{relationship}" },
  "typeInfo": { "service": "3dspace",  "method": "GET",  "path": "TODO_VERIFY/types" }
}
```

Builders to implement:
- `buildSchemaRequests()`: list concepts and attributes.
- `buildSearchRequests(spec, page)`: type, predicates, selected attributes, paging (page size configurable, default 100; hard cap per refresh, default 5,000).
- `buildExpandRequests(ids, relationship, direction)`: follow one relationship level (max depth 2), in either direction (e.g. Issue → CA via `resolvedBy`, and CA → its Issues in reverse).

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
| Excel / CSV parsing | SheetJS Community Edition (install the official tarball from the SheetJS CDN at build time, not the outdated npm package), or ExcelJS | Apache-2.0 / MIT |
| Charts | Apache ECharts | Apache-2.0 |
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
├─ samples/                  # synthetic workbooks only
├─ data-local/               # real exports – .gitignored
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
│  │     ├─ offline-excel/   # import, mapping, in-memory store, request interpreter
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

**M2 – Excel import and mapping**
Drag-and-drop or file picker, sheet → concept, column mapping, type inference, relationships from sheet or parent column, mapping profiles (JSON), synthetic sample workbooks (`issues-change-actions.xlsx`, `issues-messy.xlsx`).
*Done when:* both sample workbooks import correctly (including the messy one) with all four Issue/CA relationships, and a saved mapping profile re-imports them in one click.

**M3 – Offline transport and request builders**
Schema, search (filters, paging, attribute selection) and expand builders; the offline interpreter answers them from the in-memory store in platform-like response shapes; Request inspector panel.
*Done when:* a QuerySpec produces visible API calls in the inspector and the correct rows come back.

**M4 – Dataset builder and engine**
Concept picker, fields, filters (AND/OR groups), relationship follow (depth 2, both directions), relationship filters ("has / has no related …", count of related), group/aggregate/pivot, date bucketing (week/month/quarter), calculated fields via a formula editor (e.g. `daysOpen = today() - created`, `overdue = dueDate < today() and state != "Closed"`), preview with count.
*Done when:* these example datasets can be built **in the UI only** (no code change) from `issues-change-actions.xlsx`, saved as JSON and reloaded:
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

**Later – Platform spike (on the on-premise test environment)**
Verify the endpoint templates, enable `wafdata`, compare live responses with offline responses, register as an Additional App for a pilot group.

---

## 10. Information to collect before or while building

- One or two **real exports** (kept in `data-local/`) of the concepts you want first: which app they came from and how they were exported.
- Which **relationships** matter (decided: Issue → reported against, Issue → resolved by CA, CA → affected items, CA → realized items) and whether real exports contain them, and under which names.
- The real **maturity states** and attribute names of Issue and Change Action in our release (to build the first real mapping profiles).
- Platform **release/FD level**, to verify the endpoint templates later.
- The first **5–10 reports** users will build themselves, to check the low-code builders cover them.
- Approval to use the listed **libraries** (licences) and any internal coding standards.

---

## 11. Kick-off prompt for Claude Code

> Read `PLAN.md` and `CLAUDE.md`. Start with milestone M0, then M1. Before writing code for a milestone, list the files you will create and the tests that prove it is done. Stop after each milestone and summarise what works and what is open.
