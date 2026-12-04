import type { Page } from '@playwright/test';
import { act, draftRoom, history, tile, titles, turn } from './support/room';
import { expect, test } from './support/test';

const headings = (page: Page) => page.locator('.items-heading');
const offSide = (page: Page) => page.locator('.items-heading:not(.current) + .items button');
const groupTab = (page: Page, name: string) => page.getByRole('group', { name: 'Filter by group' }).getByRole('button', { name, exact: true });

type Side = 'NATO' | 'PACT';
/** Turn line, who acts, what, and the side that step acts on, with Alice on NATO and Bob on PACT. */
const STEPS: [string, 'alice' | 'bob', string, Side][] = [
  ['Alice to ban divs', 'alice', 'P 1', 'PACT'],
  ['Bob to ban divs', 'bob', 'N 1', 'NATO'],
  ['Alice to pick divs', 'alice', 'N 2', 'NATO'],
  ['Bob to pick divs', 'bob', 'P 2', 'PACT'],
];
const sectionHeadings = (order: Side[], current: Side) => order.map((s) => `${s} · ${s === current ? 'this step' : 'not this step'}`);

/** Alice (Team A) chooses NATO, so Bob gets PACT. */
async function sidesRoom(page: Page, player: () => Promise<Page>, choose = true) {
  const room = await draftRoom(page, player, 'sides');
  if (choose) {
    await act(room.alice, 'nato');
    for (const p of room.all) await expect(turn(p)).toHaveText('Alice to ban divs');
  }
  return room;
}

test('choose with two values and forbid gives the opponent the other side', async ({ page, player }) => {
  const { alice, bob, all } = await sidesRoom(page, player, false);
  await expect(turn(alice)).toHaveText('Alice to choose side');
  expect(await titles(alice.locator('.items button'))).toEqual(['nato', 'pact']);
  await act(alice, 'nato');
  for (const p of all) {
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
  const { alice, bob } = await sidesRoom(page, player);
  expect(await titles(alice.locator('.items button:not([disabled])'))).toEqual(['P 1', 'P 2', 'P 3']);
  await act(alice, 'P 1');
  await expect(turn(bob)).toHaveText('Bob to ban divs');
  expect(await titles(bob.locator('.items button:not([disabled])'))).toEqual(['N 1', 'N 2', 'N 3']);
  await act(bob, 'N 1');
  await expect(turn(alice)).toHaveText('Alice to pick divs');
  expect(await titles(alice.locator('.items button:not([disabled])'))).toEqual(['N 2', 'N 3']);
});

test("two sections, the current step's side first for both captains", async ({ page, player }) => {
  const room = await sidesRoom(page, player);
  for (const [line, actor, item, current] of STEPS) {
    const order: Side[] = current === 'NATO' ? ['NATO', 'PACT'] : ['PACT', 'NATO'];
    for (const p of [room.alice, room.bob]) await expect(turn(p)).toHaveText(line);
    for (const p of [room.alice, room.bob]) await expect(headings(p)).toHaveText(sectionHeadings(order, current));
    await act(room[actor], item);
  }
});

test('the other section is greyed and never clickable', async ({ page, player }) => {
  const { alice, bob } = await sidesRoom(page, player);
  await expect(offSide(alice)).toHaveCount(3);
  for (const b of await offSide(alice).all()) {
    await expect(b).toBeDisabled();
    await expect(b).toHaveClass(/off-side/);
  }
  await act(alice, 'P 1');
  await expect(turn(alice)).toHaveText('Bob to ban divs');
  await expect(headings(alice)).toHaveText(['NATO · this step', 'PACT · not this step']);
  await expect(tile(alice, 'P 1')).toHaveClass(/banned/);
  await expect(tile(alice, 'P 1')).toBeDisabled();
  for (const name of ['P 2', 'P 3']) await expect(tile(alice, name)).toHaveClass(/off-side/);
  await act(bob, 'N 1');
  await act(alice, 'N 2');
  await expect(turn(alice)).toHaveText('Bob to pick divs');
  const picked = tile(alice, 'N 2');
  await expect(picked).toBeDisabled();
  await expect(picked.locator('.pick-badge')).toHaveText('YOUR PICK');
  await expect(offSide(alice)).toHaveCount(3);
  for (const b of await offSide(alice).all()) await expect(b).toBeDisabled();
  await tile(alice, 'N 3').click({ force: true });
  await expect(alice.getByRole('button', { name: /^Confirm/ })).toHaveCount(0);
});

test("spectators see the current step's side first", async ({ page, player }) => {
  const room = await sidesRoom(page, player);
  for (const [line, actor, item, current] of STEPS) {
    await expect(turn(room.sam)).toHaveText(line);
    await expect(headings(room.sam)).toHaveCount(2);
    await expect(headings(room.sam).first()).toHaveText(`${current} · this step`);
    await act(room[actor], item);
  }
});

test('tabs and filter apply to both sections', async ({ page, player }) => {
  const { alice } = await sidesRoom(page, player);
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
  const { alice } = await sidesRoom(page, player, false);
  await expect(turn(alice)).toHaveText('Alice to choose side');
  await expect(alice.locator('.items button')).toHaveCount(2);
  await expect(headings(alice)).toHaveCount(0);
});
