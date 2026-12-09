import { expect, test } from '@playwright/test';
import { importFixtureHistory } from './helpers';

const MEDIUM = 's-000000000000000b';

test.describe('Review', () => {
  test('lists, searches and deletes stored sessions', async ({ page }) => {
    await importFixtureHistory(page, '/review/');
    await expect(page.getByText('17 of 17')).toBeVisible({ timeout: 20_000 });
    await page.getByRole('searchbox').fill(MEDIUM.slice(-4));
    await expect(page.getByText('1 of 17')).toBeVisible();
    await page.getByRole('searchbox').fill('');

    await page.getByRole('button', { name: `Delete session ${MEDIUM}` }).click();
    await page.getByRole('dialog', { name: 'Delete this session?' }).getByRole('button', { name: 'Delete session' }).click();
    await expect(page.getByText('16 of 16')).toBeVisible({ timeout: 15_000 });
  });

  test('replays a session event by event with keyboard and deep links', async ({ page }) => {
    await importFixtureHistory(page, '/review/');
    await page.getByRole('button', { name: `Replay session ${MEDIUM}` }).click();
    await expect(page).toHaveURL(new RegExp(`session=${MEDIUM}&event=\\d+$`));
    await expect(page.getByRole('heading', { name: 'Observed' })).toBeVisible({ timeout: 15_000 });

    await page.keyboard.press('Home');
    await expect(page).toHaveURL(/event=0$/);
    await expect(page.getByText('#0 · Session started')).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/event=1$/);
    await page.keyboard.press(']');
    await expect(page).not.toHaveURL(/event=1$/);
    await expect(page.getByRole('heading', { name: 'Retrospective checks' })).toBeVisible();

    // A deep link restores the position, and the board reflects that event.
    await page.goto(`/review/?session=${MEDIUM}&event=5`);
    await expect(page.getByText(/^#5 · /)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('gridcell', { name: /changed by this event/ })).toHaveCount(1);
  });

  test('classifies actions, shows evidence and the uncertainty overlay', async ({ page }) => {
    await importFixtureHistory(page, '/review/');
    await page.goto('/review/?session=s-000000000000000e&event=19');
    const logical = page.getByRole('region', { name: 'Logical analysis' });
    await expect(logical).toContainText('Differs from the verified solution and repeats the digit in R1C3.', { timeout: 20_000 });
    await expect(logical).toContainText(/deduction opportunities were open before this action; simplest: Naked Single/);
    await expect(page.getByRole('region', { name: 'Session analysis' })).toContainText(/All \d+ actions analysed\./, { timeout: 30_000 });

    const show = logical.getByRole('button', { name: 'Show' }).first();
    await show.click();
    await expect(page.getByText(/^Board before #19 with local legal candidates, showing Naked Single\./)).toBeVisible();
    await expect(logical.getByRole('button', { name: 'Hide' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Back to the recorded board' }).click();
    await expect(page.getByText(/^Board before #19/)).toHaveCount(0);

    await page.getByRole('switch', { name: 'Uncertainty overlay' }).click();
    await expect(page.getByTestId('overlay-totals')).toContainText('U is not reported');
    await expect(page.getByRole('gridcell', { name: /bits/ }).first()).toBeVisible();
  });

  test('reports a session that is not stored', async ({ page }) => {
    await page.goto('/review/?session=s-0000000000000000');
    await expect(page.getByText('Session not found')).toBeVisible({ timeout: 15_000 });
  });
});
