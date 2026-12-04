import type { Locator, Page } from '@playwright/test';
import { roomUrl } from './support/builder';
import { act, draftRoom, finished, history, results, startDraft, tile, titles, turn } from './support/room';
import { expect, test } from './support/test';

const tileTitles = (page: Page) => titles(page.locator('.items button'));
const confirm = (page: Page, name: string) => page.getByRole('button', { name: `Confirm ${name}` });
const stepMark = (page: Page, status: string, step: number) => page.locator(`.timeline li.${status} .tl-head[data-step="${step}"]`);
const badges = (button: Locator) => button.locator('.pick-badge');

test('a short draft runs to the end for two captains and a spectator', async ({ page, player }) => {
  const { alice, bob, all } = await draftRoom(page, player, 'basic');
  const steps: [Page, string, string, string, string][] = [
    [alice, 'Alice to ban heroes', 'H 1', 'Alice: ban H 1', 'ban'],
    [bob, 'Bob to ban heroes', 'H 2', 'Bob: ban H 2', 'ban'],
    [alice, 'Alice to pick heroes', 'H 3', 'Alice: pick H 3', 'pick'],
    [bob, 'Bob to pick heroes', 'H 4', 'Bob: pick H 4', 'pick'],
  ];
  const lines: string[] = [];
  for (const [i, [actor, line, item, entry]] of steps.entries()) {
    for (const p of all) {
      await expect(turn(p)).toHaveText(line);
      await expect(stepMark(p, 'current', i + 1)).toBeVisible();
    }
    await act(actor, item);
    lines.push(entry);
    if (i < steps.length - 1) {
      for (const p of all) await expect((await history(p))).toHaveText(lines);
    }
  }
  for (const p of all) {
    await expect(finished(p)).toBeVisible();
    await expect(results(p, 'A')).toContainText('H 3');
    await expect(results(p, 'A')).toContainText('H 1');
    await expect(results(p, 'B')).toContainText('H 4');
    await expect(results(p, 'B')).toContainText('H 2');
    await expect(await history(p)).toHaveText(lines);
  }
});

test('two-click picking; the waiting side cannot act', async ({ page, player }) => {
  const { alice, bob, sam } = await draftRoom(page, player, 'basic');
  await tile(alice, 'H 1').click();
  await expect(confirm(alice, 'H 1')).toBeVisible();
  await expect(tile(alice, 'H 1')).toHaveAttribute('aria-pressed', 'true');
  for (const p of [bob, sam]) {
    await expect(p.locator('.items button')).toHaveCount(6);
    await expect(p.locator('.items button:not([disabled])')).toHaveCount(0);
    await expect(p.getByRole('button', { name: /^Confirm/ })).toHaveCount(0);
  }
  await expect(bob.getByText('Waiting for Alice…')).toBeVisible();
});

test('pool scopes', async ({ page, player }) => {
  const { alice, bob, sam } = await draftRoom(page, player, 'scopes');
  await act(alice, 'S 1');

  await expect(turn(bob)).toHaveText('Alice to pick g');
  await act(alice, 'G 1');
  await expect(turn(bob)).toHaveText('Bob to pick g');
  await expect(tile(bob, 'G 1')).toBeDisabled();
  await expect(badges(tile(bob, 'G 1'))).toHaveText('OPPONENT PICK');
  await act(bob, 'G 2');

  await expect(turn(alice)).toHaveText('Alice to pick s');
  for (const p of [alice, bob, sam]) await expect(tile(p, 'S 1')).toHaveClass(/banned/);
  await act(alice, 'S 2');

  await expect(turn(bob)).toHaveText('Bob to pick s');
  await expect(tile(bob, 'S 1')).toHaveClass(/banned/);
  await expect(tile(bob, 'S 2')).toBeEnabled();
  await expect(badges(tile(bob, 'S 2'))).toHaveText('OPPONENT PICK');
  await act(bob, 'S 2');

  await expect(turn(alice)).toHaveText('Alice to pick x');
  await act(alice, 'X 1');
  await expect(turn(bob)).toHaveText('Bob to pick x');
  await expect(tile(bob, 'X 1')).toBeDisabled();
  await expect(badges(tile(bob, 'X 1'))).toHaveText('OPPONENT PICK');
  await act(bob, 'X 2');

  await expect(turn(alice)).toHaveText('Alice to pick s');
  await expect(badges(tile(alice, 'S 2'))).toHaveText(['YOUR PICK', 'OPPONENT PICK']);
  await expect(badges(tile(sam, 'S 2'))).toHaveText(['A PICK', 'B PICK']);
  await expect(tile(alice, 'S 3')).toBeEnabled();
});

