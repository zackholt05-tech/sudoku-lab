import { readFile } from 'node:fs/promises';
import { type Page, expect, test } from '@playwright/test';
import { importFixtureHistory, storedEvents } from './helpers';

const HARD = 's-000000000000000e';
/**
 * Valid givens with no solution that naive search cannot see: R9C9 has no legal digit (row 9 holds
 * 1–8, column 9 holds 9), but row-major search only reaches it after filling the 72 empty cells above,
 * so it backtracks for hours. Propagating solvers prove it unsatisfiable at once.
 */
const HIDDEN_DEAD_END = '000000009' + '0'.repeat(63) + '123456780';

async function oneNaiveRun(page: Page) {
  await page.goto(`/laboratory/?source=import&p=${HIDDEN_DEAD_END}`);
  await expect(page.getByText('Pasted puzzle')).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Remove run 2' }).click();
  await page.getByRole('group', { name: 'Run 1' }).getByLabel('Algorithm').selectOption('naive');
  // Generous budgets so the run is still going when the test stops it.
  await page.getByLabel('Time budget (ms)').fill('600000');
  await page.getByLabel('Step budget').fill('1000000000');
  await page.getByRole('button', { name: 'Run experiment' }).click();
  await expect(page.getByRole('list', { name: 'Run status' })).toContainText('running', { timeout: 10_000 });
}

