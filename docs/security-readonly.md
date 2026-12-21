# Insight Widget – Security and read-only review

This document is the basis of the security review. Every claim points to the code and the test that proves it. `npm run security-package` collects this document with the evidence (scan result, test list, dependency licences, checksums of the build) into `security-package/`.

## 1. Scope and claim

The Insight Widget **reads** Issues, Change Actions and related items from 3DEXPERIENCE and shows reports. It **never creates, changes or deletes** platform data.

**One approved exception:** inside 3DDashboard the widget saves *its own* report definitions (boards and datasets) as its own widget preferences. This is limited to two fixed preference names (`insightBoards`, `insightDatasets`), goes through one file (`src/config-store/widget-preferences.ts`) and is capped in size (`config/platform.json` → `preferences.maxBytes`, default 100,000 bytes). These definitions contain field names, conditions and titles, never fetched platform data.

**Not a write by the widget:** the platform values (3DSpace address, paths, attribute names) and the live switch are widget settings that the platform admin types into 3DDashboard's own settings panel. 3DDashboard stores them; the widget only reads them (`getValue`) at start.

**Second approved exception (Node.js only):** a Node.js process can log in with a user name and password through 3DPassport (`src/api/transports/passport/`). The only thing it sends besides read-only data calls is the 3DPassport login form and logout. Data calls made with that session go through the same `ReadOnlyGateway` and the same locks (C8). This code is not part of the widget pages (C13).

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
| C8 | Live transport is locked: build flag `liveTransportEnabled`, the widget setting *Live connection* (off by default), any `TODO_VERIFY` path or URL in the widget settings (defaults in `config/platform-values.json`), and a missing security context each keep it locked. Paths from the settings are validated like the config (unsafe path → no gateway); values are applied once, at start | `src/api/gateway/create.ts`, `wafdata/platform-config.ts`, `src/api/platform-values.ts`, `src/widget.ts` | `live-transport.test.ts`, `platform-values.test.ts`, e2e `widget.spec.ts` |
| C9 | Preference writes only via the adapter, only two names, size-capped; `setValue` anywhere else fails the scan | `src/config-store/widget-preferences.ts`; scan rule `preference-write` | `widget-preferences.test.ts`, `static-scan.test.ts` |
| C10 | Every request is logged (allowed, rejected, failed) and visible to the user | `request-log.ts`, `src/ui/RequestInspector.vue` | `gateway-rules.test.ts`, e2e `query.spec.ts` |
| C11 | No network outside the platform: no CDN, fonts, analytics; standalone page has CSP `connect-src 'none'` | `vite.config.ts`, `scripts/check-dist.mjs` | `npm run build` (check-dist); e2e `app.spec.ts` (no non-local requests) |
| C12 | No real data in the repository; tests use generated synthetic data | `src/api/transports/offline/synthetic/` | `synthetic-data.test.ts`; `.gitignore` (`data-local/`) |
| C13 | Passport login: credentials only from the environment or a git-ignored `.env`; `https` base URLs without credentials; password, request bodies and cookies redacted from logs; calls only to the configured 3DSpace/3DSearch hosts; transport re-checks method, endpoint and URL like C7; never in `dist/` | `src/api/transports/passport/`, `src/api/gateway/passport.ts`, `scripts/check-dist.mjs` | `passport.test.ts` |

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
| Too much data loaded (denial of service on the browser or platform) | `pageSize`, `maxRowsPerRefresh`, `maxExpandDepth`, request timeout (`config/app.json`, `config/platform.json`) |
| Preferences filled with large data | C9 size cap; error shown, nothing written |
| Passport password leaks (git, logs, error messages) | C13: `.env` git-ignored, only `.env.example` committed; logger redaction and a test that searches the log output for the password |
| Passport account sees more than the person reading the report | Open: with a shared (batch) account, reports show what that account may see, not what the viewer may see. Use a dedicated read-only account with the narrowest Security Context, or a personal login |

## 4. Dependencies

Runtime code bundled into the build (see `../THIRD_PARTY.md`): Vue 3.5 (MIT), ECharts 6.1.0 (Apache-2.0), ZRender 6.1.0 (BSD-3-Clause), tslib (0BSD). No runtime downloads. The security package lists the licence of every installed package from `package-lock.json`.

## 5. Deployment

- `dist/index.html`: standalone, offline, CSP in the file.
- `dist/widget.html`: hosted on-premise; CSP, `nosniff` and caching set by the web server (`admin-install.md`).
- Checksums (SHA-256) of both files are in the security package, so the reviewed build can be matched to the deployed one.

## 6. Open items (verify in the platform spike)

1. The endpoint paths (documented R2026x paths behind a `TODO_VERIFY/` prefix) and the 3DSpace URL, entered by the platform admin in the widget settings (defaults in `config/platform-values.json`); which calls are allowed (GET only) stays in `config/endpoints.json`. Until then the live connection cannot start (C8). Also verify that 3DDashboard shows the declared settings (`<widget:preferences>` in `widget.html`).
2. The security context: the live connection also needs the user's `SecurityContext` (widget preference `securityContext`); it is sent as a header on every `GET`. No call uses `POST`.
3. WAFData `authenticatedRequest` option names and behaviour (does it add headers of its own?), and the response shapes.
4. The UWA `widget` object, `getValue`/`setValue`, and the platform's own preference size limit.
5. The final `Content-Security-Policy` header for `widget.html` in our 3DDashboard.
6. 3DPassport login flow on our release: the CAS paths (`login?action=get_auth_params`, `login`, `logout`), the session cookie name (`CASTGC`) and the exact `SecurityContext` header value. SAML/federated logins need another `AuthenticationProvider`.
7. Pilot test in a non-production tenant with a read-only test user, reviewing the platform's access logs for the widget's calls.
