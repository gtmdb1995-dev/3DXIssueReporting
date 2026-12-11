import { test, expect, type Page } from '@playwright/test';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * dist/widget.html, the 3DDashboard entry. 3DDashboard itself is not available offline, so a
 * fake `widget` object stands in for it (preferences in memory, onLoad fired at once).
 */
const url = pathToFileURL(fileURLToPath(new URL('../../dist/widget.html', import.meta.url))).href;
const board = fileURLToPath(new URL('../../examples/board-issues-and-cas.json', import.meta.url));

function watch(page: Page) {
  const requests: string[] = [];
  const errors: string[] = [];
  page.on('request', (r) => {
    if (!/^(file|data|blob):/.test(r.url())) requests.push(r.url());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return { requests, errors };
}

/** A stand-in for the 3DDashboard widget object, with preferences preloaded. */
async function fakeDashboard(page: Page, prefs: Record<string, string> = {}) {
  await page.addInitScript((initial) => {
    const store = new Map(Object.entries(initial));
    const writes: string[] = [];
    Object.assign(window, {
      __prefs: store,
      __writes: writes,
      widget: {
        getValue: (n: string) => store.get(n),
        setValue: (n: string, v: string) => {
          writes.push(n);
          store.set(n, v);
        },
        addEvent: (event: string, fn: () => void) => {
          if (event === 'onLoad') setTimeout(fn, 0);
        },
      },
    });
  }, prefs);
}

test('outside 3DDashboard it runs offline and says so', async ({ page }) => {
  const { requests, errors } = watch(page);
  await page.goto(url);
  await expect(page.getByTestId('banner')).toContainText('opened outside 3DDashboard');
  await expect(page.getByTestId('mode')).toHaveText('Offline');
  await expect(page.getByTestId('new-board')).toBeVisible();
  expect(requests).toEqual([]);
  expect(errors).toEqual([]);
});

test('inside 3DDashboard with the live connection off: synthetic data, settings in widget preferences only', async ({ page }) => {
  const { requests, errors } = watch(page);
  await fakeDashboard(page);
  await page.goto(url);
  await expect(page.getByTestId('banner')).toContainText('Live connection not active: The live connection is switched off');
  await expect(page.getByTestId('mode')).toHaveText('Offline');

  await page.getByTestId('import-board').setInputFiles(board);
  await expect(page.getByTestId('board-notice')).toContainText('Imported 1 board and 4 new datasets');
  await expect(page.getByTestId('board-notice')).not.toContainText('could not be kept');
  const saved = await page.evaluate(() => {
    const w = window as unknown as { __prefs: Map<string, string>; __writes: string[] };
    return { writes: [...new Set(w.__writes)].sort(), boards: w.__prefs.get('insightBoards') ?? '', local: localStorage.length };
  });
  expect(saved.writes).toEqual(['insightBoards', 'insightDatasets']);
  expect(saved.boards).toContain('Issues & Change Actions');
  expect(saved.local, 'nothing in browser storage').toBe(0);
  expect(requests).toEqual([]);
  expect(errors).toEqual([]);

  // A new page load reads the board back from the preferences.
  const prefs = await page.evaluate(() => Object.fromEntries((window as unknown as { __prefs: Map<string, string> }).__prefs));
  const next = await page.context().newPage();
  await fakeDashboard(next, prefs);
  await next.goto(url);
  await expect(next.getByTestId('board-list')).toContainText('Issues & Change Actions');
});

test('inside 3DDashboard: starts even when onLoad never comes, and logs its start-up steps', async ({ page }) => {
  const { requests, errors } = watch(page);
  const logs: string[] = [];
  page.on('console', (m) => {
    if (m.text().startsWith('[Insight widget]')) logs.push(m.text());
  });
  await page.addInitScript(() => {
    // A dashboard whose onLoad already fired before the widget script ran.
    Object.assign(window, { widget: { getValue: () => undefined, setValue: () => undefined, addEvent: () => undefined } });
  });
  await page.goto(url);
  await expect(page.getByTestId('banner')).toContainText('Live connection not active', { timeout: 10_000 });
  expect(logs.join('\n')).toContain('widget object: yes');
  expect(logs.join('\n')).toContain('no onLoad within 3 s');
  expect(requests).toEqual([]);
  expect(errors).toEqual([]);
});
