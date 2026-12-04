import type { Page } from '@playwright/test';
import { roomFor } from './support/builder';
import { join, pickSide, watch } from './support/room';
import { expect, test } from './support/test';

const joinButton = (page: Page) => page.getByRole('button', { name: 'Join as captain' });
const nameField = (page: Page) => page.getByRole('textbox', { name: 'Your name' });
const seatCards = (page: Page) => page.locator('.seat-card');
const heading = (page: Page, text: string) => page.getByRole('heading', { name: text });

test('join needs a name; watch does not', async ({ page, player }) => {
  const url = await roomFor(page, 'basic');
  const visitor = await player();
  await visitor.goto(url);
  await expect(joinButton(visitor)).toBeDisabled();
  await nameField(visitor).fill('   ');
  await expect(joinButton(visitor)).toBeDisabled();
  await nameField(visitor).fill('Alice');
  await expect(joinButton(visitor)).toBeEnabled();

  const watcher = await player();
  await watch(watcher, url);
  await expect(watcher.getByText('You are watching')).toBeVisible();
});

test('two captains join; a third can only watch', async ({ page, player }) => {
  const url = await roomFor(page, 'basic');
  const alice = await player();
  const bob = await player();
  const carol = await player();
  await join(alice, url, 'Alice');
  await join(bob, url, 'Bob');

  await carol.goto(url);
  await expect(carol.getByText('2 captains joined ·')).toBeVisible();
  await expect(joinButton(carol)).toHaveCount(0);
  await carol.getByRole('button', { name: 'Watch' }).click();
  await expect(carol.getByText('You are watching')).toBeVisible();

  await expect(heading(alice, 'Alice (you)')).toBeVisible();
  await expect(heading(alice, 'Bob')).toBeVisible();
  await expect(seatCards(alice)).toHaveCount(0);
});

test('a watcher and a free captain slot', async ({ page, player }) => {
  const url = await roomFor(page, 'basic');
  const alice = await player();
  const carol = await player();
  await join(alice, url, 'Alice');
  await watch(carol, url);

  await expect(joinButton(carol)).toHaveCount(0);
  await expect(heading(alice, 'Carol')).toHaveCount(0);
  await carol.getByRole('button', { name: 'Join instead' }).click();
  await nameField(carol).fill('Carol');
  await joinButton(carol).click();
  await expect(heading(carol, 'Carol (you)')).toBeVisible();
  await expect(heading(alice, 'Carol')).toBeVisible();
});

test("reload keeps a captain's place", async ({ page, player, reopen }) => {
  const url = await roomFor(page, 'basic');
  const alice = await player();
  const bob = await player();
  await join(alice, url, 'Alice');

  const again = await reopen(alice);
  await expect(heading(again, 'Alice (you)')).toBeVisible();
  await expect(again.getByRole('button', { name: 'Leave' })).toBeVisible();
  await expect(joinButton(again)).toHaveCount(0);
  await expect(nameField(again)).toHaveValue('Alice');

  await join(bob, url, 'Bob');
  await pickSide(again, 'A');
  await expect(seatCards(again)).toHaveCount(2);
  const reloaded = await reopen(again);
  await expect(heading(reloaded, 'Team A')).toBeVisible();
  await expect(reloaded.locator('.seat-card.team-A')).toContainText('Alice');
  await expect(reloaded.getByRole('button', { name: 'Ready', exact: true })).toBeVisible();
  await expect(reloaded.getByRole('button', { name: 'Leave' })).toBeVisible();
  await expect(joinButton(reloaded)).toHaveCount(0);
});

test('leave before sides are settled frees the slot', async ({ page, player }) => {
  const url = await roomFor(page, 'basic');
  const alice = await player();
  const bob = await player();
  const carol = await player();
  await join(alice, url, 'Alice');
  await join(bob, url, 'Bob');
  await expect(heading(alice, 'Bob')).toBeVisible();

  await bob.getByRole('button', { name: 'Leave' }).click();
  await expect(heading(alice, 'Bob')).toHaveCount(0);
  await expect(heading(alice, 'Alice (you)')).toBeVisible();
  await expect(alice.locator('.captain-card')).toHaveCount(1);

  await join(carol, url, 'Carol');
  await expect(heading(alice, 'Carol')).toBeVisible();
  await expect(alice.locator('.captain-card')).toHaveCount(2);
});