test('picked tiles keep their place', async ({ page, player }) => {
  const { alice, bob } = await draftRoom(page, player, 'basic');
  const before = await tileTitles(alice);
  expect(before).toEqual(['H 1', 'H 2', 'H 3', 'H 4', 'H 5', 'H 6']);
  const moves: [Page, string, string][] = [
    [alice, 'H 3', 'Bob to ban heroes'],
    [bob, 'H 1', 'Alice to pick heroes'],
    [alice, 'H 6', 'Bob to pick heroes'],
  ];
  for (const [actor, item, next] of moves) {
    await act(actor, item);
    await expect(turn(actor)).toHaveText(next);
    expect(await tileTitles(actor)).toEqual(before);
  }
});

test('an exhausted pool skips the turn', async ({ page, player }) => {
  const { alice, bob, sam } = await draftRoom(page, player, 'exhaust');
  await act(alice, 'P 1');
  await act(bob, 'P 2');
  for (const p of [alice, bob, sam]) {
    await expect(turn(p)).toHaveText('Bob to ban m');
    await expect(stepMark(p, 'skipped', 3)).toBeVisible();
    await expect(stepMark(p, 'current', 4)).toBeVisible();
  }
});

test('random tile', async ({ page, player }) => {
  const { alice, bob, sam, all } = await draftRoom(page, player, 'random');
  await expect(alice.locator('.items button')).toHaveCount(5);
  await expect(alice.locator('.items button').last()).toHaveClass(/random-tile/);
  await expect(alice.locator('.random-tile')).toHaveText(/Random/);
  await expect(bob.locator('.random-tile')).toBeDisabled();
  await expect(sam.locator('.random-tile')).toBeDisabled();

  await alice.locator('.random-tile').click();
  await alice.getByRole('button', { name: 'Confirm random pick' }).click();
  for (const p of all) {
    await expect(await history(p)).toHaveCount(1);
    await expect(p.locator('.history li')).toHaveText(/^Alice: pick H [1-4] \u{1F3B2}$/u);
    await expect(p.locator('.timeline li.done.pick .tl-meta')).toHaveText('\u{1F3B2}');
  }
});

test('filter box and no matches', async ({ page, player }) => {
  const { alice } = await draftRoom(page, player, 'big');
  const filter = alice.getByRole('searchbox', { name: 'Filter items' });
  await expect(alice.locator('.items button')).toHaveCount(40);

  await filter.fill('h 1');
  await expect(alice.locator('.items button')).toHaveCount(11);
  await expect(tile(alice, 'H 1')).toBeVisible();
  await expect(tile(alice, 'H 19')).toBeVisible();
  await expect(tile(alice, 'H 2')).toHaveCount(0);

  await filter.fill('zzz');
  await expect(alice.getByText('No items match the filter.')).toBeVisible();
  await expect(alice.locator('.items button')).toHaveCount(0);

  await filter.fill('h 1');
  await act(alice, 'H 12');
  await expect(turn(alice)).toHaveText('Bob to pick heroes');
  await expect(filter).toHaveValue('');
  await expect(alice.locator('.items button')).toHaveCount(40);
});

test('reload mid-draft keeps seat and turn', async ({ page, player, reopen }) => {
  const { alice, bob } = await draftRoom(page, player, 'basic');
  await act(alice, 'H 1');
  await expect(turn(bob)).toHaveText('Bob to ban heroes');

  const alice2 = await reopen(alice);
  const bob2 = await reopen(bob);
  await expect(alice2.locator('.role')).toContainText('You are Captain A');
  await expect(turn(alice2)).toHaveText('Bob to ban heroes');
  await expect(turn(bob2)).toHaveText('Bob to ban heroes');
  await expect(bob2.locator('.role')).toContainText('You are Captain B');
  await act(bob2, 'H 2');
  await expect(turn(alice2)).toHaveText('Alice to pick heroes');
});

test('Review Focus 3: a spectator who opens the room mid-draft sees the current state', async ({ page, player }) => {
  const { url, alice, bob } = await draftRoom(page, player, 'basic');
  await act(alice, 'H 1');
  await act(bob, 'H 2');

  const late = await player();
  await late.goto(url);
  await expect(turn(late)).toHaveText('Alice to pick heroes');
  await expect(late.getByRole('button', { name: 'Join as captain' })).toHaveCount(0);
  await expect(late.getByRole('textbox', { name: 'Your name' })).toBeHidden();
  await expect(late.locator('.role')).toContainText('You are watching');
  await expect(await history(late)).toHaveText(['Alice: ban H 1', 'Bob: ban H 2']);
});

