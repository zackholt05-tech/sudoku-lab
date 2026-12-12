import { expect, test } from '@playwright/test';
import { startNewGame, storedEvents } from './helpers';

const SOLUTION = '534678912672195348198342567859761423426853791713924856961537284287419635345286179';
const NEAR_COMPLETE = '.' + SOLUTION.slice(1, 80) + '.';

test.describe('Play', () => {
  test('asks for a difficulty before starting, then generates that puzzle', async ({ page }) => {
    await page.goto('/play/');
    const chooser = page.getByRole('region', { name: 'Choose a puzzle' });
    await expect(chooser).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('grid', { name: /Sudoku board/ })).toHaveCount(0);
    expect((await storedEvents(page)).events).toEqual([]);

    await chooser.getByRole('radio', { name: 'Easy' }).click();
    await chooser.getByRole('button', { name: 'Generate Easy puzzle' }).click();
    await expect(page.getByRole('grid', { name: 'Sudoku board, Easy' })).toBeVisible({ timeout: 15_000 });

    // The choice is remembered for the next start screen.
    await page.getByRole('button', { name: 'New game' }).first().click();
    await expect(page.getByRole('dialog', { name: 'New game' }).getByRole('radio', { name: 'Easy' })).toHaveAttribute('aria-checked', 'true');
  });

  test('generates a puzzle, records moves, and resumes after reload', async ({ page }) => {
    const grid = await startNewGame(page);
    const empty = grid.getByRole('gridcell', { name: /, empty$/ }).first();
    const label = (await empty.getAttribute('aria-label'))!.split(',')[0];
    await empty.click();
    await page.keyboard.press('n');
    await page.keyboard.press('3');
    await page.keyboard.press('5');
    await expect(grid.getByRole('gridcell', { name: `${label}, notes 3 5` })).toBeVisible();
    // Writes are asynchronous: reload only once both note toggles are stored, as a reload a few
    // milliseconds after a keystroke can legitimately cut off that last write.
    await expect.poll(async () => (await storedEvents(page)).events.filter((e) => e.kind === 'note_toggle').length).toBeGreaterThanOrEqual(2);

    await page.reload();
    await expect(page.getByRole('grid', { name: /Sudoku board/ }).getByRole('gridcell', { name: `${label}, notes 3 5` })).toBeVisible({
      timeout: 15_000,
    });
  });

  test('Backspace and Delete clear a typed digit and notes', async ({ page }) => {
    const grid = await startNewGame(page);
    const empty = grid.getByRole('gridcell', { name: /, empty$/ }).first();
    const label = (await empty.getAttribute('aria-label'))!.split(',')[0];
    const cell = (state: string | RegExp) => grid.getByRole('gridcell', { name: typeof state === 'string' ? `${label}, ${state}` : state });
    await empty.click();

    await page.keyboard.press('7');
    await expect(cell(new RegExp(`^${label}, 7`))).toBeVisible();
    await page.keyboard.press('Backspace');
    await expect(cell('empty')).toBeVisible();

    await page.keyboard.press('6');
    await expect(cell(new RegExp(`^${label}, 6`))).toBeVisible();
    await page.keyboard.press('Delete');
    await expect(cell('empty')).toBeVisible();

    await page.keyboard.press('n');
    await page.keyboard.press('2');
    await expect(cell('notes 2')).toBeVisible();
    await page.keyboard.press('Backspace');
    await expect(cell('empty')).toBeVisible();
  });

  test('explains a hint before applying it', async ({ page }) => {
    await startNewGame(page);
    await page.getByRole('button', { name: /^Hint/ }).click();
    const panel = page.getByRole('region', { name: 'Hint' });
    const apply = panel.getByRole('button', { name: /^Place \d at R\dC\d$/ });
    await expect(apply).toBeVisible({ timeout: 15_000 });
    const [, digit, cell] = /^Place (\d) at (R\dC\d)$/.exec((await apply.textContent())!.trim())!;
    await apply.click();
    await expect(page.getByRole('gridcell', { name: new RegExp(`^${cell}, ${digit}`) })).toBeVisible();
    await expect(page.getByText('assisted', { exact: false }).first()).toBeVisible();
  });

  test('imports a puzzle from the start screen and completes it', async ({ page }) => {
    await page.goto('/play/');
    const dialog = page.getByRole('region', { name: 'Choose a puzzle' });
    await dialog.getByRole('radio', { name: 'Import' }).click();
    await dialog.getByRole('textbox').fill(NEAR_COMPLETE);
    await dialog.getByRole('button', { name: 'Check puzzle' }).click();
    await dialog.getByRole('button', { name: 'Play this puzzle' }).click();
    await expect(page.getByRole('gridcell', { name: 'R1C1, empty' })).toBeVisible({ timeout: 15_000 });

    await page.getByRole('gridcell', { name: 'R1C1, empty' }).click();
    await page.keyboard.press('5');
    await page.getByRole('gridcell', { name: 'R9C9, empty' }).click();
    await page.keyboard.press('9');
    const done = page.getByRole('region', { name: 'Puzzle complete' });
    await expect(done).toBeVisible();
    await expect(done.getByText('Mistakes')).toBeVisible();
    await expect(done.getByRole('link', { name: 'Review this game' })).toHaveAttribute('href', /\/review\/\?session=s-[0-9a-f]{16}$/);
  });
});
