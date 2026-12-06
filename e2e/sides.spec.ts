import type { Page } from '@playwright/test';
import { roomFor } from './support/builder';
import { flip, flipResult, join, pickSide, proposeButtons, ready, turn, watch } from './support/room';
import { expect, test } from './support/test';

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const readyButton = (page: Page) => button(page, 'Ready');
const seat = (page: Page, team: 'A' | 'B') => page.locator(`.seat-card.team-${team}`);
const readyCount = (page: Page) => page.locator('.room-state');
/** The flip panel is hidden, not emptied, once fewer than two captains remain. */
const flipText = (page: Page) => page.getByText(/coin flip/).filter({ visible: true });

async function lobby(page: Page, player: () => Promise<Page>) {
  const url = await roomFor(page, 'basic');
  const alice = await player();
  const bob = await player();
  const sam = await player();
  await join(alice, url, 'Alice');
  await join(bob, url, 'Bob');
  await watch(sam, url);
  return { url, alice, bob, sam };
}

test('pick sides by hand', async ({ page, player }) => {
  const { alice, bob, sam } = await lobby(page, player);
  await expect(sam.getByText('Captains are settling sides')).toBeVisible();

  await pickSide(bob, 'A');
  for (const p of [alice, bob, sam]) {
    await expect(p.getByText('Sides picked: Bob is Team A, Alice is Team B')).toBeVisible();
    await expect(seat(p, 'A')).toContainText('Bob');
    await expect(seat(p, 'B')).toContainText('Alice');
  }
  await expect(bob.getByText('You are Captain A')).toBeVisible();
  await expect(readyButton(bob)).toHaveClass(/team-A/);
});

test('Ready only after sides are settled; Not ready undoes', async ({ page, player }) => {
  const { alice, bob, sam } = await lobby(page, player);
  await expect(button(alice, "I'll play Team A")).toBeVisible();
  for (const p of [alice, bob]) await expect(readyButton(p)).toHaveCount(0);

  await pickSide(alice, 'A');
  await ready(alice);
  await expect(readyCount(bob)).toHaveText('Waiting for captains · 1/2 ready');
  await expect(seat(sam, 'A').locator('.seat-badge')).toHaveText('Ready');
  await button(alice, 'Not ready').click();
  await expect(readyCount(bob)).toHaveText('Waiting for captains · 0/2 ready');
  await expect(seat(sam, 'A').locator('.seat-badge')).toHaveText('Not ready');

  await ready(alice);
  await ready(bob);
  for (const p of [alice, bob, sam]) await expect(turn(p)).toBeVisible();
});

test('Review Focus 2: simultaneous hand pick', async ({ page, player }) => {
  const { alice, bob, sam } = await lobby(page, player);
  // A notice may render only after the losing write's retry, and the next action clears it, so record every one shown
  for (const p of [alice, bob]) {
    await p.evaluate(() => {
      const w = window as unknown as { notices: string[] };
      w.notices = [];
      new MutationObserver(() => {
        for (const n of document.querySelectorAll('.notice, .integrity')) w.notices.push(n.textContent ?? '');
      }).observe(document.body, { childList: true, subtree: true, characterData: true });
    });
  }
  await Promise.all([pickSide(alice, 'A'), pickSide(bob, 'A')]);

  await expect(seat(alice, 'A')).toContainText(/Alice|Bob/);
  const teamA = (await seat(alice, 'A').locator('.seat-status').textContent())!.trim();
  const teamB = teamA === 'Alice' ? 'Bob' : 'Alice';
  for (const p of [alice, bob, sam]) {
    await expect(seat(p, 'A').locator('.seat-status')).toHaveText(teamA);
    await expect(seat(p, 'B').locator('.seat-status')).toHaveText(teamB);
    await expect(p.getByText(`Sides picked: ${teamA} is Team A, ${teamB} is Team B`)).toBeVisible();
  }
  const [first, second] = teamA === 'Alice' ? [alice, bob] : [bob, alice];
  await ready(first);
  await ready(second);
  for (const p of [alice, bob]) {
    await expect(turn(p)).toBeVisible();
    expect(await p.evaluate(() => (window as unknown as { notices: string[] }).notices)).toEqual([]);
  }
});