test.describe('Laboratory', () => {
  test('compares two solvers, steps through the trace and exports it', async ({ page }) => {
    await page.goto('/laboratory/?source=golden&id=rated-hard');
    await expect(page.getByText('Suite · Hard')).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Run 2 runs' }).click();

    const comparison = page.getByRole('region', { name: 'Comparison' });
    await expect(comparison).toBeVisible({ timeout: 20_000 });
    const outcome = comparison.getByRole('row', { name: /^Outcome/ });
    await expect(outcome).toHaveText(/Outcome\s*Solved\s*Solved/);
    // Search nodes are a CSP measure; Dancing Links has row selections instead.
    await expect(comparison.getByRole('row', { name: /^Search nodes/ })).toContainText('N/A');
    await expect(comparison.getByRole('row', { name: /^Row selections/ })).toContainText('N/A');
    await expect(comparison).toContainText('not a benchmark');

    const controls = page.getByRole('region', { name: 'Playback controls' });
    await controls.getByRole('button', { name: 'Step forward one event' }).click();
    await expect(controls.getByRole('slider', { name: 'Playback position' })).toHaveAttribute('aria-valuetext', /^Event 1 of [\d,]+ in run 1$/);
    await controls.getByRole('button', { name: /Next/ }).click();
    const details = page.getByRole('region', { name: 'Details of run 1' });
    await expect(details.getByRole('list', { name: 'Events around the current step' })).toContainText(/has no digit left|repeats/);

    await details.getByRole('radio', { name: 'Search tree' }).click();
    await expect(details.getByRole('img', { name: 'Search tree of run 1' })).toBeVisible();

    const download = page.waitForEvent('download');
    await details.getByRole('button', { name: 'Trace (CSV)' }).click();
    const csv = await readFile((await (await download).path())!, 'utf8');
    expect(csv.split('\r\n')[0]).toBe('index,kind,depth,cell,value,aux1,aux2,description');
    expect(csv).toContain('Place ');
  });

  test('jumps through a logic run and marks the evidence of each deduction on the board', async ({ page }) => {
    await page.goto('/laboratory/?source=golden&id=rated-hard');
    await expect(page.getByText('Suite · Hard')).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Remove run 2' }).click();
    await page.getByRole('group', { name: 'Run 1' }).getByLabel('Algorithm').selectOption('logic');
    await page.getByRole('button', { name: 'Run experiment' }).click();
    const controls = page.getByRole('region', { name: 'Playback controls' });
    await expect(controls.getByLabel('Jump to')).toHaveValue('deductions', { timeout: 20_000 });
    await controls.getByRole('button', { name: /Next/ }).click();
    const board = page.getByRole('grid', { name: /^Run 1 board/ });
    await expect(board.getByRole('gridcell', { name: /, (evidence|places \d)/ }).first()).toBeAttached();
    await expect(page.getByText('Shaded: the evidence.')).toBeVisible();
  });

  test('stop ends a long run promptly and keeps its partial trace', async ({ page }) => {
    await oneNaiveRun(page);
    await page.waitForTimeout(400);
    const t0 = Date.now();
    await page.getByRole('button', { name: /^Stop/ }).click();
    const comparison = page.getByRole('region', { name: 'Comparison' });
    await expect(comparison.getByRole('row', { name: /^Outcome/ })).toContainText('Stopped', { timeout: 5_000 });
    expect(Date.now() - t0).toBeLessThan(3_000);
    await expect(page.getByRole('region', { name: 'Playback controls' })).toBeVisible();
    await expect(page.getByText(/Stopped on request\. The trace up to the stop is kept/).first()).toBeVisible();
  });

  test('cancel discards a long run promptly', async ({ page }) => {
    await oneNaiveRun(page);
    await page.waitForTimeout(400);
    const t0 = Date.now();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByText('Cancelled. Nothing from this experiment was kept.')).toBeVisible({ timeout: 5_000 });
    expect(Date.now() - t0).toBeLessThan(3_000);
    await expect(page.getByRole('region', { name: 'Comparison' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Run experiment' })).toBeEnabled();
  });

  test('benchmarks a small suite and exports raw records', async ({ page }) => {
    await page.goto('/laboratory/?source=golden&id=rated-easy&tab=benchmark');
    const puzzles = page.getByRole('region', { name: 'Puzzles' });
    for (const name of ['Medium', 'Hard', 'Expert', 'Requires search', 'Minimal']) await puzzles.getByRole('checkbox', { name: new RegExp(`^${name} ·`) }).uncheck();
    const run = page.getByRole('region', { name: 'Run' });
    await run.getByLabel('Warm-up rounds').fill('1');
    await run.getByLabel('Measured repeats').fill('3');
    await run.getByLabel('Runs per measurement').fill('5');
    await expect(run).toContainText('1 puzzle × 2 configurations × 4 rounds = 8 measurements of 5 runs each');
    await run.getByRole('button', { name: 'Run benchmark' }).click();

    const summary = page.getByRole('region', { name: 'Summary' });
    await expect(summary.getByRole('table')).toBeVisible({ timeout: 30_000 });
    await expect(summary.getByRole('row')).toHaveCount(3);
    await expect(summary).toContainText('3 (100%)');
    const env = page.getByRole('region', { name: 'Environment and exports' });
    await expect(env).toContainText('5 runs per measurement');
    await expect(env).toContainText('TypeScript in a Web Worker');
    await expect(env).toContainText('suite golden-1');
    const counters = page.getByRole('region', { name: 'Search counters' });
    await expect(counters.getByRole('row', { name: /^Search nodes/ })).toContainText('N/A');
    await expect(counters.getByRole('row', { name: /^Row selections/ })).toContainText('N/A');

    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Raw records (CSV)' }).click();
    const csv = await readFile((await (await download).path())!, 'utf8');
    const lines = csv.trim().split('\n');
    expect(lines[0]).toMatch(/^sequence,round,warmup,batch,config_index,algorithm_id,algorithm_version,puzzle_id,puzzle_label,clues,rating,status,/);
    expect(lines).toHaveLength(1 + 8);
  });

  test('stopping a benchmark keeps the runs so far', async ({ page }) => {
    await page.goto('/laboratory/?tab=benchmark');
    const run = page.getByRole('region', { name: 'Run' });
    await run.getByLabel('Measured repeats').fill('200');
    await run.getByRole('button', { name: 'Run benchmark' }).click();
    await expect(run.getByRole('progressbar')).toBeVisible();
    await page.waitForTimeout(500);
    await run.getByRole('button', { name: /^Stop/ }).click();
    await expect(run.getByText(/^Stopped after \d+ of 2,?\d+ runs/)).toBeVisible({ timeout: 5_000 });
    await expect(page.getByRole('region', { name: 'Summary' })).toBeVisible();
  });

  test('opens a stored session from Review with the player entries marked, without writing storage', async ({ page }) => {
    await importFixtureHistory(page, '/review/');
    await page.goto(`/review/?session=${HARD}&event=5`);
    await expect(page.getByText(/^#5 ·/)).toBeVisible({ timeout: 15_000 });
    const before = await storedEvents(page);

    await page.getByRole('link', { name: 'Open in Laboratory' }).click();
    await expect(page).toHaveURL(new RegExp(`/laboratory/\\?source=session&session=${HARD}&event=5$`));
    const start = page.getByRole('region', { name: 'Start from' });
    await expect(start).toContainText(/\d+ player entr(y is|ies are) treated as fixed/, { timeout: 15_000 });
    await expect(start.getByRole('link', { name: 'Back to the replay' })).toHaveAttribute('href', `/review/?session=${HARD}&event=5`);

    await page.getByRole('button', { name: 'Run 2 runs' }).click();
    await expect(page.getByRole('region', { name: 'Comparison' })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('gridcell', { name: /player entry treated as fixed/ }).first()).toBeAttached();

    expect(await storedEvents(page)).toEqual(before);
  });
});
