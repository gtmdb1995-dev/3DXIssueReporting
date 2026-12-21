# Platform API: R2026x services and how the widget uses them

Status: **built against the documentation, not yet verified on our platform.** The documentation checked
(2026-12-10) is the public Developer Assistance for **3DEXPERIENCE R2026x on-premise (FD04)**:
Issue Web Services `dsiss` v1.4.0, Change Action Web Services `dslc` v1.13.0, Engineering Web Services
`dseng` v1.4.1. Nothing has been called on a real platform yet.

Every value to verify (the 3DSpace address, the documented paths behind a `TODO_VERIFY/` prefix, and the
platform names of custom and classification attributes behind `TODO_VERIFY:`) has its default in
**`config/platform-values.json`**, with a note per entry on what it is and how to check it. The real
values are entered by the platform admin in the widget's settings in 3DDashboard and never go into git. The prefix on
the address and paths keeps the live transport locked (CLAUDE.md rule 6). The platform spike removes it
after calling each one on our test environment. `config/endpoints.json` keeps which calls are allowed
(method, service). The questions for the platform admin are in `docs/platform-admin-brief.md`.

## 1. The calls the widget makes

All calls are **GET** requests on **3DSpace**, relative to the 3DSpace service URL (on-premise example:
`https://3dspace.mydomain:443/3dspace`). The widget needs no POST, no CSRF token and no write call.

| Endpoint key | Call | Used for |
|---|---|---|
| `issueSearch` | `GET resources/v1/modeler/dsiss/issue/search?$searchStr=&$top=&$skip=` | Find Issues. Returns **references only**: `{ "issue": [{ source, type, identifier, relativePath }] }`. |
| `issueRead` | `GET resources/v1/modeler/dsiss/issue/{id}?$fields=` | One Issue. `$fields` adds `affectedItems` (Reported Against) and `resolvedBy` (Resolved By). |
| `changeActionSearch` | `GET resources/v1/modeler/dslc/changeaction/search?$searchStr=&$top=&$skip=` | Find Change Actions (`{ "changeAction": [refs] }`). |
| `changeActionRead` | `GET resources/v1/modeler/dslc/changeaction/{id}?$fields=` | One Change Action. `$fields` adds `proposedChanges` (Affected Item: `[].where`) and `realizedChanges` (Realized Item: `[].where`). |
| `engItemSearch` | `GET resources/v1/modeler/dseng/dseng:EngItem/search?$searchStr=&$top=&$skip=` | Find items. Returns the objects themselves: `{ totalItems, member: [...] }`. |
| `engItemRead` | `GET resources/v1/modeler/dseng/dseng:EngItem/{id}` | One item (`{ totalItems, member: [item] }`), e.g. an affected item. |

Every call carries the header **`SecurityContext`**: `ctx::Role.Organization.CollabSpace`, URL-encoded.
`$top` accepts at most 1000. Errors come back as `{ errorCode, errorMessage }`.

The same services also offer write calls (`POST issue`, `PATCH issue/{id}`, `POST issue/{id}/approve|reject`,
`POST/PATCH/DELETE changeaction`, `PUT changeaction/{id}/cancel|approve|reject|hold|resume`). None of them
is in `config/endpoints.json`, and the gateway refuses them by method and by path.

## 2. How the code is built around them

| Piece | File | What it does |
|---|---|---|
| Model | `src/api/platform-model.ts` | The concepts, attributes, states and relationships, and where each lives on the platform: endpoint keys, response field names (e.g. `dueDate` ← `"Due Completion Date"`), `$fields` values and where the references sit in the response. The UI's schema comes from here: the platform has no schema call. |
| Mapping | `src/api/platform-mapping.ts` | Pure translation: platform JSON → the engine's `PlatformObject` (dates to `YYYY-MM-DD`, text to numbers), references → ids. The offline transport uses the reverse, so both directions are tested against each other. |
| Builders | `src/api/builders/search.ts`, `read.ts` | Build the exact GET requests above. |
| Gateway | `src/api/gateway/` | Unchanged rules. New: it adds the user's `SecurityContext` header to every request and checks and logs it like any other header; a literal path (`.../issue/search`) wins over a template (`.../issue/{id}`). |
| Reader | `src/engine/reader.ts` | Searches page by page, reads each object, follows relationships. Reads every object **once per run** (cache), and keeps at most `readConcurrency` calls in flight for the whole run. |
| Query | `src/engine/query.ts` | Filter and sort, applied in the widget after reading, because the search service only takes a search text. |
| Offline | `src/api/transports/offline/interpreter.ts` | Answers the six calls from the synthetic data in exactly the R2026x shapes. |
| Live | `src/api/gateway/create.ts`, `src/widget.ts` | Needs the flag, verified paths and URL, **and** a security context (widget preference `securityContext`). Platform error messages are passed on. |

### Costs to know about

- **One call per object.** The Issue and Change Action searches return ids only, so 5,000 rows means
  5,000 reads (plus the search pages). Related objects are read with the same call (`$fields`) where
  possible, and every object only once per run. `readConcurrency` (default 6) limits the load.
- **Filters run in the widget.** A filter on state or owner does not make the search smaller. Use the
  search text (`$searchStr`) to narrow it, and keep `maxRowsPerRefresh` realistic.
