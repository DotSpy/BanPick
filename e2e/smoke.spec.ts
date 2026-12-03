import { validatePreset } from '../src/schema';
import { roomFor } from './support/builder';
import { presets } from './support/presets';
import { act, history, startDraft, turn } from './support/room';
import { expect, test } from './support/test';

test('app loads the launcher', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Start a draft' })).toBeVisible();
});

test('helpers: a saved preset opens a room where two captains start', async ({ page, player }) => {
  for (const [key, preset] of Object.entries(presets)) {
    const result = validatePreset(preset);
    expect(result.ok, `${key}: ${result.ok ? '' : JSON.stringify(result.errors)}`).toBe(true);
  }
  const url = await roomFor(page, 'basic');
  await startDraft(page, await player(), url);
  await expect(turn(page)).toContainText('Alice');
  await expect(turn(page)).toContainText('to ban heroes');
  await act(page, 'H 1');
  await expect(await history(page)).toHaveCount(1);
});
