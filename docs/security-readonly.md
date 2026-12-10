# Insight Widget – Security and read-only review

This document is the basis of the security review. Every claim points to the code and the test that proves it. `npm run security-package` collects this document with the evidence (scan result, test list, dependency licences, checksums of the build) into `security-package/`.

## 1. Scope and claim

The Insight Widget **reads** Issues, Change Actions and related items from 3DEXPERIENCE and shows reports. It **never creates, changes or deletes** platform data.

**One approved exception:** inside 3DDashboard the widget saves *its own* report definitions (boards and datasets) as its own widget preferences. This is limited to two fixed preference names (`insightBoards`, `insightDatasets`), goes through one file (`src/config-store/widget-preferences.ts`) and is capped in size (`config/platform.json` → `preferences.maxBytes`, default 100,000 bytes). These definitions contain field names, conditions and titles, never fetched platform data.

## 2. Controls

| # | Control | Where | Evidence (test) |
| --- | --- | --- | --- |
| C1 | Only `GET`, and `POST` to endpoints flagged `"readOnly": true`; never `PUT`, `PATCH`, `DELETE` | `src/api/gateway/read-only-gateway.ts`, `endpoint-config.ts` | `tests/readonly/gateway-rules.test.ts`, `endpoint-config.test.ts` |
| C2 | Every request matches the endpoint allowlist (service, method, path template) | `src/api/gateway/allowlist.ts` | `gateway-rules.test.ts`, `builders-pass-gateway.test.ts`, `report-fields.test.ts` (every field of the report editor, from every root) |
| C3 | No security/anti-forgery tokens: rejected in headers, query, body and token paths | `read-only-gateway.ts` | `gateway-rules.test.ts`, `red-team.test.ts`, `live-transport.test.ts` |
| C4 | Requests are snapshotted before checking (no change after approval); body size limit | `read-only-gateway.ts` | `red-team.test.ts` |
| C5 | One door: only `src/api/gateway/` calls a transport; no `fetch`, `XMLHttpRequest`, `WAFData`, `WebSocket` etc. elsewhere | ESLint boundaries; `scripts/static-scan.mjs` | `static-scan.test.ts`; CI `npm run lint` |
| C6 | Write methods cannot be written in source at all (scan of every file in `src/`) | `scripts/static-scan.mjs` | `static-scan.test.ts` |
| C7 | Live transport re-checks method and endpoint, and keeps the URL under the configured `https` service base (no `..`, no other host) | `src/api/transports/wafdata/index.ts` | `live-transport.test.ts` |
| C8 | Live transport is locked: flag `liveTransportEnabled` off, and any `TODO_VERIFY` path or URL keeps it locked | `src/api/gateway/create.ts`, `wafdata/platform-config.ts` | `live-transport.test.ts` |
| C9 | Preference writes only via the adapter, only two names, size-capped; `setValue` anywhere else fails the scan | `src/config-store/widget-preferences.ts`; scan rule `preference-write` | `widget-preferences.test.ts`, `static-scan.test.ts` |
| C10 | Every request is logged (allowed, rejected, failed) and visible to the user | `request-log.ts`, `src/ui/RequestInspector.vue` | `gateway-rules.test.ts`, e2e `query.spec.ts` |
| C11 | No network outside the platform: no CDN, fonts, analytics; standalone page has CSP `connect-src 'none'` | `vite.config.ts`, `scripts/check-dist.mjs` | `npm run build` (check-dist); e2e `app.spec.ts` (no non-local requests) |
| C12 | No real data in the repository; tests use generated synthetic data | `src/api/transports/offline/synthetic/` | `synthetic-data.test.ts`; `.gitignore` (`data-local/`) |

## 3. Threat model

