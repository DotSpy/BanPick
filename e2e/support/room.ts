import type { Locator, Page } from '@playwright/test';
import { expect } from './test';

export async function join(page: Page, url: string, name: string): Promise<void> {
  await page.goto(url);
  await page.getByRole('textbox', { name: 'Your name' }).fill(name);
  await page.getByRole('button', { name: 'Join as captain' }).click();
  await expect(page.getByRole('heading', { name: `${name} (you)` })).toBeVisible();
}

export async function watch(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await page.getByRole('button', { name: 'Watch' }).click();
  await expect(page.getByText('You are watching')).toBeVisible();
}

export async function pickSide(page: Page, team: 'A' | 'B'): Promise<void> {
  await page.getByRole('button', { name: `I'll play Team ${team}` }).click();
}

export async function ready(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Ready', exact: true }).click();
}

export const turn = (page: Page): Locator => page.locator('.turn [role=status]');

export const tile = (page: Page, name: string): Locator => page.locator(`.items button[title="${name}"]`);

export async function act(page: Page, name: string): Promise<void> {
  await tile(page, name).click();
  await page.getByRole('button', { name: `Confirm ${name}` }).click();
}

export async function history(page: Page): Promise<Locator> {
  const log = page.locator('details.log');
  if ((await log.getAttribute('open')) === null) await log.locator('summary').click();
  return page.locator('.history li');
}

export async function startDraft(a: Page, b: Page, url: string, names = { a: 'Alice', b: 'Bob' }): Promise<void> {
  await join(a, url, names.a);
  await join(b, url, names.b);
  await pickSide(a, 'A');
  await ready(a);
  await ready(b);
  await expect(turn(a)).toBeVisible();
}
