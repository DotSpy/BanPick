import { expect, test } from './support/test';

test('gravity freezes the page and Normal puts it back', async ({ page }) => {
  await page.goto('/');
  const first = page.locator('#app button').first();
  await expect(first).toBeVisible();
  const before = (await first.boundingBox())!;
  const settings = page.getByRole('button', { name: 'Settings' }).or(page.locator('.settings-toggle'));

  await settings.click();
  await page.getByRole('button', { name: 'Gravity', exact: true }).click();

  await expect(page.locator('#app')).toHaveAttribute('inert', '');
  await expect.poll(async () => (await first.boundingBox())!.y, { timeout: 3000 }).toBeGreaterThan(before.y + 20);

  await settings.click();
  await expect(page.locator('.settings')).not.toHaveAttribute('open', '');
  await settings.click();
  await page.getByRole('button', { name: 'Normal', exact: true }).click();

  await expect(page.locator('#app')).not.toHaveAttribute('inert', '');
  const after = (await first.boundingBox())!;
  expect([Math.abs(after.x - before.x) <= 1, Math.abs(after.y - before.y) <= 1]).toEqual([true, true]);
});
