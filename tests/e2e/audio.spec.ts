import { expect, test } from '@playwright/test';

// Real audio output is only reliable in Chromium's headless mode.
test.skip(({ browserName }) => browserName !== 'chromium', 'Chromium only');

test('music and input sounds are opt-in, start from a gesture, and switch tracks cleanly', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text());
  });
  await page.addInitScript(() => {
    const Native = window.AudioContext;
    const made: AudioContext[] = [];
    (window as unknown as { __contexts: AudioContext[] }).__contexts = made;
    window.AudioContext = class extends Native {
      constructor(opts?: AudioContextOptions) {
        super(opts);
        made.push(this);
      }
    };
  });
  const contexts = () => page.evaluate(() => (window as unknown as { __contexts: AudioContext[] }).__contexts.map((c) => c.state));

  await page.goto('/play/');
  await expect(page.getByRole('grid', { name: /Sudoku board/ })).toBeVisible({ timeout: 15_000 });
  // Silent by default: Tone is not even loaded.
  expect(await contexts()).toEqual([]);

  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('switch', { name: 'Music' }).click();
  await expect.poll(contexts, { timeout: 10_000 }).toContain('running');

  const track = page.getByRole('radiogroup', { name: 'Music track' });
  for (const name of ['Copper', 'Lattice', 'Graphite']) {
    await track.getByRole('radio', { name: new RegExp(name) }).click();
    await page.waitForTimeout(400);
  }
  await page.getByRole('switch', { name: 'Input sounds' }).click();
  await page.keyboard.press('Escape');
  const empty = page.getByRole('gridcell', { name: /, empty$/ }).first();
  await empty.click();
  await page.keyboard.press('5');
  await page.waitForTimeout(300);

  expect(await contexts()).toContain('running');
  expect(errors).toEqual([]);
});