test('Review Focus 5: unreachable images fall back to names', async ({ player }) => {
  // The launcher's "Captains Mode" has no images; the WARNO presets are the ones with https icons.
  const [alice, bob] = [await player(), await player()];
  await startDraft(alice, bob, roomUrl('builtin-1v1'));
  const tiles = alice.locator('.items button:not(.random-tile)');
  await expect(tiles.first()).toBeVisible();
  await expect(tiles.first().locator('.icon-fallback')).toBeVisible();
  const count = await tiles.count();
  expect(count).toBeGreaterThan(1);
  for (let i = 0; i < count; i++) {
    const t = tiles.nth(i);
    await expect(t.locator('.tile-name')).toBeVisible();
    await expect(t.locator('.tile-name')).not.toBeEmpty();
    const box = await t.boundingBox();
    expect(box?.width).toBeGreaterThan(0);
    expect(box?.height).toBeGreaterThan(0);
  }
});

test('captain names show in the room line and history', async ({ page, player }) => {
  const { alice, bob, sam } = await draftRoom(page, player, 'basic');
  await expect(alice.locator('.room-line')).toContainText('You are Captain A (Alice) \u00b7 vs Captain B (Bob)');
  await expect(bob.locator('.room-line')).toContainText('You are Captain B (Bob) \u00b7 vs Captain A (Alice)');
  await expect(sam.locator('.room-line')).toContainText('Captain A (Alice) vs Captain B (Bob)');

  await act(alice, 'H 1');
  await act(bob, 'H 2');
  for (const p of [alice, bob, sam]) {
    const entries = await history(p);
    await expect(entries.nth(0)).toHaveText(/^Alice:/);
    await expect(entries.nth(1)).toHaveText(/^Bob:/);
  }
});

test('the filter offers a row per item tag and shows the pressed value', async ({ page, player }) => {
  const { alice } = await draftRoom(page, player, 'nations');
  const row = (key: string) => alice.getByRole('group', { name: `Filter by ${key}` }).getByRole('button');

  await expect(row('side')).toHaveText(['All', 'nato', 'pact']);
  await expect(row('nation')).toHaveText(['All', 'US', 'UK', 'USSR', 'DDR', 'BEL', 'CAN', 'DK', 'ESP', 'FRA', 'GER', 'NL', 'BR', 'CZ', 'POL', 'CUB', 'VE']);
  await row('side').getByText('pact', { exact: true }).click();
  await expect(row('nation').and(alice.locator(':enabled'))).toHaveText(['All', 'USSR', 'DDR', 'CZ', 'POL', 'CUB', 'VE']);
  await row('nation').getByText('USSR', { exact: true }).click();

  expect(new Set((await tileTitles(alice)).map((t) => t!.split(' ')[0]))).toEqual(new Set(['Su']));
  // The side switch fills its pressed segment; a pressed nation pill is only outlined in the primary colour.
  const looks = () => alice.evaluate(() => {
    const probe = document.body.appendChild(Object.assign(document.createElement('span'), { style: 'background: var(--primary)' }));
    const primary = getComputedStyle(probe).backgroundColor;
    probe.remove();
    const pressed = [...document.querySelectorAll('.filter-row button[aria-pressed=true]')].map((b) => getComputedStyle(b));
    return pressed.map((c) => [c.backgroundColor === primary, c.borderTopColor === primary]);
  });
  await expect.poll(looks).toEqual([[true, false], [false, true]]);
});