- **Reverse relationships are expensive.** The platform only gives relationships from Issue to Change
  Action and from Change Action to item. "Issues of this Change Action" is answered by reading all Issues
  once per run and indexing them. If that hits the row cap, the result says it may be incomplete.
- **The search gives no total.** The widget pages until a page comes back short, so it always makes one
  extra (empty) page call when the count is an exact multiple of the page size.

## 3. Changes to the data model

The synthetic data now uses the documented R2026x values, so reports built offline work live:

| | Before (illustrative) | Now (R2026x) |
|---|---|---|
| Issue states | Draft, Assigned, Active, Review, Closed | Create, Assign, Active, Review, Closed |
| Issue priorities | Low, Medium, High, Urgent | Low, Medium, High |
| Change Action states | Draft, In Work, In Approval, Completed, Cancelled | Prepare, In Work, In Approval, Approved, Complete |

The example datasets, the demo board and the team reports in `config/reports/` were updated to match.
Saved boards that filter on the old names need the same change.

## 4. Still open (needs the platform or the owner)

1. **Run the spike.** Call each GET above once on the test environment, compare the responses with
   `src/api/platform-mapping.ts`, then enter the 3DSpace URL and the checked paths (without the
   `TODO_VERIFY/` prefix) in the widget settings.
2. **Date format.** The mapping reads ISO dates and `M/D/YYYY h:mm:ss AM`; check what our 3DSpace returns.
3. **`$searchStr` syntax.** Free text only, or also field conditions (state, owner)? If the latter, the
   builders can push filters to the platform and save many reads.
4. **Security context.** How users pick it: a widget preference (as built), or a list read from 3DSpace.
5. **3DSpace URL.** As built it comes from `config/platform.json`. The documented alternative is
   `DS/i3DXCompassServices/i3DXCompassServices` → `getServiceUrl({ serviceName: '3DSpace' })` at runtime.
6. **Item types and states, and mass.** Engineering states and type names are not enumerated in the
   docs. `mass` has no documented field (`TODO_VERIFY:mass` in `config/platform-values.json`); it stays empty live until set.
7. **Documents.** Items of type Document are read through the Engineering service, like parts. If our
   data model keeps documents elsewhere, they need their own read endpoint.
8. **Call volume.** Agree with the platform team on `readConcurrency` and `maxRowsPerRefresh`.
9. **Additional App** registration for the pilot group, with the `securityContext` preference.
10. **Contexts.** Issues and Change Actions are linked to their context (DSKSystem, Design Space
    Reference, Manufacturing Space Reference) through `$fields=contexts`, which both services document.
    To verify: the layout of the references in that block (built as a plain list), and **which service
    reads a context object** (name, title, type). `contextSearch` and `contextRead` in
    `config/platform-values.json` are placeholders (`TODO_VERIFY/context/...`) until that is known.
11. **Input Milestone** (formerly *Milestone Review*). A classification attribute on Issues (PDR, CDR,
    more values may follow). The owner confirmed (2026-12-21) that it is `Input_MilestoneCCMAttr` of
    *Engineering Main Issue* (item 13); internal name `milestoneReview`, so saved reports keep working.
    Where the Issue read returns it is not documented: probably in `$fields=customerAttributes` or a
    classification service. Until verified the model reads field `TODO_VERIFY:Input_MilestoneCCMAttr`
    (`config/platform-values.json`), which stays empty live; the reports on it then show "(empty)".
12. **Escalation switch.** Our custom yes/no attribute on Issues that puts an Issue on the escalation
    list (the *Escalations* team report: switch on, not Closed, due date passed). Its real attribute
    name and where the Issue read returns it are not known: probably `$fields=customerAttributes`.
    Until verified the model reads field `TODO_VERIFY:Escalation` (`config/platform-values.json`), which
    stays empty live, so the Escalations report then shows no Issues.
13. **Classification *Engineering Main Issue*.** Our Issues carry this classification with four
    attributes: `Change_CategoryCCMAttr`, `External_Input_IDCCMAttr`, `Input_MilestoneCCMAttr`,
    `Issue_NatureCCMAttr` (the platform adds `CCMAttr`). The widget shows them as *Change Category*,
    *External Input ID*, *Input Milestone* and *Issue Nature* (`classLabel` in
    `src/api/platform-model.ts`); Input Milestone is item 11, the other three are text, because their
    values are not known yet. To verify: under which
    name the Issue read returns them (maybe with an extension prefix, maybe only with a `$fields` value
    such as `customerAttributes`). If a `$fields` value or a nested block is needed, that is a code
    change in the builders and mapping, not only a value in `config/platform-values.json`.
14. **Classification *Engineering Sub Issue*** on Change Actions (owner, 2026-12-21): `Estimated_hoursCCMAttr`,
    `Notification_CardCCMAttr`, `Spent_hoursCCMAttr`, `Sub_Issue_StatusCCMAttr`, `Sub_Issue_TypeCCMAttr`,
    `SubcontractorCCMAttr`, shown with the same label rule (*Estimated hours*, *Notification Card*, ...).
    The hours are numbers, the rest text. Same open point as item 13, for the Change Action read.