test('coin flip end to end', async ({ page, player }) => {
  const { alice, bob, sam } = await lobby(page, player);
  await button(alice, /Flip a coin/).click();
  await expect(alice.getByText('Waiting for Bob to accept the coin flip')).toBeVisible();
  await expect(bob.getByText('Alice proposes a coin flip for sides')).toBeVisible();
  await expect(button(bob, 'Accept')).toBeVisible();
  await expect(button(bob, 'Decline')).toBeVisible();
  await expect(sam.getByText('Alice proposed a coin flip')).toBeVisible();

  await button(bob, 'Accept').click();
  for (const p of [alice, bob, sam]) await expect(p.locator('.coin.spin')).toHaveCount(1);
  await expect(flipResult(sam)).toHaveText(/^🪙 (Alice|Bob) won the flip$/);
  const winnerName = (await flipResult(sam).textContent())!.match(/🪙 (\w+) won/)![1];
  const [winner, loser] = winnerName === 'Alice' ? [alice, bob] : [bob, alice];
  for (const p of [alice, bob]) await expect(flipResult(p)).toHaveText(`🪙 ${winnerName} won the flip`);

  await expect(button(winner, 'Play as Team A')).toBeVisible();
  await expect(button(winner, 'Play as Team B')).toBeVisible();
  for (const p of [loser, sam]) {
    await expect(p.getByText(`Waiting for ${winnerName} to choose a side`)).toBeVisible();
    await expect(p.getByRole('button', { name: /Play as Team/ })).toHaveCount(0);
  }

  await button(winner, 'Play as Team B').click();
  const loserName = winnerName === 'Alice' ? 'Bob' : 'Alice';
  for (const p of [alice, bob, sam]) {
    await expect(flipResult(p)).toHaveText(`🪙 ${winnerName} won the flip · chose Team B`);
    await expect(seat(p, 'B').locator('.seat-status')).toHaveText(winnerName);
    await expect(seat(p, 'A').locator('.seat-status')).toHaveText(loserName);
  }
  await ready(winner);
  await ready(loser);
  for (const p of [alice, bob, sam]) await expect(turn(p)).toBeVisible();
});

test('Ready is disabled while a flip is pending', async ({ page, player }) => {
  const { alice, bob } = await lobby(page, player);
  await pickSide(alice, 'A');
  await expect(readyButton(bob)).toBeEnabled();

  await button(alice, /Ask for a coin flip/).click();
  for (const p of [alice, bob]) await expect(readyButton(p)).toBeDisabled();
  await button(bob, 'Accept').click();
  await expect(flipResult(alice)).toHaveText(/won the flip$/);
  for (const p of [alice, bob]) await expect(readyButton(p)).toBeDisabled();

  const winnerName = (await flipResult(alice).textContent())!.match(/🪙 (\w+) won/)![1];
  await button(winnerName === 'Alice' ? alice : bob, 'Play as Team A').click();
  for (const p of [alice, bob]) await expect(readyButton(p)).toBeEnabled();
});

test('cancel and decline return to the normal lobby', async ({ page, player }) => {
  const { alice, bob } = await lobby(page, player);
  await button(alice, /Flip a coin/).click();
  await expect(bob.getByText('Alice proposes a coin flip for sides')).toBeVisible();
  await button(alice, 'Cancel').click();
  for (const p of [alice, bob]) {
    await expect(button(p, "I'll play Team A")).toBeVisible();
    await expect(flipText(p)).toHaveCount(0);
  }

  await button(alice, /Flip a coin/).click();
  await button(bob, 'Decline').click();
  for (const p of [alice, bob]) {
    await expect(button(p, "I'll play Team A")).toBeVisible();
    await expect(flipText(p)).toHaveCount(0);
  }
});

