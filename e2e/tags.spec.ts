import type { Page } from '@playwright/test';
import { roomFor } from './support/builder';
import { act, history, startDraft, tile, turn, watch } from './support/room';
import { expect, test } from './support/test';

const headings = (page: Page) => page.locator('.items-heading');
const section = (page: Page, label: 'this step' | 'not this step') =>
  page.locator(`.items-heading:text-is("NATO · ${label}") + .items button, .items-heading:text-is("PACT · ${label}") + .items button`);
const titles = (buttons: ReturnType<Page['locator']>) => buttons.evaluateAll((els) => els.map((e) => e.getAttribute('title')));
const groupTab = (page: Page, name: string) => page.getByRole('group', { name: 'Filter by group' }).getByRole('button', { name, exact: true });

/** Alice (Team A) chooses NATO, so Bob gets PACT; Sam watches. */
async function room(page: Page, player: () => Promise<Page>, choose = true) {
  const url = await roomFor(page, 'sides');
  const [alice, bob, sam] = [await player(), await player(), await player()];
  await watch(sam, url);
  await startDraft(alice, bob, url);
  if (choose) {
    await act(alice, 'nato');
    for (const p of [alice, bob, sam]) await expect(turn(p)).toHaveText('Alice to ban divs');
  }
  return { alice, bob, sam };
}

test('choose with two values and forbid gives the opponent the other side', async ({ page, player }) => {
  const { alice, bob, sam } = await room(page, player, false);
  await expect(turn(alice)).toHaveText('Alice to choose side');
  expect(await titles(alice.locator('.items button'))).toEqual(['nato', 'pact']);
  await act(alice, 'nato');
  for (const p of [alice, bob, sam]) {
    await expect(turn(p)).toHaveText('Alice to ban divs');
    await expect(await history(p)).toHaveText(['Alice: choose nato']);
    await expect(p.locator('.timeline li.skipped .tl-head[data-step="2"]')).toBeVisible();
  }
  await act(alice, 'P 1');
  await expect(turn(bob)).toHaveText('Bob to ban divs');
  expect(await titles(bob.locator('.items-heading.current + .items button'))).toEqual(['N 1', 'N 2', 'N 3']);
  await expect(headings(bob)).toHaveText(['NATO · this step', 'PACT · not this step']);
});

test("restrict tag: bans hit the opponent's side, picks your own", async ({ page, player }) => {
  const { alice, bob } = await room(page, player);
  expect(await titles(alice.locator('.items button:not([disabled])'))).toEqual(['P 1', 'P 2', 'P 3']);
  await act(alice, 'P 1');
  await expect(turn(bob)).toHaveText('Bob to ban divs');
  expect(await titles(bob.locator('.items button:not([disabled])'))).toEqual(['N 1', 'N 2', 'N 3']);
  await act(bob, 'N 1');
  await expect(turn(alice)).toHaveText('Alice to pick divs');
  expect(await titles(alice.locator('.items button:not([disabled])'))).toEqual(['N 2', 'N 3']);
});

test("two sections, captain's ban side first, fixed across steps", async ({ page, player }) => {
  const { alice, bob } = await room(page, player);
  const steps: [string, string[], string[], Page, string][] = [
    ['Alice to ban divs', ['PACT · this step', 'NATO · not this step'], ['NATO · not this step', 'PACT · this step'], alice, 'P 1'],
    ['Bob to ban divs', ['PACT · not this step', 'NATO · this step'], ['NATO · this step', 'PACT · not this step'], bob, 'N 1'],
    ['Alice to pick divs', ['PACT · not this step', 'NATO · this step'], ['NATO · this step', 'PACT · not this step'], alice, 'N 2'],
    ['Bob to pick divs', ['PACT · this step', 'NATO · not this step'], ['NATO · not this step', 'PACT · this step'], bob, 'P 2'],
  ];
  for (const [line, forAlice, forBob, actor, item] of steps) {
    await expect(turn(alice)).toHaveText(line);
    await expect(turn(bob)).toHaveText(line);
    await expect(headings(alice)).toHaveText(forAlice);
    await expect(headings(bob)).toHaveText(forBob);
    await act(actor, item);
  }
});

test('the other section is greyed and never clickable', async ({ page, player }) => {
  const { alice, bob } = await room(page, player);
  const off = section(alice, 'not this step');
  await expect(off).toHaveCount(3);
  for (const b of await off.all()) {
    await expect(b).toBeDisabled();
    await expect(b).toHaveClass(/off-side/);
  }
  await act(alice, 'P 1');
  await expect(turn(alice)).toHaveText('Bob to ban divs');
  await expect(headings(alice).first()).toHaveText('PACT · not this step');
  await expect(tile(alice, 'P 1')).toHaveClass(/banned/);
  await expect(tile(alice, 'P 1')).toBeDisabled();
  for (const name of ['P 2', 'P 3']) await expect(tile(alice, name)).toHaveClass(/off-side/);
  await act(bob, 'N 1');
  await act(alice, 'N 2');
  await expect(turn(alice)).toHaveText('Bob to pick divs');
  const picked = tile(alice, 'N 2');
  await expect(picked).toBeDisabled();
  await expect(picked.locator('.pick-badge')).toHaveText('YOUR PICK');
  await expect(section(alice, 'not this step')).toHaveCount(3);
  for (const b of await section(alice, 'not this step').all()) await expect(b).toBeDisabled();
  await tile(alice, 'N 3').click({ force: true });
  await expect(alice.getByRole('button', { name: /^Confirm/ })).toHaveCount(0);
});

test("spectators see the current step's side first", async ({ page, player }) => {
  const { alice, bob, sam } = await room(page, player);
  const steps: [string, Page, string, string][] = [
    ['Alice to ban divs', alice, 'P 1', 'PACT · this step'],
    ['Bob to ban divs', bob, 'N 1', 'NATO · this step'],
    ['Alice to pick divs', alice, 'N 2', 'NATO · this step'],
    ['Bob to pick divs', bob, 'P 2', 'PACT · this step'],
  ];
  for (const [line, actor, item, first] of steps) {
    await expect(turn(sam)).toHaveText(line);
    await expect(headings(sam)).toHaveCount(2);
    await expect(headings(sam).first()).toHaveText(first);
    await act(actor, item);
  }
});

test('tabs and filter apply to both sections', async ({ page, player }) => {
  const { alice } = await room(page, player);
  await groupTab(alice, 'nato').click();
  await expect(headings(alice)).toHaveText(['NATO · not this step']);
  expect(await titles(alice.locator('.items button'))).toEqual(['N 1', 'N 2', 'N 3']);
  await groupTab(alice, 'All').click();
  await expect(headings(alice)).toHaveText(['PACT · this step', 'NATO · not this step']);
  await alice.getByRole('searchbox', { name: 'Filter items' }).fill('1');
  await expect(alice.locator('.items button')).toHaveCount(2);
  expect(await titles(alice.locator('.items button'))).toEqual(['P 1', 'N 1']);
});

test('before a side is chosen the board is as before', async ({ page, player }) => {
  const { alice } = await room(page, player, false);
  await expect(turn(alice)).toHaveText('Alice to choose side');
  await expect(alice.locator('.items button')).toHaveCount(2);
  await expect(headings(alice)).toHaveCount(0);
});
