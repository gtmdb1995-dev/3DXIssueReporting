import { test, expect } from '@playwright/test';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** The Spaces tab: status per logical part, filters, and the drag content of a part not placed yet. */
const url = pathToFileURL(fileURLToPath(new URL('../../dist/index.html', import.meta.url))).href;

test('space relations: statuses, filter by tile and matrix, drag the intended catalog part', async ({ page }) => {
  const requests: string[] = [];
  const errors: string[] = [];
  page.on('request', (r) => {
    if (!/^(file|data|blob):/.test(r.url())) requests.push(r.url());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.getByTestId('tab-spaces').click();
  const rows = page.getByTestId('space-row');
  await expect(rows.first()).toBeVisible();
  const total = await rows.count();

  // The tiles add up to every logical part.
  let sum = 0;
  for (const s of ['placed', 'wrongSpace', 'noVolume', 'implementMissing', 'notPlaced', 'noIntendedSpace']) {
    sum += Number((await page.getByTestId(`space-tile-${s}`).locator('.n').innerText()).trim());
  }
  expect(sum).toBe(total);

  // "Not placed": only those rows, each with a drag handle and a volume to drop under.
  await page.getByTestId('space-tile-notPlaced').click();
  const n = await rows.count();
  expect(n).toBeGreaterThan(0);
  expect(n).toBeLessThan(total);
  for (const text of await rows.allInnerTexts()) expect(text).toContain('Not placed');
  await expect(page.getByTestId('space-drag')).toHaveCount(n - (await rows.filter({ hasNotText: 'CAT-' }).count()));

  // Dragging hands over the intended catalog part (nothing is sent anywhere).
  const content = await page.getByTestId('space-drag').first().evaluate((el) => {
    const dt = new DataTransfer();
    el.dispatchEvent(new DragEvent('dragstart', { dataTransfer: dt, bubbles: true }));
    return JSON.parse(dt.getData('text/plain'));
  });
  expect(content).toMatchObject({ protocol: '3DXContent', data: { items: [{ serviceId: '3DSpace', objectType: 'CatalogPart' }] } });
  expect(content.data.items[0].displayName).toMatch(/^CAT-\d{4} /);

  // A matrix cell filters to one space and status.
  await page.getByTestId('space-tile-notPlaced').click();
  await page.getByTestId('space-matrix').locator('button.cell.wrongSpace').first().click();
  for (const text of await rows.allInnerTexts()) expect(text).toContain('Wrong space');

  // Read-only and index-only: searches only (and the schema), nothing refused, no network.
  await expect(page.getByTestId('inspector')).toContainText('0 rejected');
  const calls = await page.getByTestId('call').allInnerTexts();
  expect(calls.filter((t) => /\bGET\b/.test(t) && !/types/.test(t))).toEqual([]);
  expect(requests).toEqual([]);
  expect(errors).toEqual([]);
});

test('the space demo report opens with every visual working, on every tab, and matches the Spaces tab', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.getByTestId('tab-spaces').click();
  const notPlaced = Number((await page.getByTestId('space-tile-notPlaced').locator('.n').innerText()).trim());
  const missing = Number((await page.getByTestId('space-tile-implementMissing').locator('.n').innerText()).trim());

  await page.getByTestId('tab-boards').click();
  await page.getByTestId('load-space-demo').click();
  await expect(page.getByTestId('board-title')).toHaveText('Demo: Space relations');
  for (const [tab, count] of [['tab1', 7], ['tab2', 6], ['tab3', 3]] as const) {
    await page.getByTestId(`board-tab-${tab}`).click();
    const grid = page.getByTestId('board-grid');
    await expect(grid.locator('article.visual')).toHaveCount(count);
    await expect(grid.getByText('Loading…')).toHaveCount(0);
    await expect(grid.getByRole('alert')).toHaveCount(0);
    await expect(grid.getByTestId('visual-hint')).toHaveCount(0);
  }
  const kpi = page.getByTestId('board-grid').locator('article.visual', { hasText: 'Without implement relation (to place or to link)' });
  await expect(kpi).toContainText(String(notPlaced + missing));
  await expect(page.getByTestId('inspector')).toContainText('0 rejected');
  expect(errors).toEqual([]);
});
