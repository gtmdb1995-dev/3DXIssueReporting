# Insight Widget – Developer guide (start here)

This guide is for anyone who has to read or change the code, including people who do not write TypeScript every day. It explains **what is where**, **what happens when you click something**, and **where the safety rules are enforced**. The deeper reference is `technical-design.md`; the rules are in `../CLAUDE.md`.

Every source file starts with a **DEVELOPER NOTE** that says what the file is for and how it fits in. If you open a file and do not know why it exists, read its first lines.

## 1. The app in one picture

```
  What you see                What it means               How it is asked              Who answers
 ┌──────────────┐          ┌──────────────────┐        ┌───────────────────┐       ┌──────────────────────┐
 │  src/ui/     │  ──────► │  src/engine/     │ ─────► │  src/api/builders │ ────► │  src/api/gateway     │
 │  Vue screens │          │  pure logic:     │        │  exact requests   │       │  ReadOnlyGateway     │
 │  (tabs,      │          │  datasets,       │        │  (method, path,   │       │  checks EVERY request│
 │   visuals)   │          │  reports, totals │        │   body)           │       │  then hands it to:   │
 └──────────────┘          └──────────────────┘        └───────────────────┘       │   • offline (fake    │
                                                                                   │     data, built in)  │
                                                                                   │   • wafdata (live,   │
                                                                                   │     switched off)    │
                                                                                   └──────────────────────┘
```

- **ui** only shows things and reacts to clicks.
- **engine** does the thinking (no screens, no network). Most of it is plain functions you can test without a browser.
- **builders** write the exact request, but send nothing.
- **gateway** is the only door to the platform. It refuses anything that is not a read.
- **transports** actually answer: `offline` from synthetic data, `wafdata` from 3DEXPERIENCE (off until the platform test).

The import rules between these folders are checked by `npm run lint`, so the picture cannot quietly drift.

## 2. Reading order

If you have an hour, read these in order:

1. `src/api/types.ts` – what a request and an answer look like.
2. `src/api/gateway/read-only-gateway.ts` – how the read-only guarantee works.
3. `src/api/builders/search.ts` – what a search request looks like.
4. `src/engine/run-dataset.ts` – how a list of objects plus their relations becomes rows.
5. `src/engine/report.ts` and `src/engine/visual.ts` – how "fields in wells" become a chart.
6. `src/ui/boards/use-board-data.ts` – when the Reports tab asks for data, and how little.
7. `src/engine/space-report.ts` – the space relations report (logical vs. physical).

## 3. What happens when you open a report

1. `BoardsView.vue` opens the board and shows the first tab.
2. `use-board-data.ts` works out, for the whole board, the fewest searches needed (`engine/board-plan.ts`): only the fields that are used, one search per kind of object.
3. It runs them for the **open tab only**. Each search goes: engine → builder → gateway → transport.
4. Relations (e.g. Issue → Change Action) are followed with **batched index searches** (`engine/expand.ts`), never by opening objects one by one.
5. The rows come back; `engine/visual.ts` and `engine/aggregate.ts` turn them into KPI, chart or table data.
6. Answers are kept for a few minutes (`engine/request-cache.ts`), so switching tabs back and forth sends nothing.
7. Every request appears in the **Request inspector** at the bottom of the app.

## 4. Where the rules are enforced

| Rule (CLAUDE.md) | Enforced by | Checked by |
| --- | --- | --- |
| Read-only | `ReadOnlyGateway` (only GET, or POST to `readOnly` endpoints); the live transport checks again | `tests/readonly/`, `scripts/static-scan.mjs` |
| One door to the platform | Folder boundaries; no `fetch`/`XMLHttpRequest`/`WAFData` outside transports | `npm run lint` (ESLint + static scan) |
| No network at runtime | Everything bundled; Content-Security-Policy in the HTML | static scan, `scripts/check-dist.mjs`, e2e tests watch for requests |
| Runs from `file://` | Single-file build | e2e tests open `file://…/dist/index.html` |
| No real data in git | Synthetic data generated in code | review |
| No invented endpoints | Paths are `TODO_VERIFY` in `config/endpoints.json`; live mode refuses to start while any remains | `tests/readonly/`, `liveProblems()` |

## 5. Words used in the code

| Word | Meaning |
| --- | --- |
| **concept** | An object type, e.g. Issue, Change Action, Logical Part. |
| **attribute** | A field of an object, e.g. title, maturity state. `indexed` = in the search index. |
| **classification attribute** | A field that comes from a class attached to an object. If not indexed, read per object (capped). |
| **relationship** | A link between objects, e.g. `resolvedBy` (Issue → Change Action). Followed "out" or "in". |
| **dataset** | A root search + related fields + calculated fields. Saved in the Datasets tab, or made on the fly by a report visual. |
| **report visual** | A visual built by dragging fields into wells (like Power BI). |
| **board** | A report: tabs with visuals and board filters. |
| **plan** | For a board, which searches to send so all visuals get their data with the least load. |
| **gateway** | `ReadOnlyGateway`, the only door to the platform. |
| **transport** | What actually answers a request: offline (synthetic) or wafdata (live). |
| **logical part / intended space / intended part** | Space relations: a part in the logical design, the design space it should be in, the catalog part it should be. |
| **implement relation** | The link from a logical part to the physical part that implements it. |
| **volume** | A node in the physical tree that places parts of a system in a design space. |

## 6. How to …

- **Add a field to the synthetic data:** `src/api/transports/offline/synthetic/schema.ts` (the schema) and `generate.ts` (the values). Use its own random stream so existing numbers do not change; tests compare report numbers.
- **Add a new kind of request:** add the endpoint to `config/endpoints.json` (path `TODO_VERIFY`), a builder in `src/api/builders/` with a test that checks the exact request, and a gateway test in `tests/readonly/`.
- **Add a visual type:** `src/engine/visual.ts` (data) and `src/ui/boards/chart-option.ts` (how it is drawn).
- **Change what a report fetches:** `src/engine/board-plan.ts`, and check `tests/unit/database-load.test.ts`.
- **Check your change:** `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npm run test:e2e`. Then copy `dist/index.html` to `insight-widget.html` (CLAUDE.md working style).

## 7. Live connection and login

Inside 3DDashboard the user is already logged in. The widget uses the dashboard's `WAFData.authenticatedRequest`, which sends the user's own session. **The widget never asks for, sees or stores a password or token.** The standalone `index.html` has no live connection at all: it always shows synthetic data. See `platform-apis.md` for what still has to be verified on the platform.