test('the order strip is one row on a 390px phone and follows the turn', async ({ page, player }) => {
  const { alice, bob } = await draftRoom(page, player, 'nations');
  await alice.setViewportSize({ width: 390, height: 844 });
  const strip = () => alice.evaluate(() => {
    const ol = document.querySelector('ol.timeline')!;
    const box = ol.getBoundingClientRect();
    const chip = ol.querySelector('[aria-current=step]')!.getBoundingClientRect();
    return { height: box.height, overflows: ol.scrollWidth > ol.clientWidth, left: ol.scrollLeft, inView: chip.left >= box.left - 1 && chip.right <= box.right + 1, page: document.documentElement.scrollWidth, y: window.scrollY };
  });
  const first = await strip();
  expect([first.height < 120, first.overflows, first.page <= 390]).toEqual([true, true, true]);

  const names = ['Us 1', 'Us 2', 'Uk 1', 'Uk 2', 'Su 1', 'Su 2', 'Su 3'];
  for (const [i, name] of names.entries()) {
    const y = await alice.evaluate(() => window.scrollY);
    await act(i % 2 ? bob : alice, name);
    await expect(alice.locator('.turn')).toHaveAttribute('data-step', String(i + 2));
    await expect.poll(async () => (await strip()).inView).toBe(true);
    expect(await alice.evaluate(() => window.scrollY)).toBe(y);
  }

  // A swipe back to the start, then a live update that is not a turn change (Bob selects): the strip is redrawn and stays put.
  await alice.locator('ol.timeline').hover();
  await alice.mouse.wheel(-3000, 0);
  await expect.poll(async () => (await strip()).left).toBe(0);
  await alice.evaluate(() => document.querySelectorAll<HTMLElement>('ol.timeline > li').forEach((li) => (li.dataset.old = '')));
  await tile(bob, 'Dd 1').click();
  await expect(alice.locator('ol.timeline > li[data-old]')).toHaveCount(0);
  expect((await strip()).left).toBe(0);
  await bob.getByRole('button', { name: 'Confirm Dd 1' }).click();
  await expect.poll(async () => (await strip()).inView).toBe(true);
});

test('the order strip centres the active step when the screen turns narrow', async ({ page, player }) => {
  const { alice, bob } = await draftRoom(page, player, 'nations');
  for (const [i, name] of ['Us 1', 'Us 2', 'Uk 1', 'Uk 2', 'Su 1', 'Su 2', 'Su 3'].entries()) {
    await act(i % 2 ? bob : alice, name);
    await expect(alice.locator('.turn')).toHaveAttribute('data-step', String(i + 2));
  }

  await alice.setViewportSize({ width: 390, height: 844 });

  await expect.poll(() => alice.evaluate(() => {
    const ol = document.querySelector('ol.timeline')!;
    const box = ol.getBoundingClientRect();
    const chip = ol.querySelector('[aria-current=step]')!.getBoundingClientRect();
    return [chip.left >= box.left - 1 && chip.right <= box.right + 1, ol.hasAttribute('data-fade')];
  })).toEqual([true, true]);
});

test('a long filter row keeps its scroll and focus when a value is pressed on a 390px phone', async ({ page, player }) => {
  const { alice } = await draftRoom(page, player, 'nations');
  await alice.setViewportSize({ width: 390, height: 844 });
  const nations = alice.getByRole('group', { name: 'Filter by nation' });
  const row = () => nations.evaluate((g) => ({ left: g.scrollLeft, overflows: g.scrollWidth > g.clientWidth, page: document.documentElement.scrollWidth }));
  expect(await row()).toMatchObject({ overflows: true, page: 390 });

  await nations.hover();
  await alice.mouse.wheel(3000, 0);
  await expect.poll(async () => (await row()).left).toBeGreaterThan(100);
  await nations.getByRole('button', { name: 'VE', exact: true }).click();

  await expect(nations.getByRole('button', { name: 'VE', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect((await row()).left).toBeGreaterThan(100);
  await expect(nations.getByRole('button', { name: 'VE', exact: true })).toBeFocused();
});

test('nation buttons stay in place when a side is pressed', async ({ page, player }) => {
  const { alice } = await draftRoom(page, player, 'nations');
  const row = (key: string) => alice.getByRole('group', { name: `Filter by ${key}` }).getByRole('button');
  const places = () => row('nation').evaluateAll((bs) => bs.map((b) => `${b.textContent}@${Math.round(b.getBoundingClientRect().left)},${Math.round(b.getBoundingClientRect().top)}`));
  const before = await places();

  await row('side').getByText('nato', { exact: true }).click();
  await expect(row('nation').getByText('USSR', { exact: true })).toBeDisabled();
  const onNato = await places();
  await row('side').getByText('pact', { exact: true }).click();
  await expect(row('nation').getByText('US', { exact: true })).toBeDisabled();

  expect([onNato, await places()]).toEqual([before, before]);
});

test('the side switch does not clip the keyboard focus ring on desktop', async ({ page, player }) => {
  const { alice } = await draftRoom(page, player, 'nations');
  const side = alice.getByRole('group', { name: 'Filter by side' });

  await side.getByRole('button', { name: 'nato', exact: true }).focus();

  expect(await side.evaluate((g) => [g.className, getComputedStyle(g).overflowX, getComputedStyle(g).overflowY])).toEqual(['faction-tabs switch', 'visible', 'visible']);
});
