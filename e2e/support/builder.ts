import type { Page } from '@playwright/test';
import type { Preset } from '../../src/model';
import { expect } from './test';
import { presets, type PresetKey } from './presets';

export async function savePreset(page: Page, preset: Preset): Promise<{ presetId: string; roomUrl: string }> {
  await page.goto('/');
  await page.getByRole('tab', { name: 'Preset builder' }).click();
  await page.getByText('Preset JSON (advanced)').click();
  await page.getByRole('button', { name: 'Edit raw' }).click();
  await page.getByRole('textbox', { name: 'Preset JSON' }).fill(JSON.stringify(preset));
  await page.keyboard.press('Tab');
  await expect(page.getByRole('textbox', { name: 'Preset name' })).toHaveValue(preset.name);
  await page.getByRole('button', { name: 'Start draft', exact: true }).click();
  await expect(page).toHaveURL(/#room\/[^/]+\/[^/]+$/);
  const presetId = new URL(page.url()).hash.split('/').pop()!;
  // Start draft opened a room of its own; callers get a fresh one
  return { presetId, roomUrl: roomUrl(presetId) };
}

export function roomUrl(presetRef: string): string {
  return `/#room/${crypto.randomUUID().slice(0, 8)}/${presetRef}`;
}

export async function roomFor(page: Page, key: PresetKey): Promise<string> {
  const { presetId } = await savePreset(page, presets[key]);
  return roomUrl(presetId);
}
