import { test, expect, type Page } from '@playwright/test';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * Load on the platform: a report loads only its open tab, reads relations through the search
 * index (no per-object reads), answers a tab it has seen from the cache, and Refresh is limited.
 */
const url = pathToFileURL(fileURLToPath(new URL('../../dist/index.html', import.meta.url))).href;

/** Calls really sent, from the inspector header ("N calls through the read-only gate"). */
const calls = async (page: Page) => Number(/(\d+) calls? through/.exec(await page.getByTestId('inspector').innerText())?.[1] ?? NaN);

test('the demo report: open tab only, index searches only, cache on return, Refresh once a minute', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.getByTestId('load-demo').click();
  const grid = page.getByTestId('board-grid');
  await expect(grid.locator('article.visual')).toHaveCount(7);
  await expect(grid.getByText('Loading…')).toHaveCount(0);
  const firstTab = await calls(page);
  expect(firstTab).toBeLessThan(30);

  await page.getByTestId('board-tab-tab3').click();
  await expect(grid.getByText('Loading…')).toHaveCount(0);
  await expect(grid.getByRole('alert')).toHaveCount(0);
  const afterTab3 = await calls(page);
  expect(afterTab3).toBeGreaterThan(firstTab);

  // Every call is a search on the index (POST) or the one schema read: no per-object reads.
  const methods = await page.getByTestId('call').allInnerTexts();
  expect(methods.filter((t) => /\bGET\b/.test(t) && !/types/.test(t))).toEqual([]);

  // Back to the first tab: answered from memory.
  await page.getByTestId('board-tab-tab1').click();
  await expect(grid.locator('article.visual')).toHaveCount(7);
  await expect(grid.getByText('Loading…')).toHaveCount(0);
  expect(await calls(page)).toBe(afterTab3);

  // Refresh asks again, then waits a minute before it can be used again.
  const refresh = page.getByTestId('refresh');
  await refresh.click();
  await expect(grid.getByText('Loading…')).toHaveCount(0);
  await expect.poll(() => calls(page)).toBeGreaterThan(afterTab3);
  await expect(refresh).toBeDisabled();
  await expect(refresh).toContainText(/Refresh \(\d+ s\)/);
  await expect(page.getByTestId('inspector')).toContainText('0 rejected');
  expect(errors).toEqual([]);
});
