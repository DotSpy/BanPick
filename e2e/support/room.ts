import type { Locator, Page } from '@playwright/test';
import { roomFor } from './builder';
import type { PresetKey } from './presets';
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

/** Timer and timeout waits: a 2 s timer plus the time any browser needs to commit it. */
export const AUTO = { timeout: 6000 };

export const finished = (page: Page): Locator => page.locator('.turn.finished');

export const results = (page: Page, team: 'A' | 'B'): Locator => page.locator(`.result-team.team-${team}`);

export const titles = (buttons: Locator) => buttons.evaluateAll((els) => els.map((e) => e.getAttribute('title')));

/** A saved `key` preset with Sam watching and Alice (Team A) and Bob in the draft. */
export async function draftRoom(page: Page, player: () => Promise<Page>, key: PresetKey) {
  const url = await roomFor(page, key);
  const [alice, bob, sam] = await Promise.all([player(), player(), player()]);
  await watch(sam, url);
  await startDraft(alice, bob, url);
  return { url, alice, bob, sam, all: [alice, bob, sam] };
}

export const proposeButtons = (page: Page): Locator => page.getByRole('button', { name: /Flip a coin|Ask for a coin flip/ });

export const flipResult = (page: Page): Locator => page.locator('.flip-result');

/** Alice proposes, Bob accepts; returns who won, read from the page since the flip is random. */
export async function flip(alice: Page, bob: Page) {
  await proposeButtons(alice).click();
  await bob.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect(flipResult(alice)).toHaveText(/^🪙 (Alice|Bob) won the flip$/);
  const winnerName = (await flipResult(alice).textContent())!.match(/🪙 (\w+) won/)![1];
  const winner = winnerName === 'Alice' ? alice : bob;
  return { winnerName, loserName: winner === alice ? 'Bob' : 'Alice', winner, loser: winner === alice ? bob : alice };
}
