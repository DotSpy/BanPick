import { expect, test } from '@playwright/test';

test('app loads the launcher', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Start a draft' })).toBeVisible();
});
