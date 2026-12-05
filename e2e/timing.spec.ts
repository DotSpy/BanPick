import type { Page } from '@playwright/test';
import { roomFor } from './support/builder';
import { act, AUTO, draftRoom, finished, history, startDraft, tile, turn } from './support/room';
import { expect, test } from './support/test';

const confirmButton = (page: Page) => page.getByRole('button', { name: 'Confirm', exact: true });
const confirmRow = (page: Page, team: 'A' | 'B') => page.getByRole('list', { name: 'Confirmations' }).locator(`.confirm-row.team-${team} .confirm-label`);

/** Samples the turn line every 100 ms so a countdown can be checked afterwards without sleeping. */
const recordTurn = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { turnLog: string[]; turnTimer: number };
    w.turnLog = [];
    w.turnTimer = window.setInterval(() => {
      const status = document.querySelector('.turn [role=status]')?.textContent ?? '';
      const timer = document.querySelector('.turn .timer')?.textContent ?? '';
      w.turnLog.push(`${status}|${timer}`);
    }, 100);
  });
const turnLog = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { turnLog: string[]; turnTimer: number };
    clearInterval(w.turnTimer);
    return w.turnLog;
  });

async function aliceTimesOutOnH2(alice: Page, all: Page[]) {
  await tile(alice, 'H 2').click();
  for (const p of all) await expect(await history(p)).toHaveText(['Alice: pick H 2 (auto)'], AUTO);
}

test('a timer runs out and commits the selected item', async ({ page, player }) => {
  const { alice, all } = await draftRoom(page, player, 'timed');
  await recordTurn(alice);
  await aliceTimesOutOnH2(alice, all);
  const seconds = (await turnLog(alice))
    .filter((l) => l.startsWith('Alice to pick heroes|'))
    .map((l) => Number(/\|(\d+)s$/.exec(l)?.[1]));
  expect(seconds.length).toBeGreaterThan(0);
  expect(seconds.every((n) => Number.isInteger(n))).toBe(true);
  expect(seconds).toEqual([...seconds].sort((x, y) => y - x));
  expect(seconds[0]).toBeGreaterThan(seconds[seconds.length - 1]);
});

test('with nothing selected a random available item is committed', async ({ page, player }) => {
  const { alice, bob, all } = await draftRoom(page, player, 'timed');
  await aliceTimesOutOnH2(alice, all);
  await expect(turn(bob)).toHaveText('Bob to pick heroes');
  for (const p of all) {
    const log = await history(p);
    await expect(log).toHaveCount(2, AUTO);
    await expect(log.nth(1)).toHaveText(/^Bob: pick H [134] 🎲 \(auto\)$/);
  }
});

test("the timeout is committed when only the opponent's browser is open", async ({ page, player }) => {
  const url = await roomFor(page, 'timed');
  const [alice, bob] = await Promise.all([player(), player()]);
  await startDraft(alice, bob, url);
  await expect(turn(bob)).toHaveText('Alice to pick heroes');
  await alice.context().close();
  await expect((await history(bob)).first()).toHaveText(/^Alice: pick H [1-4] 🎲 \(auto\)$/, AUTO);
  await expect(turn(bob)).toHaveText('Bob to pick heroes');
});

for (const key of ['paused', 'pauseStep'] as const) {
  test(`pause N seconds before a step (${key})`, async ({ page, player }) => {
    const { alice, bob, all } = await draftRoom(page, player, key);
    await act(alice, 'H 1');
    for (const p of all) {
      await expect(turn(p)).toHaveText('Pause · next turn in');
      await expect(p.locator('.items button:not([disabled])')).toHaveCount(0);
    }
    for (const p of all) await expect(turn(p)).toHaveText('Bob to ban heroes', { timeout: 5000 });
    await expect(bob.locator('.items button:not([disabled])')).not.toHaveCount(0);
  });

  test(`pause ready waits for both captains (${key})`, async ({ page, player }) => {
    const { alice, bob, sam, all } = await draftRoom(page, player, key);
    await act(alice, 'H 1');
    await expect(turn(bob)).toHaveText('Bob to ban heroes', { timeout: 5000 });
    await act(bob, 'H 2');
    for (const p of all) await expect(turn(p)).toHaveText('Pause · both captains confirm to continue');
    for (const p of [alice, bob]) {
      await expect(confirmRow(p, 'A')).toHaveText('Waiting');
      await expect(confirmRow(p, 'B')).toHaveText('Waiting');
    }
    await expect(sam.getByRole('list', { name: 'Confirmations' })).toHaveCount(0);
    await expect(confirmButton(sam)).toHaveCount(0);
    await confirmButton(alice).click();
    for (const p of [alice, bob]) await expect(confirmRow(p, 'A')).toHaveText('Confirmed');
    await expect(confirmRow(bob, 'B')).toHaveText('Waiting');
    await expect(confirmButton(alice)).toHaveCount(0);
    for (const p of all) await expect(turn(p)).toHaveText('Pause · both captains confirm to continue');
    await confirmButton(bob).click();
    for (const p of all) await expect(turn(p)).toHaveText('Alice to pick heroes');
  });

  test(`pauses between asks for confirmation after every pick (${key})`, async ({ page, player }) => {
    const { alice, bob, all } = await draftRoom(page, player, key);
    const passGate = async (next: string) => {
      for (const p of all) await expect(turn(p)).toHaveText('Pause · both captains confirm to continue');
      await confirmButton(alice).click();
      await confirmButton(bob).click();
      for (const p of all) await expect(turn(p)).toHaveText(next);
    };
    await act(alice, 'H 1');
    await expect(turn(bob)).toHaveText('Bob to ban heroes', { timeout: 5000 });
    await act(bob, 'H 2');
    await passGate('Alice to pick heroes');
    await act(alice, 'H 3');
    await passGate('Bob to pick heroes');
    await act(bob, 'H 4');
    await passGate('Alice to pick heroes');
    await act(alice, 'H 5');
    for (const p of all) await expect(finished(p)).toBeVisible();
  });
}