test('leave after sides are settled: the remaining side stays, the next joiner takes the free seat, watchers stay watchers', async ({ page, player }) => {
  const url = await roomFor(page, 'basic');
  const alice = await player();
  const bob = await player();
  const dan = await player();
  const erin = await player();
  await join(alice, url, 'Alice');
  await join(bob, url, 'Bob');
  await pickSide(alice, 'A');
  await expect(seatCards(bob)).toHaveCount(2);
  await watch(dan, url);

  await bob.getByRole('button', { name: 'Leave' }).click();
  await expect(alice.locator('.seat-card.team-B')).toContainText('open');
  await expect(alice.locator('.seat-card.team-A')).toContainText('Alice');
  await expect(dan.getByText('You are watching')).toBeVisible();
  await expect(dan.getByRole('button', { name: /I'll play Team/ })).toHaveCount(0);
  await expect(alice.getByRole('button', { name: /I'll play Team/ })).toHaveCount(0);

  await erin.goto(url);
  await nameField(erin).fill('Erin');
  await joinButton(erin).click();
  await expect(erin.getByText('You are Captain B')).toBeVisible();
  await expect(erin.locator('.seat-card.team-B')).toContainText('Erin');
  await expect(alice.locator('.seat-card.team-B')).toContainText('Erin');
  await expect(dan.getByText('You are watching')).toBeVisible();
});

test('everyone gets the same room link; Copy link copies it', async ({ page, player }) => {
  const url = await roomFor(page, 'basic');
  const alice = await player();
  const spectator = await player();
  await join(alice, url, 'Alice');
  await watch(spectator, url);

  expect(spectator.url()).toBe(alice.url());
  for (const p of [alice, spectator]) {
    await expect(p.getByRole('textbox', { name: 'Room link' })).toHaveValue(p.url());
  }
  await alice.getByRole('button', { name: 'Copy link' }).click();
  await expect(alice.getByRole('button', { name: 'Copied ✓' })).toBeVisible();
  expect(await alice.evaluate(() => navigator.clipboard.readText())).toBe(alice.url());
});

test('the room links back to its preset and to a new room with it', async ({ page }) => {
  const url = await roomFor(page, 'basic');
  const presetRef = url.split('/').pop()!;
  await page.goto(url);

  await page.getByRole('link', { name: 'Edit preset' }).click();
  await expect(page).toHaveURL(new RegExp(`#preset/${presetRef}$`));
  await expect(page.getByRole('tab', { name: 'Preset builder' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('textbox', { name: 'Preset name' })).not.toHaveValue('');

  await page.goBack();
  await page.getByRole('link', { name: 'New room with this preset' }).click();
  await expect(page).toHaveURL(new RegExp(`#room/[^/]+/${presetRef}$`));
  expect(page.url()).not.toContain(url.split('/').at(-2)!);
  await expect(page.getByRole('button', { name: 'Join as captain' }).first()).toBeVisible();
});

test('a room from a built-in links back to that built-in', async ({ page }) => {
  await page.goto('/#room/b1/builtin-captains-mode');
  await page.getByRole('link', { name: 'Edit preset' }).click();
  await expect(page).toHaveURL(/#preset\/builtin-captains-mode$/);
  await expect(page.getByRole('tab', { name: 'Preset builder' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('textbox', { name: 'Preset name' })).toHaveValue('Captains Mode');
});

test('reload during a pending flip keeps the flip', async ({ page, player, reopen }) => {
  const url = await roomFor(page, 'basic');
  const alice = await player();
  const bob = await player();
  await join(alice, url, 'Alice');
  await join(bob, url, 'Bob');
  await alice.getByRole('button', { name: /Flip a coin/ }).click();
  await expect(alice.getByText('Waiting for Bob to accept the coin flip')).toBeVisible();

  const again = await reopen(alice);
  await expect(again.getByText('Waiting for Bob to accept the coin flip')).toBeVisible();
  await expect(again.getByRole('button', { name: 'Cancel' })).toBeVisible();
});
