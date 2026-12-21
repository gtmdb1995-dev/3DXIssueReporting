// @ts-check
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import pluginVue from 'eslint-plugin-vue';
import boundaries from 'eslint-plugin-boundaries';
import globals from 'globals';

/**
 * Module boundaries (CLAUDE.md rule 2, PLAN.md §6):
 * only the gateway may import a transport; nothing outside transports may touch the network.
 */
// Order matters: the first matching descriptor wins, so specific folders come before their parents.
const elements = [
  { type: 'ui', pattern: 'src/ui' },
  { type: 'engine', pattern: 'src/engine' },
  { type: 'builders', pattern: 'src/api/builders' },
  { type: 'gateway', pattern: 'src/api/gateway' },
  { type: 'transports', pattern: 'src/api/transports' },
  { type: 'config-store', pattern: 'src/config-store' },
  { type: 'export', pattern: 'src/export' },
  { type: 'app-config', pattern: 'config' },
  // Files directly in src/api: shared types, the platform model and mapping (pure, no network).
  { type: 'api-types', pattern: 'src/api' },
  // Files directly in src (main.ts, widget.ts, env.d.ts): entry points.
  { type: 'entry', pattern: 'src' },
];

const allow = (from, to) => ({ from: { element: { type: from } }, allow: { to: { element: { types: to } } } });

const NETWORK_GLOBALS = [
  { name: 'fetch', message: 'Network access only inside src/api/transports (CLAUDE.md rule 2).' },
  { name: 'XMLHttpRequest', message: 'Network access only inside src/api/transports (CLAUDE.md rule 2).' },
  { name: 'WAFData', message: 'WAFData only inside src/api/transports/wafdata (CLAUDE.md rule 2).' },
  { name: 'WebSocket', message: 'No network at runtime (CLAUDE.md rule 3).' },
  { name: 'EventSource', message: 'No network at runtime (CLAUDE.md rule 3).' },
];
const NETWORK_PROPS = ['fetch', 'XMLHttpRequest', 'WAFData', 'WebSocket', 'EventSource', 'sendBeacon'].flatMap(
  (property) => [
    { object: 'window', property, message: 'Network access only inside src/api/transports.' },
    { object: 'globalThis', property, message: 'Network access only inside src/api/transports.' },
    { object: 'self', property, message: 'Network access only inside src/api/transports.' },
    { object: 'navigator', property, message: 'Network access only inside src/api/transports.' },
  ],
);

export default tseslint.config(
  { ignores: ['dist/**', 'dist-node/**', 'node_modules/**', 'coverage/**', 'test-results/**', 'playwright-report/**'] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  ...pluginVue.configs['flat/recommended'],
  {
    files: ['**/*.vue'],
    languageOptions: { parserOptions: { parser: tseslint.parser } },
  },
  {
    languageOptions: { globals: { ...globals.browser }, ecmaVersion: 2022, sourceType: 'module' },
  },
  // Source: boundaries + network bans
  {
    files: ['src/**/*.{ts,vue}'],
    plugins: { boundaries },
    settings: {
      'boundaries/elements': elements,
      'boundaries/include': ['src/**/*', 'config/**/*'],
      'import/resolver': { typescript: { alwaysTryTypes: true }, node: true },
    },
    rules: {
      'boundaries/no-unknown-files': 'error',
      'boundaries/dependencies': [
        'error',
        {
          default: 'disallow',
          message: '{{ from.element.type }} must not import {{ to.element.type }} (see PLAN.md §2/§6).',
          policies: [
            allow('entry', ['ui', 'app-config', 'gateway', 'config-store']),
            allow('ui', ['ui', 'engine', 'api-types', 'builders', 'gateway', 'config-store', 'export', 'app-config']),
            allow('engine', ['engine', 'api-types', 'builders', 'gateway', 'app-config']),
            allow('builders', ['builders', 'api-types', 'app-config']),
            // The one door to the platform: only the gateway sees transports.
            allow('gateway', ['gateway', 'api-types', 'transports', 'app-config']),
            allow('transports', ['transports', 'api-types', 'app-config']),
            allow('config-store', ['config-store', 'api-types', 'engine']),
            allow('export', ['export', 'engine', 'api-types']),
            // The platform model reads its platform names from config/platform-values.json.
            allow('api-types', ['api-types', 'app-config']),
          ],
        },
      ],
      'no-restricted-globals': ['error', ...NETWORK_GLOBALS],
      'no-restricted-properties': ['error', ...NETWORK_PROPS],
      'no-restricted-imports': [
        'error',
        {
          paths: ['axios', 'axios-cookiejar-support', 'tough-cookie', 'pino'].map((name) => ({
            name,
            message: 'HTTP client and passport logging only inside src/api/transports/passport (CLAUDE.md rule 2).',
          })),
        },
      ],
    },
  },
  // Transports are the only place that may touch the network.
  {
    files: ['src/api/transports/**/*.ts'],
    rules: { 'no-restricted-globals': 'off', 'no-restricted-properties': 'off' },
  },
  {
    files: ['src/api/transports/passport/**/*.ts'],
    rules: { 'no-restricted-imports': 'off' },
  },
  // Node-side files (configs, e2e, scripts)
  {
    files: ['*.config.{js,ts}', 'eslint.config.js', 'tests/e2e/**/*.ts', 'scripts/**/*.{js,ts,mjs}'],
    languageOptions: { globals: { ...globals.node } },
  },
);
