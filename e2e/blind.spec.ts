import type { Page } from '@playwright/test';
import { roomFor, roomUrl, savePreset } from './support/builder';
import { presets } from './support/presets';
import { act, history, join, pickSide, startDraft, tile, turn, watch } from './support/room';
import { expect, test } from './support/test';

const AUTO = { timeout: 6000 };
const results = (page: Page, team: 'A' | 'B') => page.locator(`.result-team.team-${team}`);
const finished = (page: Page) => page.locator('.turn.finished');

async function room(page: Page, player: () => Promise<Page>, key: 'blindEnd' | 'blindStep' | 'blindLast' | 'random') {
  const url = await roomFor(page, key);
  const [alice, bob, sam] = [await player(), await player(), await player()];
  await watch(sam, url);
  await startDraft(alice, bob, url);
  return { url, alice, bob, sam };
}

test('a blind pick is hidden until the end', async ({ page, player }) => {
  const { alice, bob, sam } = await room(page, player, 'blindEnd');
  for (const p of [alice, bob, sam]) await expect(turn(p)).toHaveText('Alice to pick heroes (blind)');
  await act(alice, 'H 1');
  for (const p of [bob, sam]) {
    await expect(turn(p)).toHaveText('Bob to pick heroes');
    await expect(await history(p)).toHaveText(['Alice: pick (hidden)']);
    await expect(p.locator('.pick-badge')).toHaveCount(0);
  }
  await expect(await history(alice)).toHaveText(['Alice: pick H 1']);
  await expect(tile(alice, 'H 1').locator('.pick-badge')).toHaveText('YOUR PICK');
  await act(bob, 'H 1');
  await expect(turn(alice)).toHaveText('Alice to ban heroes');
  await act(alice, 'H 2');
  for (const p of [alice, bob, sam]) {
    await expect(finished(p)).toBeVisible();
    await expect(results(p, 'A')).toContainText('H 1');
    await expect(await history(p)).toHaveText(['Alice: pick H 1', 'Bob: pick H 1', 'Alice: ban H 2']);
  }
});

test('reveal at a step', async ({ page, player }) => {
  const { alice, bob, sam } = await room(page, player, 'blindStep');
  await act(alice, 'H 2');
  await expect(turn(bob)).toHaveText('Bob to pick heroes');
  for (const p of [bob, sam]) await expect((await history(p)).first()).toHaveText('Alice: pick (hidden)');
  await act(bob, 'H 3');
  for (const p of [bob, sam]) {
    await expect(turn(p)).toHaveText('Alice to pick heroes');
    await expect((await history(p)).first()).toHaveText('Alice: pick H 2');
    await expect(finished(p)).toHaveCount(0);
  }
});

test("the picker's browser resolves its own blind timeout", async ({ page, player }) => {
  const base = presets.blindEnd;
  const timed = { ...base, name: 'E2E blindTimed', steps: base.steps.map((s, i) => (i === 0 ? { ...s, timer: 2 } : s)) };
  const url = roomUrl((await savePreset(page, timed)).presetId);
  const [alice, bob] = [await player(), await player()];
  await startDraft(alice, bob, url);
  await tile(alice, 'H 3').click();
  await expect((await history(bob)).first()).toHaveText('Alice: pick (hidden) (auto)', AUTO);
  await expect((await history(alice)).first()).toHaveText('Alice: pick H 3 (auto)');
});

test('a pick whose picker never comes back stays not revealed', async ({ page, player }) => {
  const { alice, bob, sam } = await room(page, player, 'blindLast');
  await act(bob, 'H 1');
  await expect(turn(alice)).toHaveText('Alice to pick heroes (blind)');
  // The picker's browser reveals as soon as the draft ends, so dropping its secret stands in for never coming back
  await alice.evaluate(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (!key.startsWith('banpick-blind:')) set.call(this, key, value);
    };
  });
  await act(alice, 'H 2');
  await expect(finished(bob)).toBeVisible();
  await alice.context().close();
  for (const p of [bob, sam]) {
    await expect(finished(p)).toBeVisible();
    await expect(await history(p)).toHaveText(['Bob: pick H 1', 'Alice: pick (not revealed)']);
    await expect(results(p, 'A')).toContainText('Not revealed');
  }
});