// Both Ready would start the draft, so one captain readies and the other proposes, in each direction
for (const readier of ['Alice', 'Bob'] as const) {
  test(`a flip after a hand pick overrides it and clears Ready (${readier} ready)`, async ({ page, player }) => {
    const { alice, bob } = await lobby(page, player);
    const [readyPage, proposer] = readier === 'Alice' ? [alice, bob] : [bob, alice];
    const accepter = proposer === alice ? bob : alice;
    await pickSide(alice, 'A');
    await ready(readyPage);
    await expect(seat(proposer, readier === 'Alice' ? 'A' : 'B').locator('.seat-badge')).toHaveText('Ready');

    await button(proposer, /Ask for a coin flip/).click();
    for (const p of [alice, bob]) {
      await expect(readyCount(p)).toHaveText('Waiting for captains · 0/2 ready');
      await expect(seat(p, 'A').locator('.seat-status')).toHaveText('Alice');
      await expect(seat(p, 'B').locator('.seat-status')).toHaveText('Bob');
      await expect(seat(p, readier === 'Alice' ? 'A' : 'B').locator('.seat-badge')).toHaveText('Not ready');
    }
    await button(accepter, 'Accept').click();
    await expect(flipResult(bob)).toHaveText(/won the flip$/);
    const winnerName = (await flipResult(bob).textContent())!.match(/🪙 (\w+) won/)![1];
    // Each winner takes the side the hand pick did not give them
    if (winnerName === 'Alice') await button(alice, 'Play as Team B').click();
    else await button(bob, 'Play as Team A').click();

    for (const p of [alice, bob]) {
      await expect(seat(p, 'A').locator('.seat-status')).toHaveText('Bob');
      await expect(seat(p, 'B').locator('.seat-status')).toHaveText('Alice');
    }
  });
}

test('one flip per lobby', async ({ page, player }) => {
  const { alice, bob } = await lobby(page, player);
  const { winner } = await flip(alice, bob);
  await button(winner, 'Play as Team A').click();
  for (const p of [alice, bob]) {
    await expect(flipResult(p)).toHaveText(/· chose Team A$/);
    await expect(readyButton(p)).toBeEnabled();
    await expect(proposeButtons(p)).toHaveCount(0);
  }
});

test("forfeit when the proposer's coin never arrives", async ({ page, player }) => {
  test.slow();
  const { alice, bob, sam } = await lobby(page, player);
  await button(alice, /Flip a coin/).click();
  await expect(bob.getByText('Alice proposes a coin flip for sides')).toBeVisible();

  // Alice's browser reveals as soon as it sees the accept, so it must lose its connection first
  await alice.context().setOffline(true);
  await button(bob, 'Accept').click();
  await alice.context().close();

  const countdown = /^Waiting for Alice's coin… (\d+)s · if it doesn't arrive, Bob wins the flip$/;
  const seconds = async (p: Page) => Number((await p.getByText(countdown).textContent())!.match(countdown)![1]);
  for (const p of [bob, sam]) await expect(p.getByText(countdown)).toBeVisible();
  const first = await seconds(bob);
  await expect.poll(() => seconds(bob)).toBeLessThan(first);
  await expect.poll(() => seconds(sam)).toBeLessThan(first);

  for (const p of [bob, sam]) {
    await expect(flipResult(p)).toHaveText("Alice's coin didn't arrive · Bob wins the flip", { timeout: 25_000 });
    await expect(p.locator('.coin')).toHaveCount(0);
  }
  await button(bob, 'Play as Team A').click();
  for (const p of [bob, sam]) {
    await expect(flipResult(p)).toHaveText("Alice's coin didn't arrive · Bob wins the flip · chose Team A");
    await expect(seat(p, 'A').locator('.seat-status')).toHaveText('Bob');
  }
});

