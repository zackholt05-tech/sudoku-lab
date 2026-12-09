import { expect, test } from '@playwright/test';
import { importFixtureHistory, storedEvents } from './helpers';

const HARD = 's-000000000000000e';

test.describe('Information', () => {
  test('empty board reference values, inspector and graph counts', async ({ page }) => {
    await page.goto('/information/?source=fixture&fixture=empty');
    const metrics = page.getByTestId('info-metrics');
    await expect(metrics).toContainText('729', { timeout: 15_000 });
    await expect(metrics).toContainText('256.76');
    await expect(metrics).toContainText('Valid');

    const board = page.getByRole('grid', { name: /Uncertainty layer/ });
    await board.getByRole('gridcell', { name: /^R5C5, 9 candidates, 3\.17 bits/ }).click();
    const inspector = page.getByRole('region', { name: 'Selected cell' });
    await expect(inspector).toContainText('R5C5, 9 candidates, 3.17 bits');
    await expect(inspector).toContainText('h = log₂ k = log₂ 9 = 3.170 bits');

    await expect(page.getByTestId('graph-counts')).toContainText('81 nodes · 810 unique edges (324 row, 324 column, 324 box relations; 162 pairs share two relations)');
    await expect(page.getByTestId('graph-counts')).toContainText('20 neighbours per cell');
  });

  test('withholds U for a contradiction and reports the duplicate', async ({ page }) => {
    await page.goto('/information/?source=fixture&fixture=contradiction');
    const metrics = page.getByTestId('info-metrics');
    await expect(metrics).toContainText('Contradiction', { timeout: 15_000 });
    await expect(metrics).toContainText('not interpreted for this state');
    await expect(page.getByTestId('units-withheld')).toContainText('U per unit is not reported for this state');
    await expect(page.getByRole('region', { name: 'Units' })).not.toContainText(/U [\d.]+ bits/);
  });

  test('opens a stored session from Review, follows events and exports, without writing storage', async ({ page }) => {
    await importFixtureHistory(page, '/review/');
    await page.goto(`/review/?session=${HARD}&event=19`);
    await expect(page.getByText('#19 · Placed a digit')).toBeVisible({ timeout: 15_000 });
    const before = await storedEvents(page);

    await page.getByRole('link', { name: 'Open in Information' }).click();
    await expect(page).toHaveURL(new RegExp(`/information/\\?source=session&session=${HARD}&event=19$`));
    const metrics = page.getByTestId('info-metrics');
    await expect(metrics).toContainText('Contradiction', { timeout: 15_000 });
    await expect(page.getByTestId('timeline-status')).toContainText('#19 Placed a digit at R1C4');

    await page.getByRole('button', { name: 'Next step' }).click();
    await expect(page).toHaveURL(/event=20$/);
    await expect(page.getByTestId('timeline-status')).toContainText('#20');
    await expect(page.getByRole('link', { name: 'Back to the replay' })).toHaveAttribute('href', `/review/?session=${HARD}&event=20`);

    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Cells (CSV)' }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^sudoku-lab-information-session-\d+-cells\.csv$/);

    await page.getByRole('radio', { name: 'Logical solve' }).click();
    await expect(page.getByText(/^Canonical logical solve from the board at #20/)).toBeVisible({ timeout: 15_000 });

    const after = await storedEvents(page);
    expect(after.events.length).toBe(before.events.length);
    expect(after.lastSeq).toEqual(before.lastSeq);
  });

  test('reading the current game leaves Play untouched', async ({ context }) => {
    const play = await context.newPage();
    await play.goto('/play/');
    const grid = play.getByRole('grid', { name: /Sudoku board/ });
    await expect(grid).toBeVisible({ timeout: 15_000 });
    await grid.getByRole('gridcell', { name: /, empty$/ }).first().click();
    await play.keyboard.press('n');
    await play.keyboard.press('4');
    await expect.poll(async () => (await storedEvents(play)).events.some((e) => e.kind === 'note_toggle')).toBe(true);
    const before = await storedEvents(play);

    const info = await context.newPage();
    await info.goto('/information/?source=current');
    await expect(info.getByText('Current game · last saved state')).toBeVisible({ timeout: 15_000 });
    await expect(info.getByTestId('info-metrics')).toContainText('Valid');

    await play.bringToFront();
    await expect(play.getByText('This game is open in another tab')).toHaveCount(0);
    const after = await storedEvents(play);
    expect(after.events.length).toBe(before.events.length);
    expect(after.lastSeq).toEqual(before.lastSeq);
  });
});
