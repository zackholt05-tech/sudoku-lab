import { expect, test } from '@playwright/test';

test.describe('Landing', () => {
  test('replays a real solve and links into the workstation', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Every move');
    // The hero solves in the browser, then replays the recorded trace.
    await expect(page.getByText(/^Event [\d,]+ of [\d,]+$|^Solved$/)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('slider', { name: 'Replay position' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Start playing' }).first()).toHaveAttribute('href', '/play/');
    // The landing page has its own chrome, not the module rail.
    await expect(page.getByRole('navigation', { name: 'Modules' }).getByRole('link', { name: 'Neural' })).toHaveCount(0);
  });

  test('switches theme', async ({ page }) => {
    await page.goto('/');
    const html = page.locator('html');
    const before = await html.getAttribute('data-theme');
    await page.getByRole('button', { name: /Switch to (light|dark) theme/ }).click();
    await expect(html).not.toHaveAttribute('data-theme', before ?? '');
  });

  test('theme toggle turns half a revolution between themes', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    const ring = page.locator('header .tgl .ring');
    const halves = page.locator('header .tgl .halves');
    // matrix(-1, ~0, ~0, -1, 0, 0) is a 180° turn either way; anything else would leave the seam on the wrong side.
    await expect(ring).toHaveCSS('transform', /^matrix\(-1, /);
    await expect(halves).toHaveCSS('transform', /^matrix\(-1, /);
    await page.getByRole('button', { name: 'Switch to light theme' }).click();
    await expect(ring).toHaveCSS('transform', 'none');
    await expect(halves).toHaveCSS('transform', 'none');
  });

  test('pauses the replay and scrubs it', async ({ page }) => {
    await page.goto('/');
    const pause = page.getByRole('button', { name: 'Pause the replay' });
    await expect(pause).toBeVisible({ timeout: 15_000 });
    await pause.click();
    const slider = page.getByRole('slider', { name: 'Replay position' });
    await slider.fill('0');
    await expect(page.getByText('Event 0 of', { exact: false })).toBeVisible();
  });
});
