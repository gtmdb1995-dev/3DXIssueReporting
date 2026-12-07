import { defineConfig } from '@playwright/test';

// E2E runs against the built single file via file:// (npm run build first).
export default defineConfig({
  testDir: 'tests/e2e',
  reporter: 'list',
  use: { trace: 'off' },
});
