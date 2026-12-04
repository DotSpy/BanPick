import type { Page } from '@playwright/test';
import { expect, test } from './support/test';

const TABS = ['Quick Start', 'Preset builder', 'Build with AI'];

const preview = (page: Page) => page.locator('.preset-preview');
const card = (page: Page, name: string | RegExp) => page.getByRole('radio', { name });

test('tabs switch and mark the active one', async ({ page }) => {
  await page.goto('/');
  const panels = page.getByRole('tabpanel', { includeHidden: true });
  await expect(panels).toHaveCount(3);
  for (const [i, name] of TABS.entries()) {
    await page.getByRole('tab', { name }).click();
    for (const [j, other] of TABS.entries()) {
      await expect(page.getByRole('tab', { name: other })).toHaveAttribute('aria-selected', String(i === j));
      if (i === j) await expect(panels.nth(j)).toBeVisible();
      else await expect(panels.nth(j)).toBeHidden();
    }
  }
});

test('selecting a preset card updates the preview', async ({ page }) => {
  await page.goto('/');
  const totals = preview(page).locator('.preview-totals');
  const before = await totals.innerText();
  await expect(preview(page).getByRole('heading', { level: 3 })).toHaveText('MOBA draft');

  await card(page, /Captains Mode/).check();
  await expect(preview(page).getByRole('heading', { level: 3 })).toHaveText('Captains Mode');
  await expect(totals).not.toHaveText(before);
  await expect(totals).toContainText('Team A:');
});

test('on a phone the preview follows the list and is visible after selection', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await card(page, /Captains Mode/).check();
  await expect(preview(page).getByRole('heading', { level: 3 })).toHaveText('Captains Mode');
  await expect(preview(page).getByRole('heading', { level: 3 })).toBeInViewport();
  const order = await page.evaluate(() => {
    const list = document.querySelector('.launcher-list')!.getBoundingClientRect();
    const preview = document.querySelector('.preset-preview')!.getBoundingClientRect();
    return preview.top >= list.bottom;
  });
  expect(order).toBe(true);
});

test('Create room from a built-in lands in the lobby', async ({ page }) => {
  await page.goto('/');
  await card(page, /Captains Mode/).check();
  await page.getByRole('button', { name: 'Start draft' }).click();
  await expect(page).toHaveURL(/#room\/[^/]+\/builtin-captains-mode$/);
  await expect(page.getByRole('button', { name: 'Join as captain' }).first()).toBeVisible();
});

test('Edit copy opens the builder with that preset', async ({ page }) => {
  await page.goto('/');
  await card(page, /Captains Mode/).check();
  await page.getByRole('button', { name: 'Edit copy' }).click();
  await expect(page.getByRole('tab', { name: 'Preset builder' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('textbox', { name: 'Preset name' })).toHaveValue('Captains Mode');
});

test('recently used keeps the last three and survives reload', async ({ page }) => {
  await page.goto('/');
  const radios = page.getByRole('radio');
  const titles: string[] = [];
  for (let i = 0; i < 4; i++) {
    await page.goto('/');
    await radios.nth(i).check();
    titles.push((await preview(page).getByRole('heading', { level: 3 }).innerText()).trim());
    await page.getByRole('button', { name: 'Start draft' }).click();
    await expect(page).toHaveURL(/#room\//);
    await expect(page.getByRole('button', { name: 'Join as captain' }).first()).toBeVisible();
  }
  await page.goto('/');

  const chips = page.locator('.recent').getByRole('button');
  await expect(page.getByRole('heading', { name: 'Recently used' })).toBeVisible();
  await expect(chips).toHaveCount(3);
  await expect(chips).toHaveText([titles[3], titles[2], titles[1]]);

  await chips.nth(2).click();
  await expect(card(page, new RegExp(titles[1]))).toBeChecked();
  await expect(preview(page).getByRole('heading', { level: 3 })).toHaveText(titles[1]);
});

test('width and theme persist and apply before first paint', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Settings', { exact: true }).click();
  await page.getByRole('combobox', { name: 'Page width' }).selectOption('compact');
  await page.getByRole('button', { name: 'Dark mode' }).click();

  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-theme', 'light');
  await expect(html).toHaveAttribute('data-width', 'compact');

  await page.route(/\/src\/main\.ts/, (route) => route.abort());
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Start a draft' })).toHaveCount(0);
  await expect(html).toHaveAttribute('data-theme', 'light');
  await expect(html).toHaveAttribute('data-width', 'compact');
});

test('bad routes show the error box with a back link', async ({ page }) => {
  const cases: [string, string | RegExp][] = [
    ['/#room/abc', 'This room link is incomplete.'],
    ['/#preset/', 'This preset link is incomplete.'],
    ['/#room/r1/builtin-nope', /Could not load preset/],
    ['/#preset/doesnotexist', /Could not load preset/],
    ['/#zzz', 'This preset link is damaged.'],
  ];
  for (const [url, message] of cases) {
    await page.goto('/');
    await page.goto(url);
    await expect(page.getByRole('alert')).toContainText(message);
    await page.getByRole('link', { name: 'Back to the builder' }).click();
    await expect(page.getByRole('heading', { name: 'Start a draft' })).toBeVisible();
    await expect(page).not.toHaveURL(/#/);
  }
});