test('Review Focus 1: the proposer reloading after the accept still reveals the coin', async ({ page, player, reopen }) => {
  const { alice, bob, sam } = await lobby(page, player);
  await button(alice, /Flip a coin/).click();
  await expect(bob.getByText('Alice proposes a coin flip for sides')).toBeVisible();
  // Offline, Alice's browser cannot reveal before the reload, so the reloaded page must do it from its stored secret
  await alice.context().setOffline(true);
  await button(bob, 'Accept').click();
  await expect(bob.getByText(/^Waiting for Alice's coin/)).toBeVisible();
  await alice.context().setOffline(false);
  const back = await reopen(alice);
  for (const p of [back, bob, sam]) await expect(flipResult(p)).toHaveText(/^🪙 (Alice|Bob) won the flip$/);
});

test('leaving before acceptance clears the flip; after acceptance it stays', async ({ page, player }) => {
  const first = await lobby(page, player);
  await button(first.alice, /Flip a coin/).click();
  await expect(first.bob.getByText('Alice proposes a coin flip for sides')).toBeVisible();
  await button(first.alice, 'Leave').click();
  await expect(first.bob.getByRole('heading', { name: 'Alice' })).toHaveCount(0);
  await expect(flipText(first.bob)).toHaveCount(0);
  await expect(first.bob.locator('.flip')).toBeHidden();

  const { alice, bob } = await lobby(page, player);
  const { winner, loser, loserName } = await flip(alice, bob);
  await button(winner, 'Play as Team A').click();
  await expect(flipResult(loser)).toHaveText(/· chose Team A$/);
  const result = (await flipResult(loser).textContent())!;

  await button(loser, 'Leave').click();
  await expect(seat(winner, 'B')).toContainText('open');
  await loser.getByRole('textbox', { name: 'Your name' }).fill(loserName);
  await button(loser, 'Join as captain').click();
  await expect(seat(winner, 'B').locator('.seat-status')).toHaveText(loserName);
  for (const p of [alice, bob]) {
    await expect(flipResult(p)).toHaveText(result);
    await expect(proposeButtons(p)).toHaveCount(0);
  }
});

test('the winner cannot leave before choosing, and can come back to choose', async ({ page, player }) => {
  const { url, alice, bob } = await lobby(page, player);
  const { winner, loser, winnerName } = await flip(alice, bob);
  await expect(button(winner, 'Play as Team A')).toBeVisible();
  await expect(button(winner, 'Leave')).toHaveCount(0);
  await expect(button(loser, 'Leave')).toBeVisible();

  const context = winner.context();
  await winner.close();
  await expect(loser.getByText(`Waiting for ${winnerName} to choose a side`)).toBeVisible();
  const back = await context.newPage();
  await back.goto(url);
  await expect(flipResult(back)).toHaveText(`🪙 ${winnerName} won the flip`);
  await expect(back.locator('.coin')).toHaveCount(1);
  await expect(back.locator('.coin.spin')).toHaveCount(0);
  await button(back, 'Play as Team B').click();
  for (const p of [back, loser]) {
    await expect(flipResult(p)).toHaveText(`🪙 ${winnerName} won the flip · chose Team B`);
    await expect(seat(p, 'B').locator('.seat-status')).toHaveText(winnerName);
  }
});

test('a browser loading an already-decided flip shows the static result', async ({ page, player }) => {
  const { url, alice, bob } = await lobby(page, player);
  const { winnerName } = await flip(alice, bob);

  const sam = await player();
  await watch(sam, url);
  await expect(flipResult(sam)).toHaveText(`🪙 ${winnerName} won the flip`);
  await expect(sam.locator('.coin')).toHaveCount(1);
  await expect(sam.locator('.coin.spin')).toHaveCount(0);
});
