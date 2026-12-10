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
| `app.json` | `liveTransportEnabled` | `false` | Master switch for the live connection. While `false`, the widget only shows synthetic data. |
| `app.json` | `pageSize`, `maxRowsPerRefresh` | 100, 5000 | Search page size and the cap per dataset refresh. Every object found is read with its own call. |
| `app.json` | `readConcurrency` | 6 | Platform calls in flight at once, per refresh. |
| `endpoints.json` | `endpoints.*.path` | `TODO_VERIFY/resources/v1/modeler/...` | The six read-only GET calls (search and read for Issue, Change Action, Engineering Item), documented for R2026x. Remove the `TODO_VERIFY/` prefix once verified. |
| `platform.json` | `services` | `TODO_VERIFY` | Base URL of `3dspace`, `https` only. |
| `platform.json` | `wafdataModule` | `DS/WAFData/WAFData` | Module name of the platform's request library. |
| `platform.json` | `requestTimeoutMs` | 30000 | Timeout per platform call. |
| `platform.json` | `preferences.maxBytes` | 100000 | Maximum size of the widget's saved settings. |

The live connection is locked until **both** are true:

1. `liveTransportEnabled` is `true`,
2. no endpoint path and no service URL contains `TODO_VERIFY`, and
3. the widget preference `securityContext` holds the user's `Role.Organization.CollabSpace` (sent as the `SecurityContext` header).

While locked, `widget.html` shows the synthetic data with a banner that says why. Verifying the paths and URLs is the job of the platform spike (`PLAN.md`); do not guess them.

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

Team reports are report files that every user sees under **Team reports**, read-only, with **Copy to my reports**. There is no XML and no server part. The six standard reports (`config/reports/std-*.json`: Change Control Board, Project Management, Teamleaders, Engineers, Burn down per context, Milestone reviews) are team reports too; change or remove them like any other.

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
