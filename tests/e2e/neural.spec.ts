import { expect, test } from '@playwright/test';

test('the Neural Lab menu entry leads to its holding page', async ({ page, isMobile }) => {
  await page.goto('/play/');
  await page.getByRole('navigation', { name: 'Modules' }).getByRole('link', { name: 'Neural' }).click();
  await expect(page).toHaveURL(/\/neural-lab\/$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Neural Lab');
  await expect(page.getByText('In training', { exact: true })).toBeVisible();
  if (!isMobile) await expect(page.getByRole('navigation', { name: 'Modules' }).getByRole('link', { name: 'Neural' })).toHaveAttribute('aria-current', 'page');
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Neural Lab');
});
