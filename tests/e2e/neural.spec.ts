/**
 * Neural Lab end to end: the page is reachable from the module menu, the
 * hero and workbench run real models in the worker, the search comparison
 * completes, a model that fails its checksum is refused, Save-Data holds
 * every download until the visitor asks, and no other page downloads the
 * runtime or a model.
 */
import { expect, test } from '@playwright/test';

const RUN_TIMEOUT = 60_000;

test('the Neural Lab menu entry leads to the Neural Lab', async ({ page, isMobile }) => {
  await page.goto('/play/');
  await page.getByRole('navigation', { name: 'Modules' }).getByRole('link', { name: 'Neural' }).click();
  await expect(page).toHaveURL(/\/neural-lab\/$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Neural Lab');
  if (!isMobile) await expect(page.getByRole('navigation', { name: 'Modules' }).getByRole('link', { name: 'Neural' })).toHaveAttribute('aria-current', 'page');
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Neural Lab');
});

test('the hero runs the recurrent model and rests on its last round with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/neural-lab/');
  const hero = page.getByRole('figure').first();
  await expect(hero.getByText(/^Forward pass [\d.]+ ms on this device$/)).toBeVisible({ timeout: RUN_TIMEOUT });
  // The same masked decode as the published evaluation: 48 of the 55 empty cells right after round 8.
  await expect(hero.getByText(/^Round 8 of 8: 48 of 55 empty cells right/)).toBeVisible();
  await hero.getByRole('radio', { name: /^Before the model/ }).click();
  await expect(hero.getByText(/^Before the model: every legal digit equally likely/)).toBeVisible();
  await expect(hero.getByRole('button', { name: 'Play' })).toBeEnabled();
});

test('the workbench runs a chosen model and compares with the solution only on request', async ({ page }) => {
  await page.goto('/neural-lab/?model=cnn-small');
  const workbench = page.locator('section[aria-labelledby="workbench"]');
  await expect(workbench.getByRole('radio', { name: /CNN/ })).toHaveAttribute('aria-checked', 'true', { timeout: RUN_TIMEOUT });
  await expect(workbench.getByText('Forward pass', { exact: true }).locator('..')).not.toContainText('—', { timeout: RUN_TIMEOUT });
  await expect(workbench.getByText(/empty cells match the solution/)).toHaveCount(0);
  await workbench.getByRole('button', { name: 'Compare with the solution' }).click();
  await expect(workbench.getByText(/^\d+ of \d+ empty cells match the solution/)).toBeVisible();
  await workbench.getByRole('radio', { name: /Graph neural network/ }).click();
  await expect(page).toHaveURL(/model=gnn-small/);
  await expect(workbench.getByText('Round 4 of 4')).toBeVisible({ timeout: RUN_TIMEOUT });
});

test('the search comparison solves the board with and without the model', async ({ page }) => {
  await page.goto('/neural-lab/');
  const search = page.locator('section[aria-labelledby="search"]');
  await search.getByRole('button', { name: 'Solve this board four ways' }).click();
  await expect(search.getByText(/placements, no backtracking/)).toBeVisible({ timeout: RUN_TIMEOUT });
  await expect(search.getByText('Solved', { exact: true })).toHaveCount(4);
  await expect(search.getByText(/^On this board the model's order searched \d+ nodes/)).toBeVisible();
});

test('a model that fails its checksum is not run', async ({ page }) => {
  await page.route('**/models/manifest.json', async (route) => {
    const response = await route.fetch();
    const manifest = await response.json();
    for (const m of manifest.models) if (m.id === 'rrn-small') m.sha256 = '0'.repeat(64);
    await route.fulfill({ response, json: manifest });
  });
  await page.goto('/neural-lab/');
  await expect(page.getByText(/The model could not run here\. The downloaded model does not match its published SHA-256 checksum/)).toBeVisible({ timeout: RUN_TIMEOUT });
  const workbench = page.locator('section[aria-labelledby="workbench"]');
  await expect(workbench.getByText('The downloaded model does not match its published SHA-256 checksum. It was not run.')).toBeVisible({ timeout: RUN_TIMEOUT });
  await expect(page.getByText(/^Round 8 of 8/)).toHaveCount(0);
});

test('with Save-Data on, nothing heavy downloads until the visitor asks', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'navigator.connection is Chromium only');
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'connection', { configurable: true, get: () => ({ saveData: true }) });
  });
  const heavy: string[] = [];
  page.on('request', (r) => {
    if (/\.wasm(\?|$)|\.onnx(\?|$)/.test(r.url())) heavy.push(r.url());
  });
  await page.goto('/neural-lab/');
  const hero = page.getByRole('figure').first();
  const workbench = page.locator('section[aria-labelledby="workbench"]');
  await expect(hero.getByText('Data saver is on, so nothing has been downloaded.')).toBeVisible();
  await expect(workbench.getByText('Data saver is on, so no model has been downloaded.')).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(heavy).toEqual([]);
  // One answer covers the page: the hero's button also lets the workbench run.
  await hero.getByRole('button', { name: /^Load the model/ }).click();
  await expect(hero.getByText(/^Forward pass [\d.]+ ms on this device$/)).toBeVisible({ timeout: RUN_TIMEOUT });
  await expect(workbench.getByText('Forward pass', { exact: true }).locator('..')).not.toContainText('—', { timeout: RUN_TIMEOUT });
  expect(heavy.some((u) => /\.wasm/.test(u))).toBe(true);
});

test('other pages never download the runtime or a model', async ({ page }) => {
  const heavy: string[] = [];
  page.on('request', (r) => {
    if (/\.wasm(\?|$)|\/models\/|onnxruntime/.test(r.url())) heavy.push(r.url());
  });
  for (const path of ['/', '/play/', '/laboratory/']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
  }
  expect(heavy).toEqual([]);
});
