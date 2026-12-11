# Third-party components

Runtime dependencies are bundled into `dist/index.html`. Dev dependencies are used only to build, lint and test; they are not shipped.
Verify the licences before the security review (PLAN.md §7).

## Runtime (shipped in the bundle)

| Name | Version | Licence | Purpose |
| --- | --- | --- | --- |
| vue | 3.5.47 | MIT | UI framework |
| echarts | 6.1.0 | Apache-2.0 | Charts on boards (tree-shaken: bar, line, pie, grid, legend, tooltip, canvas renderer only) |
| zrender | 6.1.0 | BSD-3-Clause | Drawing library used by ECharts |
| tslib | 2.3.0 | 0BSD | TypeScript helpers used by ECharts |

XLSX and ZIP export use our own small writer (`src/export/`), not a library.

### Notices

Apache-2.0 asks that the NOTICE of ECharts travels with the product. Its text is:

> Apache ECharts
> Copyright 2017-2026 The Apache Software Foundation
>
> This product includes software developed at The Apache Software Foundation.

## Node.js only: passport login (not in the widget pages)

Used by `src/api/transports/passport/` and the `dist-node/` build. Never bundled into `dist/index.html` or `dist/widget.html` (`scripts/check-dist.mjs`).

| Name | Version | Licence | Purpose |
| --- | --- | --- | --- |
| axios | 1.22.0 | MIT | HTTP client for 3DPassport and 3DSpace |
| axios-cookiejar-support | 7.0.0 | MIT | Connects axios to the cookie jar |
| http-cookie-agent | 8.0.0 | MIT | Used by axios-cookiejar-support |
| tough-cookie | 6.1.0 | BSD-3-Clause | Cookie jar for the session cookies |
| pino | 10.4.0 | MIT | Logging (password and cookies redacted) |

## Build and test only (not shipped)

| Name | Version | Licence | Purpose |
| --- | --- | --- | --- |
| vite | 8.4.1 | MIT | Bundler / dev server |
| @vitejs/plugin-vue | 6.1.1 | MIT | Vue SFC support for Vite |
| vite-plugin-singlefile | 2.3.4 | MIT | Inline JS/CSS into one `index.html` |
| typescript | 6.0.3 | Apache-2.0 | Type checking |
| vue-tsc | 3.4.1 | MIT | Type checking of `.vue` files |
| vitest | 5.1.2 | MIT | Unit and read-only tests |
| @vue/test-utils | 2.6.0 | MIT | Mounting components in unit tests |
| jsdom | 31.0.1 | MIT | DOM for unit tests |
| @playwright/test | 1.63.0 | Apache-2.0 | E2E tests against `file://.../dist/index.html` |
| eslint | 10.16.0 | MIT | Linting |
| @eslint/js | 10.0.1 | MIT | ESLint base rules |
| typescript-eslint | 8.74.0 | MIT | TypeScript lint rules |
| eslint-plugin-vue | 10.13.0 | MIT | Vue lint rules |
| vue-eslint-parser | 10.5.1 | MIT | Vue template parser for ESLint |
| eslint-plugin-boundaries | 7.4.5 | MIT | Module boundary rules (only the gateway may import transports) |
| eslint-import-resolver-typescript | 4.4.6 | ISC | Resolves TS imports for the boundaries rule |
| globals | 17.15.0 | MIT | Global variable lists for ESLint |
| @types/node | 26.6.11 | MIT | Node types for config and e2e files |
