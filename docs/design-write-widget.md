# Design – "Implement Linker": a separate widget that creates implement relations

Status: **proposal, not built.** For decision by the owner and the platform owner. Nothing in this document changes the Insight widget, which stays read-only (CLAUDE.md hard rule 1).

## 1. Problem

In the logical design every logical part has an instance identifier (e.g. `100A001`), an intended space and an intended catalog part. In the physical design a physical part is created with the same identifier. The **implement relation** links the two. When it is missing, Insight's Spaces tab shows *Implement relation missing*: a physical part with the same identifier exists, but nothing links them. Today someone fixes these one by one in the native client.

Goal: let an authorised user create those missing links in one go, safely, from a list they review first.

## 2. Why a separate widget

| | Insight (today) | Implement Linker (proposed) |
| --- | --- | --- |
| Changes data | Never | Yes: creates (and can remove) implement relations only |
| Who uses it | Everyone | A small group with the right role |
| Security review | Done for a read-only tool | Its own review |
| Code | This repository | Its own repository (or a clearly separate package) |

Keeping them apart means Insight's read-only guarantee, its tests and its security approval stay valid. A bug in the linker cannot turn Insight into a tool that writes.

The linker may reuse Insight's read side (finding the pairs is the same logic as `src/engine/space-report.ts`). The write code exists only in the linker.

## 3. How it works for the user

1. **Find.** The widget reads (index searches, like Insight) the logical parts of a chosen system without an implement relation, and the physical parts with the same identifier.
2. **Propose.** It lists proposed links. A pair is proposed only when:
   - the identifiers are exactly equal;
   - exactly one physical part has that identifier within the same system (otherwise: *ambiguous*, shown but never linked);
   - the physical part is not already implementing another logical part.
3. **Review.** The user ticks the links to create. *Dry run* is on by default: it shows what would happen and changes nothing.
4. **Check again and write.** For each ticked pair, just before writing, the widget re-reads both objects (still unlinked? state allows change? still exactly one match?). Then it creates the link with one call, under the **user's own account and rights**.
5. **Report.** A result per pair: created, skipped (and why), or failed (with the platform's message). A log of created links is kept (downloadable), so they can be removed again if needed.

## 4. Safety rules

| Rule | Why |
| --- | --- |
| Only one kind of change: create (and remove, for undo) an implement relation | Smallest possible write surface |
| Only the user's own session, rights and security context | The platform's own access rules still apply |
| Dry run first; explicit confirmation with a count ("Create 12 links?") | No accidental bulk change |
| At most N links per run (configurable, e.g. 50) | Limits damage from a wrong match |
| Ambiguous or changed pairs are skipped, never guessed | Correctness over completeness |
| Re-check each pair right before writing | Data may have changed since it was listed |
| Writes one at a time, stops after repeated errors | No flood of failing requests |
| Only users with a named role see the write button | Least privilege |
| Every change logged (who, when, which pair, result) | Audit and undo |
| Same gateway design as Insight, but with an allowlist of exactly the write endpoints needed | One reviewed door |

## 5. Technical outline

- Same stack as Insight (Vue 3, TypeScript, single-file build, 3DDashboard widget).
- A **write gateway** next to a read gateway: the write gateway allows only the specific endpoint(s) for creating and removing an implement relation, and only with a body that matches the expected shape (logical part id, physical part id).
- Changes on the platform need a CSRF token and the security context header; both are requested only by the write gateway, right before a write. (Insight never does this.)
- Tests: every write rule has a test; an offline transport simulates the platform, including refusals (locked object, wrong state, no rights), so the full flow can be tested without a platform.

## 6. Open questions (must be answered before building)

1. **Is there a web service that creates an implement relation** between a logical and a physical part on our release? This decides everything. If there is none, the route is native-side (e.g. a script in the native client) or a server-side batch tool, and the linker becomes a "prepare and export the list" tool. → `platform-apis.md` §3.
2. Exact endpoint, method, body, CSRF handling and error responses.
3. Which maturity states and locks block the change.
4. Approval from the platform owner and security: who may use it, the maximum per run, where the log is kept.
5. Matching rule: is "same identifier within the same system" always right? Any exceptions (copies, variants, re-used identifiers)?

## 7. Plan

| Step | Result |
| --- | --- |
| 1. Answer question 1 on the test environment | Go / no-go for a web-service route |
| 2. Security and platform owner approval of this design | Agreed limits and roles |
| 3. Build offline (synthetic data, simulated write endpoint) with tests | Reviewable prototype |
| 4. Pilot on the test environment, dry run only | Proposals checked against reality |
| 5. Pilot with writes, small group, low limit | First real links, with log |

Until step 1 is answered, Insight already helps: the Spaces tab lists every *Implement relation missing* pair, and its CSV export can serve as the work list.