test('results: random mark and copy image', async ({ page, player }) => {
  const { alice, bob } = await room(page, player, 'random');
  for (const p of [alice, bob]) {
    await expect(p.getByRole('button', { name: 'Random' })).toBeEnabled();
    await p.getByRole('button', { name: 'Random' }).click();
    await p.getByRole('button', { name: 'Confirm random pick' }).click();
  }
  await expect(finished(alice)).toBeVisible();
  for (const team of ['A', 'B'] as const) {
    await expect(results(alice, team).getByRole('img', { name: 'drawn at random' })).toHaveAttribute('title', 'Drawn at random');
  }
  const copy = alice.getByRole('button', { name: 'Copy result image' });
  await copy.click();
  await expect(alice.getByRole('button', { name: /Copied ✓|Copy failed/ })).toHaveText('Copied ✓');
});

test('Review Focus 3: a spectator opening a finished draft sees the results', async ({ page, player }) => {
  const { url, alice, bob } = await room(page, player, 'blindEnd');
  await act(alice, 'H 1');
  await act(bob, 'H 2');
  await act(alice, 'H 3');
  await expect(finished(alice)).toBeVisible();
  const late = await player();
  await late.goto(url);
  await expect(finished(late)).toBeVisible();
  await expect(results(late, 'A')).toContainText('H 1');
  await expect(results(late, 'B')).toContainText('H 2');
  await expect(late.getByRole('button', { name: 'Join as captain' })).toHaveCount(0);
  await expect(late.getByRole('textbox', { name: 'Your name' })).toHaveCount(0);
});

test('Review Focus 4: secrets are kept per room', async ({ page, player }) => {
  const [url1, url2] = [await roomFor(page, 'blindEnd'), await roomFor(page, 'blindEnd')];
  const alice1 = await player();
  const alice2 = await alice1.context().newPage();
  const [bob1, bob2] = [await player(), await player()];
  await startDraft(alice1, bob1, url1);
  await startDraft(alice2, bob2, url2);
  await act(alice1, 'H 1');
  await act(alice2, 'H 2');
  for (const [a, b, mine, other] of [[alice1, bob1, 'H 1', 'H 2'], [alice2, bob2, 'H 2', 'H 1']] as const) {
    await expect(await history(a)).toHaveText([`Alice: pick ${mine}`]);
    await expect(tile(a, mine).locator('.pick-badge')).toHaveText('YOUR PICK');
    await expect(tile(a, other).locator('.pick-badge')).toHaveCount(0);
    await act(b, 'H 3');
    await act(a, 'H 4');
    for (const p of [a, b]) {
      await expect(finished(p)).toBeVisible();
      await expect(results(p, 'A')).toContainText(mine);
      await expect(results(p, 'A')).not.toContainText(other);
    }
  }

  const [url3, url4] = [await roomFor(page, 'basic'), await roomFor(page, 'basic')];
  const alice3 = await alice1.context().newPage();
  const alice4 = await alice1.context().newPage();
  const [bob3, bob4] = [await player(), await player()];
  for (const [a, b, url] of [[alice3, bob3, url3], [alice4, bob4, url4]] as const) {
    await join(a, url, 'Alice');
    await join(b, url, 'Bob');
  }
  await alice3.getByRole('button', { name: /Flip a coin|Ask for a coin flip/ }).click();
  await expect(bob3.getByText('Alice proposes a coin flip for sides')).toBeVisible();
  await bob3.getByRole('button', { name: 'Accept' }).click();
  await expect(alice3.locator('.flip-result')).toHaveText(/won the flip/);
  for (const p of [alice4, bob4]) {
    await expect(p.locator('.flip-result')).toHaveCount(0);
    await expect(p.getByText(/proposes a coin flip|to accept the coin flip/)).toHaveCount(0);
  }
  await pickSide(alice4, 'A');
  await expect(bob4.getByText('Sides picked: Alice is Team A, Bob is Team B')).toBeVisible();
});
