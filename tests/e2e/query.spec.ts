import { test, expect } from '@playwright/test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const url = pathToFileURL(fileURLToPath(new URL('../../dist/index.html', import.meta.url))).href;

test('a filtered Issue query shows its API calls in the inspector and the right rows', async ({ page }) => {
  const external: string[] = [];
  page.on('request', (r) => {
    if (!r.url().startsWith('file://') && !r.url().startsWith('data:')) external.push(r.url());
  });
  await page.goto(url);
  // The inspector and the advanced tabs are behind "Show technical details".
  await page.getByTestId('show-technical').check();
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

  // Inspector: 4 search pages (the last one empty: the search gives no total) and one read per
  // Issue, all GET. The filter runs in the widget, so it is not in any request.
  const calls = page.getByTestId('call');
  await expect(calls).toHaveCount(4 + 300);
  await expect(page.locator('[data-testid="call"] [data-col="method"]', { hasText: 'POST' })).toHaveCount(0);
  const search = calls.filter({ has: page.locator('[data-col="path"]', { hasText: '3dspace/TODO_VERIFY/resources/v1/modeler/dsiss/issue/search' }) });
  await expect(search).toHaveCount(4);
  await search.first().click();
  await expect(page.getByTestId('inspector')).toContainText('"$top": 100');

  // Follow relationships of the first row: those calls go through the gate too
  await page.locator('[data-testid="results"] tbody tr').first().click();
  await expect(page.getByTestId('related')).toContainText('Reported Against');
  await expect(page.getByTestId('related')).toContainText('Resolved By');
  await expect.poll(async () => calls.count()).toBeGreaterThan(4 + 300);
  await expect(page.getByTestId('inspector')).toContainText('0 rejected');

  expect(external).toEqual([]);
});
