import { type Page, expect, test } from '@playwright/test';
import { storedEvents } from './helpers';

const readOnlyBanner = (p: Page) => p.getByText('This game is open in another tab');

test('only one tab writes to a session; ownership moves on request', async ({ context }) => {
  const a = await context.newPage();
  await a.goto('/play/');
  const gridA = a.getByRole('grid', { name: /Sudoku board/ });
  await expect(gridA).toBeVisible({ timeout: 15_000 });
  await gridA.getByRole('gridcell', { name: /, empty$/ }).first().click();
  await a.keyboard.press('n');
  await a.keyboard.press('4');

  const b = await context.newPage();
  await b.goto('/play/');
  await expect(readOnlyBanner(b)).toBeVisible({ timeout: 15_000 });
  await expect(readOnlyBanner(a)).toHaveCount(0);
  const before = await storedEvents(b);

  // A hidden read-only tab records nothing.
  await b.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await b.waitForTimeout(300);
  expect((await storedEvents(b)).events.length).toBe(before.events.length);
  await b.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });

  // A setting changed in the read-only tab is recorded once, by the owner.
  await b.getByRole('button', { name: 'Settings' }).click();
  await b.getByRole('switch', { name: 'Automatic candidates' }).click();
  await b.keyboard.press('Escape');
  await expect.poll(async () => (await storedEvents(b)).events.filter((e) => e.kind === 'setting_changed').length).toBe(1);

  // Take over: B becomes the writer, A becomes read-only.
  await b.getByRole('button', { name: 'Continue here' }).click();
  await expect(readOnlyBanner(b)).toHaveCount(0, { timeout: 10_000 });
  await expect(readOnlyBanner(a)).toBeVisible();
  const gridB = b.getByRole('grid', { name: /Sudoku board/ });
  const resume = b.getByRole('button', { name: 'Resume' });
  if (await resume.isVisible()) await resume.click();
  await gridB.getByRole('gridcell', { name: /, empty$/ }).nth(3).click();
  await b.keyboard.press('n');
  await b.keyboard.press('7');

  // Every session's events are contiguous from 0 to lastSeq (no overwritten or skipped seq).
  await expect
    .poll(async () => {
      const { events, lastSeq } = await storedEvents(b);
      return Object.entries(lastSeq).every(([id, last]) => {
        const seqs = events.filter((e) => e.sessionId === id).map((e) => e.seq).sort((x, y) => x - y);
        return seqs.length === last + 1 && seqs.every((s, i) => s === i);
      });
    })
    .toBe(true);

  // A follows B's saves and the session still replays after reload.
  await expect(a.getByRole('gridcell', { name: /notes 7$/ })).toBeVisible({ timeout: 10_000 });
  await b.reload();
  await expect(b.getByRole('gridcell', { name: /notes 7$/ })).toBeVisible({ timeout: 15_000 });
});
