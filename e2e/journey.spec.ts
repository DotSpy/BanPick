import type { Page } from '@playwright/test';
import { finished, history, results, tile, turn } from './support/room';
import { expect, test } from './support/test';

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });

async function setStep(page: Page, n: number, team: 'A' | 'B', action: 'ban' | 'pick') {
  await button(page, `Edit step ${n}`).click();
  await page.getByRole('combobox', { name: `Step ${n} team` }).selectOption(team);
  await page.getByRole('combobox', { name: `Step ${n} action` }).selectOption(action);
  await expect(page.locator('.step-summary').nth(n - 1)).toHaveText(`#${n} · Team ${team} · ${action} 1 from items`);
}

async function join(page: Page, name: string) {
  await page.getByRole('textbox', { name: 'Your name' }).fill(name);
  await button(page, 'Join as captain').click();
  await expect(page.getByRole('heading', { name: `${name} (you)` })).toBeVisible();
}

test('a host builds a preset, shares the room and two captains draft it to the results', async ({ page, player }) => {
  await page.goto('/');
  await page.getByRole('tab', { name: 'Preset builder' }).click();
  const name = page.getByRole('textbox', { name: 'Preset name' });
  await name.fill('Journey draft');
  await name.press('Enter');
  await page.locator('summary[aria-label="items pool actions"]').click();
  await button(page, 'Paste list').click();
  await page.getByRole('textbox', { name: 'items items list' }).fill('Alpha\nBravo');
  await button(page, 'Add items').click();
  await button(page, 'Add step').click();
  await button(page, 'Add step').click();
  await button(page, 'Add step').click();
  await setStep(page, 1, 'A', 'ban');
  await setStep(page, 2, 'B', 'ban');
  await setStep(page, 3, 'A', 'pick');
  await setStep(page, 4, 'B', 'pick');
  await button(page, 'Save').click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved. Share these links:' })).toBeVisible();

  const popup = page.waitForEvent('popup');
  await button(page, 'Create room').click();
  const alice = await popup;
  await join(alice, 'Alice');
  await button(alice, 'Copy link').click();
  const link = await alice.evaluate(() => navigator.clipboard.readText());

  const [bob, sam] = await Promise.all([player(), player()]);
  await bob.goto(link);
  await join(bob, 'Bob');
  await sam.goto(link);
  await button(sam, 'Watch').click();
  await expect(sam.getByText('You are watching')).toBeVisible();
  const all = [alice, bob, sam];

  await button(alice, /Flip a coin/).click();
  await button(bob, 'Accept').click();
  const flip = sam.locator('.flip-result');
  await expect(flip).toHaveText(/^🪙 (Alice|Bob) won the flip$/);
  const winnerName = (await flip.textContent())!.includes('Alice') ? 'Alice' : 'Bob';
  const [first, second, secondName] = winnerName === 'Alice' ? [alice, bob, 'Bob'] : [bob, alice, 'Alice'];
  await button(first, 'Play as Team A').click();
  for (const p of all) await expect(p.locator('.flip-result')).toHaveText(`🪙 ${winnerName} won the flip · chose Team A`);
  await button(first, 'Ready').click();
  await button(second, 'Ready').click();

  const steps: [Page, string, string][] = [
    [first, `${winnerName} to ban items`, 'Item 1'],
    [second, `${secondName} to ban items`, 'Alpha'],
    [first, `${winnerName} to pick items`, 'Bravo'],
    [second, `${secondName} to pick items`, 'Item 2'],
  ];
  for (const [actor, line, item] of steps) {
    for (const p of all) await expect(turn(p)).toHaveText(line);
    await tile(actor, item).click();
    await button(actor, `Confirm ${item}`).click();
  }

  const log = [`${winnerName}: ban Item 1`, `${secondName}: ban Alpha`, `${winnerName}: pick Bravo`, `${secondName}: pick Item 2`];
  for (const p of all) {
    await expect(finished(p)).toBeVisible();
    await expect(results(p, 'A')).toContainText('Bravo');
    await expect(results(p, 'B')).toContainText('Item 2');
    await expect(await history(p)).toHaveText(log);
  }
});
