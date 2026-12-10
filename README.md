# Insight Widget

A **read-only** reporting widget for 3DEXPERIENCE: reports on Issues, Change Actions and space relations (logical vs. physical), built by dragging fields like in Power BI. It never changes platform data.

## Try it

Double-click **`insight-widget.html`**. It is the whole app in one file and works offline on made-up (synthetic) data. Try **Reports → Demo report** or **Space demo**, and the **Spaces** tab.

## Documents

| For | Read |
| --- | --- |
| Users | `docs/user-guide.md` |
| Developers (start here) | `docs/developer-guide.md`, then `docs/technical-design.md` |
| Security review | `docs/security-readonly.md` |
| Administrators | `docs/admin-install.md` |
| Platform calls still to verify | `docs/platform-apis.md` |
| Proposed separate write widget | `docs/design-write-widget.md` |
| Plan and milestones | `PLAN.md` |
| Rules for changing the code | `CLAUDE.md` |

## Commands

```bash
npm install
```

```bash
npm run build
```

```bash
npm test
```

`npm run dev` (dev server), `npm run lint`, `npm run test:e2e`, `npm run typecheck`: see `CLAUDE.md`.
