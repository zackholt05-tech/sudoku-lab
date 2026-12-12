import { expect, test } from '@playwright/test';
import { importFixtureHistory, startNewGame, storedEvents } from './helpers';

test('resets all history from Analytics', async ({ page }) => {
  await importFixtureHistory(page);
  await expect(page.getByRole('heading', { name: 'No solve history yet' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Reset history' }).click();
  const dialog = page.getByRole('dialog', { name: 'Reset all history?' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Reset history' }).click();

  await expect(dialog).toBeHidden({ timeout: 10_000 });
  await expect(page.getByText('No solve history yet')).toBeVisible({ timeout: 10_000 });
  const stored = await storedEvents(page);
  expect(stored.events).toEqual([]);
  expect(stored.lastSeq).toEqual({});
});

test('a game open in another tab is discarded, not written back', async ({ context }) => {
  const play = await context.newPage();
  const grid = await startNewGame(play);
  await grid.getByRole('gridcell', { name: /, empty$/ }).first().click();
  await play.keyboard.press('n');
  await play.keyboard.press('4');
  await expect.poll(async () => (await storedEvents(play)).events.some((e) => e.kind === 'note_toggle')).toBe(true);
  const [oldId] = Object.keys((await storedEvents(play)).lastSeq);

  const other = await context.newPage();
  await other.goto('/analytics/');
  await other.getByRole('button', { name: 'Settings' }).click();
  await other.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Reset history' }).click();
  await other.getByRole('dialog', { name: 'Reset all history?' }).getByRole('button', { name: 'Reset history' }).click();
  await expect(other.getByRole('status').filter({ hasText: /^History reset: 1 session deleted\.$/ })).toBeVisible({ timeout: 10_000 });

  // The Play tab returns to the start screen, and the old session never comes back.
  await expect(play.getByRole('region', { name: 'Choose a puzzle' })).toBeVisible({ timeout: 15_000 });
  await expect(grid).toHaveCount(0);
  await play.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await play.waitForTimeout(500);
  const after = await storedEvents(play);
  expect(Object.keys(after.lastSeq)).not.toContain(oldId);
  expect(after.events.filter((e) => e.sessionId === oldId)).toEqual([]);
  await expect(play.getByText('This game is open in another tab')).toHaveCount(0);
});

test('resetting from the Play page returns to the start screen', async ({ page }) => {
  const grid = await startNewGame(page);
  await grid.getByRole('gridcell', { name: /, empty$/ }).first().click();
  await page.keyboard.press('n');
  await page.keyboard.press('4');
  await expect.poll(async () => (await storedEvents(page)).events.some((e) => e.kind === 'note_toggle')).toBe(true);
  const [oldId] = Object.keys((await storedEvents(page)).lastSeq);

  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Reset history' }).click();
  await page.getByRole('dialog', { name: 'Reset all history?' }).getByRole('button', { name: 'Reset history' }).click();
  await expect(page.getByRole('status').filter({ hasText: /^History reset: 1 session deleted\.$/ })).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press('Escape');

  const chooser = page.getByRole('region', { name: 'Choose a puzzle' });
  await expect(chooser).toBeVisible({ timeout: 15_000 });
  await expect(grid).toHaveCount(0);
  await chooser.getByRole('button', { name: /^Generate \w+ puzzle$/ }).click();
  await expect(grid).toBeVisible({ timeout: 15_000 });
  await expect(grid.getByRole('gridcell', { name: /, notes / })).toHaveCount(0);
  await expect.poll(async () => Object.keys((await storedEvents(page)).lastSeq), { timeout: 15_000 }).toEqual([expect.not.stringMatching(oldId)]);
  await expect(page.getByText('This game is open in another tab')).toHaveCount(0);
});
