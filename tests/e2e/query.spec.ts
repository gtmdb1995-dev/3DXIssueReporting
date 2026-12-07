import { test, expect } from '@playwright/test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const url = pathToFileURL(fileURLToPath(new URL('../../dist/index.html', import.meta.url))).href;

test('a filtered Issue query shows its API calls in the inspector and the right rows', async ({ page }) => {
  const external: string[] = [];
  page.on('request', (r) => {
    if (!r.url().startsWith('file://') && !r.url().startsWith('data:')) external.push(r.url());
  });
  await page.goto(url);
  await page.getByTestId('tab-explore').click();
  await expect(page.getByTestId('concept')).toContainText('Issue');

  // Filter: Maturity State is Active
  await page.getByTestId('add-filter').click();
  const filter = page.getByTestId('filter-0');
  await filter.getByLabel('Filter field').selectOption('state');
  await filter.getByLabel('Filter operator').selectOption('eq');
  await filter.getByLabel('Filter value').selectOption('Active');
  await page.getByTestId('run').click();

  const total = Number(await page.getByTestId('total').textContent());
  expect(total).toBeGreaterThan(0);
  await expect(page.getByTestId('row-count')).toHaveText(String(total));
  const states = await page.locator('[data-testid="results"] td[data-col="state"]').allTextContents();
  expect(states).toHaveLength(total);
  expect(new Set(states.map((s) => s.trim()))).toEqual(new Set(['Active']));

  // Inspector: schema GET + one search POST (newest first), request body shows the filter
  const calls = page.getByTestId('call');
  await expect(calls).toHaveCount(2);
  await expect(calls.first().locator('[data-col="method"]')).toHaveText('POST');
  await expect(calls.first().locator('[data-col="path"]')).toHaveText('3dsearch/TODO_VERIFY/search');
  await calls.first().click();
  await expect(page.getByTestId('inspector')).toContainText('"value": "Active"');

  // Follow relationships of the first row: expand calls go through the gate too
  await page.locator('[data-testid="results"] tbody tr').first().click();
  await expect(page.getByTestId('related')).toContainText('Reported Against');
  await expect(page.getByTestId('related')).toContainText('Resolved By');
  await expect(calls).toHaveCount(4);
  await expect(page.getByTestId('inspector')).toContainText('0 rejected');

  expect(external).toEqual([]);
});
