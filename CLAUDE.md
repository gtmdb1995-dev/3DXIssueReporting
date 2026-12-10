# CLAUDE.md – Insight Widget

Read-only reporting widget for 3DEXPERIENCE. It is developed offline against a built-in synthetic data set (no Excel import) and later deployed on on-premise servers. See `PLAN.md` for architecture and milestones.

## Hard rules (never break these)

1. **Read-only, always.** Never write code that creates, updates or deletes data on 3DEXPERIENCE. No `PUT`, `PATCH` or `DELETE` requests. `POST` only to endpoints marked `"readOnly": true` in `config/endpoints.json`. Never request a CSRF or security token.
   *One exception, approved by the owner:* inside 3DDashboard the widget may save **its own boards and datasets** as its own widget preferences, only through `src/config-store/widget-preferences.ts` (two fixed preference names, size cap). Nothing else may be written; the static scan fails on `setValue` anywhere else.
2. **One door to the platform.** Only `src/api/gateway/` may call a transport. No `fetch`, `XMLHttpRequest` or `WAFData` anywhere else.
3. **No network at runtime.** No CDNs, web fonts, analytics or external URLs. Every dependency is bundled. Use system fonts.
4. **Must run from `file://`.** The build output is a single self-contained `dist/index.html` (plus `dist/widget.html`, the same app as one file for 3DDashboard). Don't introduce anything that needs a web server: no runtime `fetch` of local files, no lazy-loaded chunks, no service workers.
5. **No real data in git.** Test data is synthetic, generated in code. `data-local/` (git-ignored) is the only place for anything real. Never paste real object names or values into code, tests or docs.
6. **Don't invent platform endpoints.** Endpoint paths stay as `TODO_VERIFY` placeholders in `config/endpoints.json` until they are verified against the real platform. Don't hard-code URLs in code.

## Conventions

- TypeScript strict mode; Vue 3 `<script setup>`; small modules with pure functions in `engine/`.
- New runtime dependency → add it to `THIRD_PARTY.md` (name, version, licence, purpose) and prefer MIT or Apache-2.0.
- Every gateway rule has a test in `tests/readonly/`. Every request builder has a test that checks the exact `ApiRequest` produced.
- Offline transport responses mimic the platform response shape; keep that shape defined in `src/api/types.ts`.
- User settings (boards, datasets) are plain versioned JSON (`"schemaVersion": 1`).

## Commands

- `npm run dev`: dev server.
- `npm run build`: single-file `dist/index.html` (standalone, offline) and `dist/widget.html` (3DDashboard entry).
- `npm test`: unit and read-only tests.
- `npm run test:e2e`: Playwright against `file://.../dist/index.html`.
- `npm run lint`: includes the module boundary rules.
- `npm run security-package`: assembles the security review package in `security-package/` (git-ignored).
- The live transport stays off: `"liveTransportEnabled": false` in `config/app.json`. Only switch it on in the platform spike, after every `TODO_VERIFY` is resolved.

## Working style

- Work one milestone at a time (see `PLAN.md` §9). Before coding, list the files and tests you will add. After finishing, run build, tests and lint, then summarise what works and what is open.
- **End every change to the functionality with a new HTML file the owner can check.** After the checks pass, run `npm run build`, copy `dist/index.html` to `insight-widget.html` in the repository root, commit it with the change, and send that file to the owner. It is the whole app in one file and opens with a double-click (offline, synthetic data).
- If a requirement is unclear or a rule above blocks a request, stop and ask instead of working around it.
