import { expect, test } from '@playwright/test';
import { importFixtureHistory } from './helpers';

test.describe('Analytics', () => {
  test('shows an empty state before any games are recorded', async ({ page }) => {
    await page.goto('/analytics/');
    await expect(page.getByText('No solve history yet')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('link', { name: 'Play a puzzle' })).toBeVisible();
  });

  test('summarises imported history, filters it, and exports what is shown', async ({ page }) => {
    await importFixtureHistory(page);
    await expect(page.getByText('17 of 17 sessions')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('rowheader', { name: /Easy/ }).first()).toBeVisible();

    await page.getByRole('button', { name: 'Hard', exact: true }).click();
    await expect(page.getByText('2 of 17 sessions')).toBeVisible();

    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export CSV' }).click();
    const csv = await (await download).createReadStream();
    const text = await new Promise<string>((res) => {
      let s = '';
      csv.on('data', (c) => (s += c));
      csv.on('end', () => res(s));
    });
    const lines = text.trim().split(/\r?\n/);
    expect(lines[0]).toContain('metrics_version');
    expect(lines).toHaveLength(3);
  });

  test('a chart point opens the session in Review', async ({ page }) => {
    await importFixtureHistory(page);
    const chart = page.getByRole('img', { name: /completions\. Use left and right arrows/ }).first();
    await expect(chart).toBeVisible({ timeout: 20_000 });
    await chart.focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/review\/\?session=s-[0-9a-f]{16}/);
    await expect(page.getByRole('heading', { name: 'Observed' })).toBeVisible({ timeout: 15_000 });
  });
});
