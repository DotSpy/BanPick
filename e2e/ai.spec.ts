import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { validatePreset } from '../src/schema';
import { presets } from './support/presets';
import { expect, test } from './support/test';

const jsonBox = (page: Page) => page.getByRole('textbox', { name: 'Paste preset JSON to validate' });
const errors = (page: Page) => page.locator('ul.errors li');
const validate = (page: Page) => page.getByRole('button', { name: 'Validate & preview' });

async function openAi(page: Page) {
  await page.goto('/');
  await page.getByRole('tab', { name: 'Build with AI' }).click();
  await expect(jsonBox(page)).toBeVisible();
}

test('copy brief and view brief', async ({ page }) => {
  await openAi(page);
  const copy = page.getByRole('button', { name: 'Copy AI brief' });
  await copy.click();
  await expect(page.getByRole('button', { name: 'Copied ✓' })).toBeVisible();

  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied.length).toBeGreaterThan(0);
  await page.getByText('View brief', { exact: true }).click();
  // Windows clipboard returns CRLF
  const norm = (s: string) => s.replace(/\r\n/g, '\n');
  expect(norm((await page.locator('.brief-text').textContent())!)).toBe(norm(copied));

  await page.getByRole('group', { name: 'Brief for' }).getByRole('button', { name: 'WARNO' }).click();
  await expect(page.locator('.brief-source')).toHaveText(/bundled with BanPick; the live list on GitHub could not be loaded\./);
  await expect(page.getByRole('button', { name: 'Copy AI brief' })).toBeEnabled();
});

test('download JSON example', async ({ page }) => {
  await openAi(page);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Download JSON example' }).click()]);
  expect(download.suggestedFilename()).toBe('preset-example.json');
  const data = JSON.parse(await readFile((await download.path())!, 'utf8'));
  expect(validatePreset(data).ok).toBe(true);
});

test('valid JSON shows the summary and opens in the builder', async ({ page }) => {
  await openAi(page);
  await jsonBox(page).fill(JSON.stringify(presets.basic));
  await validate(page).click();
  await expect(page.getByText('✓ Valid — 2 teams, 4 steps', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Open in builder' }).click();
  await expect(page.getByRole('tab', { name: 'Preset builder' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('textbox', { name: 'Preset name' })).toHaveValue('E2E basic');
});

test('invalid JSON lists errors with paths and line numbers', async ({ page }) => {
  await openAi(page);
  const bad = { ...presets.basic, steps: [{ ...presets.basic.steps[0], count: 0 }, ...presets.basic.steps.slice(1)] };
  await jsonBox(page).fill(JSON.stringify(bad, null, 2));
  await validate(page).click();
  await expect(errors(page).filter({ hasText: 'steps[0].count' }).first()).toHaveText(/^steps\[0\]\.count, line \d+: /);
});

test('malformed JSON shows a parse error with a line number', async ({ page }) => {
  await openAi(page);
  await jsonBox(page).fill('{\n  "name": "x"\n  "steps": []\n}');
  await validate(page).click();
  await expect(errors(page).first()).toHaveText(/line 3\b/);
});

test('upload and drop a .json file', async ({ page }) => {
  await openAi(page);
  const text = JSON.stringify(presets.basic);
  await page.getByLabel('Upload .json').setInputFiles({ name: 'preset.json', mimeType: 'application/json', buffer: Buffer.from(text) });
  await expect(jsonBox(page)).toHaveValue(text);

  await jsonBox(page).fill('');
  const dropped = JSON.stringify(presets.random);
  const transfer = await page.evaluateHandle((content) => {
    const dt = new DataTransfer();
    dt.items.add(new File([content], 'dropped.json', { type: 'application/json' }));
    return dt;
  }, dropped);
  await jsonBox(page).dispatchEvent('drop', { dataTransfer: transfer });
  await expect(jsonBox(page)).toHaveValue(dropped);
});

test('chat links exist', async ({ page }) => {
  await openAi(page);
  for (const name of ['ChatGPT', 'Claude', 'Gemini', 'DeepSeek']) {
    const link = page.getByRole('link', { name, exact: true });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute('target', '_blank');
  }
});
