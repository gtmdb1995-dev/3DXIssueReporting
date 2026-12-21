# Insight Widget – Administrator guide

## What is delivered

`npm run build` produces two self-contained files in `dist/`. Each is one HTML file with all code inside: no other files, no CDN, no web fonts, no analytics.

| File | Use | Network |
| --- | --- | --- |
| `index.html` | Standalone demo and offline use: double-click it from any folder or share. | None. Its built-in security policy blocks every connection (`connect-src 'none'`). |
| `widget.html` | The 3DDashboard widget, hosted on the on-premise web server. | Only through the platform's WAFData module, and only when switched on (below). |

## Configuration (before building)

All settings are files in `config/`, read at build time. They are checked when the app starts; an invalid file stops it with a clear message.

| File | Setting | Default | Meaning |
| --- | --- | --- | --- |
| `app.json` | `liveTransportEnabled` | `true` | Whether this build may connect at all. `true` (owner's decision): the widget still stays offline until it is switched on and filled in through its own settings (below). `false`: never live, whatever the settings say. |
| `app.json` | `pageSize`, `maxRowsPerRefresh` | 100, 5000 | Search page size and the cap per dataset refresh. Every object found is read with its own call. |
| `app.json` | `readConcurrency` | 6 | Platform calls in flight at once, per refresh. |
| `platform-values.json` | `spaceUrl.value` | `TODO_VERIFY` | Default of the widget setting *3DSpace address* (base URL of 3DSpace, `https` only). |
| `platform-values.json` | `endpoints.*.path` | `TODO_VERIFY/resources/v1/modeler/...` | Defaults of the widget settings *Path: …*: the read-only GET calls (search and read for Issue, Change Action, Engineering Item, context), documented for R2026x. |
| `platform-values.json` | `attributes.*.field` | `TODO_VERIFY:<name>` | Defaults of the widget settings *… attribute: …*: platform names of custom and classification attributes (Escalation, the *Engineering Main Issue* attributes on Issues, the *Engineering Sub Issue* attributes on Change Actions, mass). Not a lock: an unverified one stays empty live. |
| `endpoints.json` | `endpoints.*` | GET on `3dspace` | Which calls the gateway allows and how (method, service). No need to change. |
| `platform.json` | `wafdataModule` | `DS/WAFData/WAFData` | Module name of the platform's request library. |
| `platform.json` | `requestTimeoutMs` | 30000 | Timeout per platform call. |
| `platform.json` | `preferences.maxBytes` | 100000 | Maximum size of the widget's saved settings. |

Our real platform values are **not** in these files (they keep `TODO_VERIFY` in git). They are entered on the platform, in the widget's settings.

## Widget settings (in 3DDashboard, no rebuild)

`widget.html` declares its settings (`<widget:preferences>`, `scripts/widget-preferences.ts`), shown under *Edit preferences*:

| Setting | Default | Meaning |
| --- | --- | --- |
| Live connection | off | While off, the widget only shows synthetic data. |
| Security context | empty | The user's `Role.Organization.CollabSpace`, sent as the `SecurityContext` header. |
| 3DSpace address | `TODO_VERIFY` | Base URL of 3DSpace, `https` only. |
| Path: … (8) | `TODO_VERIFY/<documented path>` | Delete the prefix once checked; type our path if it differs. Checked against `endpoints.json` (GET only, safe path). |
| … attribute: … (12) | `TODO_VERIFY:<name>` | The name under which the read answer returns the attribute. Not a lock. |
| (hidden) `insightBoards`, `insightDatasets` | empty | The user's own reports, written by the widget. |

The widget reads them once when it starts (reload it after a change). An empty setting falls back to its default. To give every new copy of the widget our values, put them in the `defaultValue` attributes of the hosted `widget.html` (this changes its checksum in the security package).

The live connection is locked until **all** are true:

1. `liveTransportEnabled` in `app.json` is `true` (it is, in the repository),
2. the setting *Live connection* is on,
3. neither the 3DSpace address nor any path in the settings contains `TODO_VERIFY`, and every path passes the gateway's checks, and
4. the setting *Security context* holds the user's `Role.Organization.CollabSpace`.

While locked, `widget.html` shows the synthetic data with a banner that says why. Verifying the paths and URLs is the job of the platform spike (`PLAN.md`); do not guess them. `docs/platform-admin-brief.md` explains each value for the platform admin.

## Hosting `widget.html` (on-premise)

> The steps below follow the usual 3DDashboard practice and must be **verified in the platform spike** against our release.

1. Build with the verified configuration: `npm ci`, `npm run build`, and check that it prints `check-dist OK`.
2. Copy `dist/widget.html` to a folder on the on-premise web server that 3DDashboard can load (same trust zone as the platform).
3. Set these HTTP headers for that file on the web server:
   - `Content-Security-Policy`. Start from `default-src 'none'; script-src 'self' 'unsafe-inline' <platform origin>; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src <platform service origins>; frame-ancestors <3DDashboard origin>; base-uri 'none'; form-action 'none'`, and adjust it to what the dashboard's module loader needs (verify in the spike).
   - `X-Content-Type-Options: nosniff`.
   - `Cache-Control: no-cache`, so users get a new version at once.
4. Register it in 3DDashboard as an **Additional App** (or the equivalent in our release) for a pilot group, pointing to the URL of `widget.html`.
5. Open it on a dashboard. Check the top line (**Live** or **Offline**) and the Request inspector: every call must be `GET`, with status `sent`.

## Team reports (`config/reports/`)

Team reports are report files that every user sees under **Team reports**, read-only, with **Copy to my reports**. There is no XML and no server part. The seven standard reports (`config/reports/std-*.json`: Change Control Board, Project Management, Teamleaders, Engineers, Burn down per context, Milestone reviews, Escalations) are team reports too; change or remove them like any other.

1. Build the report in the widget and click **Export**. That file is a team report as it is.
2. Optionally add three fields at the top level of the file:
   - `"status": "active"` or `"draft"` (default `active`; drafts show only with *Show drafts*, for a preview before release),
   - `"owner": "Quality team"`,
   - `"description": "One line for the list"`.
3. Put the file in `config/reports/` (any name ending in `.json`) and build. The build puts the files inside `index.html` and `widget.html`; nothing is fetched at run time.
4. `npm test` checks every file in `config/reports/` against the synthetic schema and fails on any problem (unknown field, value or object type). Against the real platform, the widget shows a problem count next to a team report that does not fit.

To release a draft: change `"status"` to `"active"` and rebuild. To withdraw a report: remove the file and rebuild.

## Widget settings (preferences)

Inside 3DDashboard the widget keeps **its own boards and datasets** in two widget preferences: `insightBoards` and `insightDatasets`. These are the only things it saves, they never contain 3DEXPERIENCE data (only report definitions, plus which visual is pinned in single-visual mode, kept inside `insightBoards`), and they are limited to `preferences.maxBytes`. This is the one approved exception to the read-only rule (see `security-readonly.md`). Users can always export and import their boards as files.

## Login with user name and password (Node.js, optional)

Besides the widget, a Node.js process (20 or later) can log in to 3DEXPERIENCE with a user name and password through 3DPassport, for example for scheduled reports. This is not part of the widget pages.

1. Copy `.env.example` to `.env` (git-ignored) or set the variables in the shell: `PASSPORT_URL`, `SPACE_URL`, optional `SEARCH_URL`, `THREEDX_USERNAME`, `THREEDX_PASSWORD` and `SECURITY_CONTEXT`. `USERNAME` and `PASSWORD` also work, but Windows always sets `USERNAME` to the Windows user.
2. Run `npm run passport:check`. It logs in, logs out again and reads no data. "Login OK" means the login works.
3. Data calls with this login stay locked until `liveTransportEnabled` is on and every endpoint is verified, just like the widget.

Use a dedicated read-only account with the narrowest Security Context: reports show what that account may see.

| Message | Cause | What to do |
| --- | --- | --- |
| "Missing environment variables: …" | A setting is not filled in | Fill in `.env` or the shell variables. |
| "3DPassport authentication failed" (+ detail) | Wrong user name or password, or another login flow on our release | Check the account; check the CAS paths (`security-readonly.md`, open item 6). |
| "Security Context not authorized" | 3DSpace refused the call (401/403) | Check the `SECURITY_CONTEXT` value and the account's roles. |
| "3DSpace proxy timeout" | No answer within 60 seconds, or status 504 | Retry later; check the reverse proxy. |

## Updating and rolling back

- Update: replace `widget.html` on the web server. Saved boards and datasets are versioned JSON (`schemaVersion: 1`); a newer widget reads older files.
- Roll back: put back the previous `widget.html`. Keep the previous build next to the new one.
- Switch the live connection off at once: rebuild with `liveTransportEnabled: false`, or remove the app registration.

## Troubleshooting

| Message | Cause | What to do |
| --- | --- | --- |
| "Live connection not active: … switched off" | `liveTransportEnabled` is `false` | Intended until the spike. |
| "… not verified yet (TODO_VERIFY)" | A path or URL is still a placeholder | Verify it and rebuild. |
| "No module loader: this page must run inside 3DDashboard" | `widget.html` opened outside the dashboard | Open it through 3DDashboard, or use `index.html`. |
| "Could not connect to the platform (…)" | Loading WAFData failed | Check the module name and the CSP header. |
| "Platform request failed / timed out" | A call failed | See the Request inspector for the call; check the user's access and the service URL. |
