import { test, expect } from '@playwright/test';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const distIndex = fileURLToPath(new URL('../../dist/index.html', import.meta.url));

test.beforeAll(() => {
  if (!existsSync(distIndex)) throw new Error('dist/index.html missing: run `npm run build` first');
});

test('dist/index.html opens from file:// with no network and loads the schema', async ({ page }) => {
  const requests: string[] = [];
  const errors: string[] = [];
  page.on('request', (r) => {
    if (!r.url().startsWith('file://') && !r.url().startsWith('data:')) requests.push(r.url());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  const url = pathToFileURL(distIndex).href;
  await page.goto(url);

  await expect(page.getByTestId('title')).toHaveText('Insight Widget');
  await expect(page.getByTestId('tab-boards')).toHaveAttribute('aria-selected', 'true');
  await page.getByTestId('tab-datasets').click();
  await expect(page.getByTestId('ds-concept')).toContainText('Change Action');
  await expect(page.getByTestId('call')).toHaveCount(1);
  expect(requests, 'no network requests').toEqual([]);
  expect(errors, 'no console or page errors').toEqual([]);
});

test('CSP blocks network calls from the standalone page', async ({ page }) => {
  await page.goto(pathToFileURL(distIndex).href);
  const violated = await page.evaluate(
    () =>
      new Promise<string>((resolve) => {
        document.addEventListener('securitypolicyviolation', (e) => resolve(e.effectiveDirective), { once: true });
        fetch('https://example.invalid/').catch(() => undefined);
        setTimeout(() => resolve('none'), 2000);
      }),
  );
  expect(violated).toBe('connect-src');
});
