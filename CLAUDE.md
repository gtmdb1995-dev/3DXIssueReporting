# CLAUDE.md – Insight Widget

Read-only reporting widget for 3DEXPERIENCE. It is developed offline against a built-in synthetic data set (no Excel import) and later deployed on on-premise servers. See `PLAN.md` for architecture and milestones.

## Hard rules (never break these)

1. **Read-only, always.** Never write code that creates, updates or deletes data on 3DEXPERIENCE. No `PUT`, `PATCH` or `DELETE` requests. `POST` only to endpoints marked `"readOnly": true` in `config/endpoints.json`. Never request a CSRF or security token.
   *One exception, approved by the owner:* inside 3DDashboard the widget may save **its own boards and datasets** as its own widget preferences, only through `src/config-store/widget-preferences.ts` (two fixed preference names, size cap). Nothing else may be written; the static scan fails on `setValue` anywhere else.
   *Second exception, approved by the owner:* a Node.js process may **log in with a user name and password through 3DPassport**, only through `src/api/transports/passport/` (`auth.ts` posts the login form to 3DPassport and calls its logout). Data calls made with that session still go through the read-only gateway.
2. **One door to the platform.** Only `src/api/gateway/` may call a transport. No `fetch`, `XMLHttpRequest`, `WAFData` or HTTP client (axios) outside `src/api/transports/`.
3. **No network at runtime in the widget pages.** No CDNs, web fonts, analytics or external URLs. Every dependency is bundled. Use system fonts. The Node.js passport login is not part of the widget pages; it only connects to the configured `PASSPORT_URL`, `SPACE_URL` and `SEARCH_URL`.
4. **The widget pages must run from `file://`.** The widget build output is a single self-contained `dist/index.html` (plus `dist/widget.html`, the same app as one file for 3DDashboard). Don't introduce anything that needs a web server: no runtime `fetch` of local files, no lazy-loaded chunks, no service workers. The passport login is Node.js only: `src/api/gateway/passport.ts` is never imported by widget code (it is not exported from `src/api/gateway/index.ts`), is built separately to `dist-node/`, and `scripts/check-dist.mjs` fails if it shows up in `dist/`.
5. **No real data or credentials in git.** Test data is synthetic, generated in code. `data-local/` (git-ignored) is the only place for anything real. Never paste real object names or values into code, tests or docs. Login settings live in environment variables or `.env` (git-ignored); only `.env.example` with placeholders is committed. Never log a password or cookie.
6. **Don't invent platform endpoints.** Every value to verify on our platform (the 3DSpace address, the endpoint paths, the platform names of custom and classification attributes) has its default in **`config/platform-values.json`**, where it stays a `TODO_VERIFY` placeholder: our real values never go into git. The platform admin enters the real values in the widget's settings in 3DDashboard (widget preferences declared by `scripts/widget-preferences.ts`); the widget reads them once at start (`usePlatformValues`), and every path is still checked against `config/endpoints.json`. `config/endpoints.json` holds which calls are allowed (method, service) but no paths. Don't hard-code URLs or platform attribute names in code: host URLs come from the platform values (widget settings, defaults in `config/platform-values.json`) or the passport environment variables, attribute names through `verifiedField` in `src/api/platform-model.ts`. The 3DPassport CAS paths in `src/api/transports/passport/auth.ts` are standard defaults that can be overridden; verify them on our release.

## Conventions

- TypeScript strict mode; Vue 3 `<script setup>`; small modules with pure functions in `engine/`.
- New runtime dependency → add it to `THIRD_PARTY.md` (name, version, licence, purpose) and prefer MIT or Apache-2.0.
- Every gateway rule has a test in `tests/readonly/`. Every request builder has a test that checks the exact `ApiRequest` produced.
- Offline transport responses mimic the platform response shape; keep that shape defined in `src/api/types.ts`.
- User settings (boards, datasets) are plain versioned JSON (`"schemaVersion": 1`).
- Every source file starts with a header note that says what it does. A file over about 250 lines is organised in modules within the file: a map after the imports, a `MODULE n · NAME` banner per part (what it does, what it uses, what uses it), and `REGION` comments in a Vue template. The output HTML is not minified. The build adds a map at the top (page sections, the platform APIs the page may call with the modules that use them, bundled libraries, every source module), `SECTION` comments and `MODULE src/…` markers (`scripts/output-notes.ts`, checked by `scripts/check-dist.mjs`).

## Commands

- `npm run dev`: dev server.
- `npm run build`: single-file `dist/index.html` (standalone, offline) and `dist/widget.html` (3DDashboard entry).
- `npm test`: unit and read-only tests.
- `npm run test:e2e`: Playwright against `file://.../dist/index.html`.
- `npm run lint`: includes the module boundary rules.
- `npm run security-package`: assembles the security review package in `security-package/` (git-ignored).
- `npm run passport:check`: builds the Node.js passport login to `dist-node/` and tests a login and logout with the settings from the environment or `.env` (reads no data).
- The live transport is locked. `"liveTransportEnabled": true` in `config/app.json` only means the build *allows* it (owner's decision, 2026-12-21, so one build works without rebuilding); the widget stays offline until its setting "Live connection" is on, the 3DSpace address and every path in its settings are free of `TODO_VERIFY`, and a security context is set. The repository defaults stay `TODO_VERIFY`, which keeps data calls over the passport login (`createPassportGateway`, Node.js, reads the repository file) locked; the login itself (`checkPassportLogin`) works without it.

## Working style

- Work one milestone at a time (see `PLAN.md` §9). Before coding, list the files and tests you will add. After finishing, run build, tests and lint, then summarise what works and what is open.
- If a requirement is unclear or a rule above blocks a request, stop and ask instead of working around it.
