import { expect, test } from '@playwright/test';

test.describe('About', () => {
  test('loads directly and on refresh, with the creator and four contact links', async ({ page }) => {
    await page.goto('/about/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Behind the Lab');
    await expect(page.getByText('Zackary Holt', { exact: true })).toBeVisible();
    const portrait = page.getByRole('img', { name: /^Zackary Holt on a backyard deck/ });
    await expect(portrait).toBeVisible();
    await expect.poll(() => portrait.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
    for (const h of ['About the Creator', 'A Lifelong Fascination with Sudoku', 'The Motivation Behind Sudoku Lab', 'Connect'])
      await expect(page.getByRole('heading', { level: 2, name: h })).toBeVisible();

    const links: [RegExp, string][] = [
      [/^GitHub/, 'https://github.com/zackholt05-tech'],
      [/^Personal Website/, 'https://zackaryholt.vercel.app'],
      [/^Email/, 'mailto:zackholt05@gmail.com'],
      [/^LinkedIn/, 'https://www.linkedin.com/in/zackary-holt/'],
    ];
    for (const [name, href] of links) await expect(page.getByRole('link', { name })).toHaveAttribute('href', href);
    await expect(page.getByRole('link', { name: /^GitHub/ })).toHaveAttribute('target', '_blank');

    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Behind the Lab');
  });

  test('is reachable from the landing footer and from the workstation navigation', async ({ page, isMobile }) => {
    await page.goto('/');
    await page.getByRole('contentinfo').getByRole('link', { name: 'About' }).click();
    await expect(page).toHaveURL(/\/about\/$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Behind the Lab');

    await page.goto('/play/');
    if (isMobile) await page.getByRole('banner').getByRole('link', { name: 'About' }).click();
    else await page.getByRole('navigation', { name: 'Modules' }).getByRole('link', { name: 'About' }).click();
    await expect(page).toHaveURL(/\/about\/$/);
    await expect(page.getByRole('link', { name: 'About', exact: true }).first()).toHaveAttribute('aria-current', 'page');
  });
});