| Threat | Mitigation |
| --- | --- |
| A bug or a future change sends a write request | C1, C2, C6 at build time; C1, C7 at run time (two independent checks) |
| A request is altered after the gateway approved it | C4 (snapshot), C7 (transport re-check) |
| Session riding: the widget uses the user's session to change data | Write methods impossible (C1, C6); no token is ever requested (C3), so the platform's own protection for writes stays intact |
| Data leaves to a third party | C5, C11; the widget only talks to the configured platform services through WAFData |
| Script injection via platform values (titles, descriptions) | Vue escapes all text; chart tooltips escape HTML (`src/ui/boards/chart-option.ts`, `chart-option.test.ts`) |
| Script injection via formulas | Own parser and evaluator, no `eval`/`Function` (`src/engine/formula.ts`, `formula.test.ts`) |
| Malicious board/dataset file on import | Strict schema validation, limits, no overwrite of existing datasets (`config-store/boards.ts`, `boards-file.test.ts`); checks against the schema are only reported, nothing is run (`engine/validate.ts`, `m8-library.test.ts`) |
| Team reports (`config/reports/`) | Bundled at build time (no run-time fetch, C11); parsed with the same strict validation as imports; read-only in the UI, copying only adds to the user's own boards (`config-store/library.ts`, `m8-library.test.ts`) |
| Spreadsheet formula injection in exports | CSV puts a `'` before text starting with `= + - @`, tab or CR (`src/export/csv.ts`); XLSX writes every value as an inline string or number, never a formula (`src/export/xlsx.ts`); both in `export.test.ts` |
| Too much data loaded (denial of service on the browser or platform) | `pageSize`, `maxRowsPerRefresh`, `maxExpandDepth`, request timeout (`config/app.json`, `config/platform.json`). Data is read from the search index only; relations are followed with batched index searches (`relatedBatchSize`); the only per-object database read is for non-indexed classification attributes, only when used and capped (`maxClassificationReads`); answers are cached (`cacheSeconds`) and Refresh is rate-limited (`minRefreshSeconds`). Tests: `tests/unit/database-load.test.ts`, `tests/e2e/load.spec.ts`. |
| Drag to the native client used to change data (M10) | The widget only puts a description of a catalog part (id, type, name) on the browser's drag data (`dataTransfer.setData`, `src/engine/drag-payload.ts`); it sends nothing. Any insert is done by the native client, under the user's own account and rights. Tests: `tests/unit/space-report.test.ts`, `tests/e2e/spaces.spec.ts` (no request other than index searches). |
| Preferences filled with large data | C9 size cap; error shown, nothing written |

## 4. Dependencies

Runtime code bundled into the build (see `../THIRD_PARTY.md`): Vue 3.5 (MIT), ECharts 6.1.0 (Apache-2.0), ZRender 6.1.0 (BSD-3-Clause), tslib (0BSD). No runtime downloads. The security package lists the licence of every installed package from `package-lock.json`.

## 5. Deployment

- `dist/index.html`: standalone, offline, CSP in the file.
- `dist/widget.html`: hosted on-premise; CSP, `nosniff` and caching set by the web server (`admin-install.md`).
- Checksums (SHA-256) of both files are in the security package, so the reviewed build can be matched to the deployed one.

## 6. Open items (verify in the platform spike)

1. The four endpoint paths and two service URLs (`TODO_VERIFY` in `config/endpoints.json` and `config/platform.json`). Until then the live connection cannot start (C8).
2. That the search endpoint used with `POST` is read-only on our release.
3. WAFData `authenticatedRequest` option names and behaviour (does it add headers of its own?), and the response shapes.
4. The UWA `widget` object, `getValue`/`setValue`, and the platform's own preference size limit.
5. The 3DXContent drag format the native client accepts (`envId`, `contextId`, `serviceId`), and the names of the space relations in the index (M10).
6. The final `Content-Security-Policy` header for `widget.html` in our 3DDashboard.
6. Pilot test in a non-production tenant with a read-only test user, reviewing the platform's access logs for the widget's calls.
