# 3DEXPERIENCE platform APIs – catalogue and verification checklist

Status: **nothing in this file is verified yet.** It lists every platform call the Insight widget (and the proposed write widget, `design-write-widget.md`) needs, what we must know about each, and where to find it. It is filled in from the 3DEXPERIENCE **Developer Assistance** documentation of *our* release, and from tests on the on-premise test environment.

Rules for this file:
- Do not copy text, screenshots or examples from Developer Assistance into git; it is licensed Dassault Systèmes content. Write down only the facts we need (path, method, parameters, response fields) in our own words. Exports or saved pages go in `data-local/` (git-ignored).
- A path moves into `config/endpoints.json` only after it is checked on our test environment (CLAUDE.md hard rule 6).
- Note the **release / FD level** each fact was checked on.

Checked against release: `TODO` · Checked by: `TODO` · Date: `TODO`

## 1. How the widget authenticates

| Where it runs | How it is logged in | Status |
| --- | --- | --- |
| Inside 3DDashboard (`widget.html`) | The user is already logged in to the platform (3DPassport). The dashboard's `WAFData.authenticatedRequest` sends each request with that session. The widget never handles a password, ticket or token. | Built, switched off; verify the WAFData option names |
| Standalone (`index.html` from a folder) | Not logged in. Only synthetic data. | By design |

To verify in Developer Assistance (*Widget / UWA* and *WAFData* chapters):
1. `WAFData.authenticatedRequest(url, options)`: option names (`method`, `type`, `headers`, `data`, `onComplete`, `onFailure`, `timeout`), and whether it adds headers itself.
2. How a widget learns the **service URLs** (3DSpace, 3DSearch) of the tenant at run time (e.g. a platform-services API), instead of configuring them by hand.
3. How a widget learns the user's **security context** (collaborative space + role), which 3DSpace web services expect as a header.
4. The UWA `widget` object: `getValue` / `setValue`, `addEvent('onLoad' …)`, and preference size limits.

### About "password login"

A login with username and password **outside** 3DDashboard (e.g. for the standalone file, or for a script) would go through 3DPassport's login flow (CAS). This is not built and is not part of Insight, because:
- the widget would have to ask for, and hold, the user's password: a security risk, and normally not allowed by the platform owner;
- it would also need a login ticket and, for any change, a CSRF token: CLAUDE.md hard rule 1 says the widget never requests a security token;
- a page opened from `file://` cannot call the platform anyway (the browser blocks it, CORS).

If a non-dashboard tool is needed (e.g. a batch job for the write widget), Developer Assistance describes the supported ways to log in from outside the dashboard (for example a batch or agent login with its own credentials). That choice belongs to the platform owner and goes in the write widget's security review, not in Insight.

## 2. Calls Insight uses (read-only)

| Key (`config/endpoints.json`) | What for | Method | Service | Path | Request | Response we need | Indexed? | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `typeInfo` | Object types, attributes (with *indexed* and *classification* flags), relationships | GET | 3DSpace | `TODO_VERIFY` | – | concepts, attributes, data types, enum values, relationships | – | To find |
| `search` | Search the index: filter, select, sort, page; "linked to these ids" | POST (read-only) | 3DSearch | `TODO_VERIFY` | query, select, order, page, `linkedTo` | objects with attributes; `linkedFrom` for relations | yes | To find; confirm POST is read-only |
| `classification` | Non-indexed classification attributes of one object | GET | 3DSpace | `TODO_VERIFY` | type, id, attribute list | attribute values | no (database read) | To find |

Questions per call:
1. Exact path and method on our release; required headers (security context, `Accept`).
2. Search: the query language (how to filter by attribute, by "linked to these ids" in a given relationship and direction), max page size, max ids per query, how relations appear in the index.
3. Which attributes are in the index on our installation (the admin can list the index configuration).
4. Error shapes (401, 403, 404, 429, 5xx) so the widget shows a clear message.

### Space relations (M10) – what must be in the index

| Our name (illustrative) | Meaning | In index? | Real name |
| --- | --- | --- | --- |
| `LogicalPart`, `LogicalSystem` | Logical design objects | ? | ? |
| `DesignSpace` | Design Space Reference | ? | ? |
| `PhysicalPart`, `PhysicalVolume` | Physical design objects | ? | ? |
| `CatalogPart` | Catalog (library) part | ? | ? |
| `inSystem` | logical part → its system | ? | ? |
| `spaceAssignment` | logical part → intended space | ? | ? |
| `intendedPart` | logical part → intended catalog part | ? | ? |
| `implementRelation` | logical part → physical part | ? | ? |
| `inVolume` | physical part → the volume somewhere above it | ? | ? (and how the level is found) |
| `volumeSpace` | volume → design space | ? | ? |

### Drag and drop to the native client

| What | To verify |
| --- | --- |
| Drag format | The content type and JSON structure (the "3DXContent" protocol) that the native client accepts from a widget; version |
| Item fields | `envId`, `serviceId`, `contextId`, `objectId`, `objectType`, `displayName`, … and where the widget gets `envId` and `contextId` at run time |
| Drop target | Whether the native client accepts a drop from a web widget in a browser, or only from a widget inside the native app's own dashboard panel |

## 3. Calls the write widget would need (NOT for Insight)

These are listed for the design in `design-write-widget.md`. **Insight must never call them.**

| What for | To find out |
| --- | --- |
| Create an implement relation (logical part → physical part) | Is there a public web service for it at all on our release? Method, path, body, required rights. If not: is there a native-side scripting or batch route? |
| Remove an implement relation (undo) | Same |
| CSRF token for changes | The endpoint and header name the platform uses; how long a token is valid |
| Locking / maturity rules | Which states allow the link to be created; what error comes back otherwise |

## 4. How to fill this in

1. Log in to Developer Assistance for our release (needs a Dassault Systèmes account with access).
2. For each row above, look up the web service (usually under *3DEXPERIENCE platform web services* / *REST API reference*, per app such as 3DSpace or 3DSearch) and note path, method, parameters and the response fields we need.
3. Save anything you want to keep as reference in `data-local/` (git-ignored), not in git.
4. Try each read call on the test environment with the Request inspector (live mode, pilot only), and compare the answer shape with `src/api/types.ts`.
5. Only then replace the `TODO_VERIFY` in `config/endpoints.json` and `config/platform.json`.
