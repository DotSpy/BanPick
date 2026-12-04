import type { Page } from '@playwright/test';
import type { PlayStep, Preset, Step } from '../src/model';
import { items, presets } from './support/presets';
import { expect, test } from './support/test';

const team = (t: 'A' | 'B', action: PlayStep['action'], pool: string, rest: Partial<PlayStep> = {}): PlayStep => ({ team: t, action, pool, count: 1, ...rest });

const draft = (name: string, pools: Preset['pools'], steps: Step[], extra: Partial<Preset> = {}): Preset => ({
  version: 1,
  name,
  tagging: { assignment: 'none' },
  pools,
  steps,
  pauses: { between: false },
  ...extra,
});

const heroes = (n: number, steps: Step[] = [team('A', 'ban', 'heroes')]) => draft('Builder test', { heroes: { items: items('h', n) } }, steps);

const bar = (page: Page) => page.locator('.bar-note');
const stepRows = (page: Page) => page.locator('ol.steps > li');
const summaries = (page: Page) => page.locator('.step-summary');
const errors = (page: Page) => page.locator('ul.errors li');
const rawBox = (page: Page) => page.getByRole('textbox', { name: 'Preset JSON' });
const nameBox = (page: Page) => page.getByRole('textbox', { name: 'Preset name' });
const poolHead = (page: Page, pool: string) => page.getByRole('button', { name: new RegExp(`^(Expand|Collapse) pool ${pool}$`) });

async function openBuilder(page: Page) {
  await page.goto('/');
  await page.getByRole('tab', { name: 'Preset builder' }).click();
  await expect(nameBox(page)).toBeVisible();
}

async function openRaw(page: Page) {
  if (!(await page.locator('details.json-adv').evaluate((d: HTMLDetailsElement) => d.open))) await page.getByText('Preset JSON (advanced)').click();
}

/** Replaces the whole form with `preset` through the raw JSON editor. */
async function loadRaw(page: Page, preset: Preset | string) {
  await openRaw(page);
  await page.getByRole('button', { name: 'Edit raw' }).click();
  await rawBox(page).fill(typeof preset === 'string' ? preset : JSON.stringify(preset));
  await page.keyboard.press('Tab');
}

async function openWith(page: Page, preset: Preset) {
  await openBuilder(page);
  await loadRaw(page, preset);
  await expect(nameBox(page)).toHaveValue(preset.name);
  await expect(stepRows(page)).toHaveCount(preset.steps.length);
}

async function save(page: Page): Promise<string> {
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved. Share these links:' })).toBeVisible();
  const link = await page.getByRole('textbox', { name: 'Room link link' }).inputValue();
  return link.split('/').pop()!;
}

const clipboard = (page: Page) => page.evaluate(() => navigator.clipboard.readText());

/** Commits a text or number field the way a user does, with Enter. */
async function commit(page: Page, label: string, value: string) {
  const field = page.getByRole(/^\d/.test(value) ? 'spinbutton' : 'textbox', { name: label });
  await field.click();
  await field.fill(value);
  await field.press('Enter');
  return field;
}

async function addItems(page: Page, pool: string, names: string[]) {
  await page.locator(`summary[aria-label="${pool} pool actions"]`).click();
  await page.getByRole('button', { name: 'Paste list' }).click();
  await page.getByRole('textbox', { name: `${pool} items list` }).fill(names.join('\n'));
  await page.getByRole('button', { name: 'Add items' }).click();
}

test('create a preset from scratch and save it', async ({ page }) => {
  await openBuilder(page);
  await commit(page, 'Preset name', 'Scratch preset');
  await page.getByRole('button', { name: 'Add pool' }).click();
  await addItems(page, 'pool-2', ['Alpha', 'Bravo', 'Charlie']);
  await expect(poolHead(page, 'pool-2')).toContainText('pool-2 · 3 items');

  await page.getByRole('button', { name: 'Add step' }).click();
  await page.getByRole('button', { name: 'Add step' }).click();
  await expect(stepRows(page)).toHaveCount(3);
  await page.getByRole('button', { name: 'Edit step 2' }).click();
  await page.getByRole('combobox', { name: 'Step 2 team' }).selectOption('B');
  await page.getByRole('combobox', { name: 'Step 2 action' }).selectOption('pick');
  await page.getByRole('combobox', { name: 'Step 2 pool' }).selectOption('pool-2');
  await expect(summaries(page).nth(1)).toHaveText('#2 · Team B · pick 1 from pool-2');
  await page.getByRole('button', { name: 'Edit step 3' }).click();
  await page.getByRole('combobox', { name: 'Step 3 pool' }).selectOption('pool-2');
  await expect(summaries(page).nth(2)).toHaveText('#3 · Team A · ban 1 from pool-2');
  await expect(bar(page)).toHaveText('Unsaved changes');

  const presetId = await save(page);
  await expect(bar(page)).toHaveText('Saved just now');
  await expect(page.getByRole('textbox', { name: 'Room link link' })).toBeVisible();

  const popup = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Create room' }).click();
  const room = await popup;
  await expect(room).toHaveURL(new RegExp(`#room/[^/]+/${presetId}$`));
});

test('every step field takes focus and typed input', async ({ page }) => {
  await openWith(page, draft('Fields', { a: { items: items('a', 4) }, b: { items: items('b', 4) } }, [team('A', 'ban', 'a')]));
  await page.getByRole('button', { name: 'Edit step 1' }).click();
  const editor = page.locator('.step-edit');
  const summary = summaries(page).first();

  const team1 = page.getByRole('combobox', { name: 'Step 1 team' });
  await team1.click();
  await team1.selectOption('B');
  await expect(summary).toHaveText('#1 · Team B · ban 1 from a');
  await expect(team1).toBeFocused();

  const action = page.getByRole('combobox', { name: 'Step 1 action' });
  await action.click();
  await action.selectOption('pick');
  await expect(summary).toHaveText('#1 · Team B · pick 1 from a');
  await expect(action).toBeFocused();

  const pool = page.getByRole('combobox', { name: 'Step 1 pool' });
  await pool.click();
  await pool.selectOption('b');
  await expect(summary).toHaveText('#1 · Team B · pick 1 from b');
  await expect(pool).toBeFocused();

  const count = await commit(page, 'Step 1 count', '2');
  await expect(summary).toHaveText('#1 · Team B · pick 2 from b');
  await expect(count).toBeFocused();

  const timer = await commit(page, 'Step 1 timer in seconds (0 = no timer)', '30');
  await expect(summary).toHaveText('#1 · Team B · pick 2 from b · 30s');
  await expect(timer).toBeFocused();

  const blind = page.getByRole('checkbox', { name: 'Blind' });
  await blind.click();
  await expect(summary).toHaveText('#1 · Team B · pick 2 from b · 30s · blind');
  await expect(blind).toBeChecked();
  await expect(blind).toBeFocused();

  const random = page.getByRole('checkbox', { name: 'Step 1 allows random' });
  await random.click();
  await expect(summary).toHaveText('#1 · Team B · pick 2 from b · 30s · blind · random');
  await expect(random).toBeChecked();
  await expect(random).toBeFocused();
  await expect(editor).toBeVisible();
});

test('reorder, duplicate and remove steps', async ({ page }) => {
  const timers = [10, 20, 30, 40];
  await openWith(page, heroes(6, timers.map((timer) => team('A', 'ban', 'heroes', { timer }))));
  const expectOrder = async (order: number[]) =>
    expect(summaries(page)).toHaveText(order.map((t, i) => `#${i + 1} · Team A · ban 1 from heroes · ${t}s`));

  await expectOrder([10, 20, 30, 40]);
  await page.getByRole('button', { name: 'Move step 2 up' }).click();
  await expectOrder([20, 10, 30, 40]);

  await stepRows(page).nth(2).locator('.handle').dragTo(stepRows(page).nth(0), { targetPosition: { x: 20, y: 2 } });
  await expectOrder([30, 20, 10, 40]);

  await page.getByRole('button', { name: 'Duplicate step 1' }).click();
  await expectOrder([30, 30, 20, 10, 40]);

  await page.getByRole('button', { name: 'Remove step 2' }).click();
  await expectOrder([30, 20, 10, 40]);
});

test('quick fill alternate, mirror and repeat', async ({ page }) => {
  await openWith(page, heroes(6));
  await page.getByRole('button', { name: 'Remove step 1' }).click();
  await expect(stepRows(page)).toHaveCount(0);

  await page.getByText('Quick fill', { exact: true }).click();
  await commit(page, 'Quick fill steps', '4');
  await page.getByRole('button', { name: 'Alternate A/B' }).click();
  const teams = () => summaries(page).evaluateAll((els) => els.map((e) => /Team (\w)/.exec(e.textContent!)![1]));
  await expect.poll(teams).toEqual(['A', 'B', 'A', 'B']);

  await page.getByRole('button', { name: 'Mirror' }).click();
  await expect.poll(teams).toEqual(['A', 'B', 'A', 'B', 'A']);

  await commit(page, 'Quick fill steps', '2');
  await page.getByRole('button', { name: /Repeat/ }).click();
  await expect.poll(teams).toEqual(['A', 'B', 'A', 'B', 'A', 'A', 'A']);
});

test('a step that needs more items than its pool warns', async ({ page }) => {
  await openWith(page, heroes(3));
  const note = page.getByRole('note').filter({ hasText: 'steps up to here need' });
  await expect(note).toHaveCount(0);
  await page.getByRole('button', { name: 'Edit step 1' }).click();
  await commit(page, 'Step 1 count', '10');
  await expect(note).toHaveText('Pool "heroes" has 3 items, but the steps up to here need 10.');
});

test('invalid preset disables Save with the reason', async ({ page }) => {
  await openWith(page, heroes(3));
  const saveButton = page.getByRole('button', { name: 'Save', exact: true });
  await expect(saveButton).toBeEnabled();

  await commit(page, 'Preset name', ' ');
  await expect(bar(page)).toHaveText('Enter a preset name to save');
  await expect(saveButton).toBeDisabled();
  await commit(page, 'Preset name', 'Named again');
  await expect(saveButton).toBeEnabled();

  await page.getByRole('button', { name: 'Edit step 1' }).click();
  await page.getByRole('combobox', { name: 'Step 1 action' }).selectOption('choose');
  await expect(errors(page).first()).toBeVisible();
  const count = await errors(page).count();
  await expect(bar(page)).toHaveText(`Fix ${count} error${count === 1 ? '' : 's'} to save`);
  await expect(saveButton).toBeDisabled();
  await expect(errors(page).filter({ hasText: /^steps\[0\]\.action: "choose" needs tagging/ })).toHaveCount(1);
});

test('pool table: one open at a time, filter, pages, edit a row', async ({ page }) => {
  await openWith(page, draft('Pools', { heroes: { items: items('h', 1) }, maps: { items: items('m', 3) } }, [team('A', 'ban', 'maps')]));
  await poolHead(page, 'heroes').click();
  await addItems(page, 'heroes', Array.from({ length: 119 }, (_, i) => `Hero ${i + 2}`));
  const rows = page.locator('section.pool.open li.row.item');
  await expect(poolHead(page, 'heroes')).toContainText('heroes · 120 items');
  await expect(rows).toHaveCount(50);
  await page.getByRole('button', { name: 'Show 50 more (70 left)' }).click();
  await expect(rows).toHaveCount(100);
  await expect(page.getByRole('button', { name: 'Show 20 more (20 left)' })).toBeVisible();

  await page.getByRole('searchbox', { name: 'Filter heroes items' }).fill('hero 12');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('Hero 12');
  await expect(rows.nth(1)).toContainText('Hero 120');

  await expect(poolHead(page, 'maps')).toHaveAttribute('aria-expanded', 'false');
  await poolHead(page, 'maps').click();
  await expect(poolHead(page, 'maps')).toHaveAttribute('aria-expanded', 'true');
  await expect(poolHead(page, 'heroes')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('section.pool.open')).toHaveCount(1);

  await page.getByRole('button', { name: 'Edit maps item 1' }).click();
  await commit(page, 'maps item 1 id', 'm-edited');
  await commit(page, 'maps item 1 name', 'Edited map');
  await commit(page, 'maps item 1 tags', 'side=nato, size=big');
  await commit(page, 'maps item 1 image link', 'https://example.com/map.png');
  await page.getByRole('button', { name: 'Done' }).click();
  const row = rows.first();
  await expect(row.locator('.item-id')).toHaveText('m-edited');
  await expect(row.locator('.item-name')).toHaveText('Edited map');
  await expect(row.locator('.tag-chip')).toHaveText(['side: nato', 'size: big']);
  await expect(row.locator('.thumb img, .thumb .icon-fallback')).toHaveCount(1);
});

test('import CSV and JSON skips existing ids; export copies JSON', async ({ page }) => {
  await openWith(page, heroes(2));
  await poolHead(page, 'heroes').click();
  const count = () => expect(poolHead(page, 'heroes'));
  const picker = page.getByLabel('Import heroes items file');

  const csv = ['n1,NATO One,"side=nato, role=tank",https://example.com/n1.png', 'h1,Duplicate,,', 'n2,NATO Two'].join('\n');
  await picker.setInputFiles({ name: 'items.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await count().toContainText('heroes · 4 items');
  const nato = page.locator('section.pool.open li.row.item', { hasText: 'NATO One' });
  await expect(nato.locator('.tag-chip')).toHaveText(['side: nato', 'role: tank']);
  await expect(page.locator('section.pool.open li.row.item', { hasText: 'Duplicate' })).toHaveCount(0);

  const json = JSON.stringify([{ id: 'h2', name: 'Again' }, { id: 'j1', name: 'Json One' }, { id: 'j2', name: 'Json Two', tags: { side: 'pact' } }]);
  await page.getByLabel('Import heroes items file').setInputFiles({ name: 'items.json', mimeType: 'application/json', buffer: Buffer.from(json) });
  await count().toContainText('heroes · 6 items');

  await page.locator('summary[aria-label="heroes pool actions"]').click();
  await page.getByRole('button', { name: 'Export' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'heroes items copied as JSON.' })).toBeVisible();
  const exported = JSON.parse(await clipboard(page));
  expect(exported.map((i: { id: string }) => i.id)).toEqual(['h1', 'h2', 'n1', 'n2', 'j1', 'j2']);
  expect(exported[2]).toMatchObject({ name: 'NATO One', tags: { side: 'nato', role: 'tank' }, image: 'https://example.com/n1.png' });
  expect(exported[5]).toMatchObject({ name: 'Json Two', tags: { side: 'pact' } });
});

test('scope and size chips change the pool', async ({ page }) => {
  await openWith(page, heroes(3));
  await page.getByRole('combobox', { name: 'heroes scope' }).selectOption('shared');
  await page.getByRole('combobox', { name: 'heroes icon size' }).selectOption('large');
  await openRaw(page);
  await expect.poll(async () => JSON.parse(await rawBox(page).inputValue()).pools.heroes).toMatchObject({ scope: 'shared', iconSize: 'large' });
});

test('tag value image link previews and rejects non-https', async ({ page }) => {
  await openWith(page, presets.sides);
  await expect(errors(page)).toHaveCount(0);
  const link = 'nato image link';

  await commit(page, link, 'https://example.com/nato.png');
  await expect(page.getByRole('textbox', { name: link })).toHaveValue('https://example.com/nato.png');
  await expect(page.locator('ul.side-values li', { hasText: 'nato' }).locator('img, .icon-fallback')).toHaveCount(1);
  await expect(errors(page)).toHaveCount(0);

  await commit(page, link, 'http://example.com/nato.png');
  await expect(errors(page).filter({ hasText: /^tagging\.images/ })).toHaveCount(1);
});

test('draft order chips follow the steps and scroll to them', async ({ page }) => {
  await openWith(page, presets.basic);
  const chips = page.locator('.order .chip');
  await expect(chips).toHaveCount(4);

  await page.getByRole('button', { name: 'Add step' }).click();
  await expect(chips).toHaveCount(5);
  await page.getByRole('button', { name: 'Remove step 5' }).click();
  await expect(chips).toHaveCount(4);

  await page.getByRole('button', { name: /^Turn 3:/ }).click();
  await expect(stepRows(page).nth(2)).toHaveClass(/\bhl\b/);
  await expect(stepRows(page).nth(0)).not.toHaveClass(/\bhl\b/);
});

test('raw JSON: invalid keeps the form, valid replaces it; Copy JSON', async ({ page }) => {
  await openWith(page, heroes(3));
  await loadRaw(page, '{ not json');
  await expect(page.getByRole('alert')).toContainText('Not valid JSON');
  await expect(nameBox(page)).toHaveValue('Builder test');
  await expect(stepRows(page)).toHaveCount(1);

  const replacement = draft('Replaced', { maps: { items: items('m', 3) } }, [team('A', 'pick', 'maps'), team('B', 'pick', 'maps')]);
  await rawBox(page).fill(JSON.stringify(replacement));
  await page.keyboard.press('Tab');
  await expect(nameBox(page)).toHaveValue('Replaced');
  await expect(stepRows(page)).toHaveCount(2);
  await expect(page.locator('.json-error')).toHaveText('');

  await page.getByRole('button', { name: 'Copy JSON' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'JSON copied.' })).toBeVisible();
  const copied = JSON.parse(await clipboard(page));
  expect(copied).toEqual(JSON.parse(await rawBox(page).inputValue()));
  expect(copied).toMatchObject({ name: 'Replaced', steps: [{ team: 'A', action: 'pick' }, { team: 'B', action: 'pick' }] });
});

test('Reset', async ({ page }) => {
  await openBuilder(page);
  await commit(page, 'Preset name', 'Kept name');
  await save(page);
  await commit(page, 'Preset name', 'Scribble');
  await expect(bar(page)).toHaveText('Unsaved changes');
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(nameBox(page)).toHaveValue('Kept name');
  await expect(page.getByRole('button', { name: 'Reset', exact: true })).toBeDisabled();
});

test('copy preset link: short while saved, long after an edit; both open the preset elsewhere', async ({ page, player }) => {
  await openBuilder(page);
  await commit(page, 'Preset name', 'Shared preset');
  const presetId = await save(page);

  await page.getByRole('button', { name: 'Copy preset link' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Preset link copied.' })).toBeVisible();
  const short = await clipboard(page);
  expect(short.endsWith(`#preset/${presetId}`)).toBe(true);

  await commit(page, 'Preset name', 'Shared preset edited');
  await expect(bar(page)).toHaveText('Unsaved changes');
  await page.getByRole('button', { name: 'Copy preset link' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'save first for a short link' })).toBeVisible();
  const long = await clipboard(page);
  expect(new URL(long).hash).toMatch(/^#[A-Za-z0-9_-]+$/);
  expect(long).not.toContain('preset/');

  for (const [url, name] of [[short, 'Shared preset'], [long, 'Shared preset edited']]) {
    const other = await player();
    await other.goto(url);
    await expect(other.locator('.preset-preview h3')).toHaveText(name);
    await other.getByRole('button', { name: 'Edit copy' }).click();
    await expect(nameBox(other)).toHaveValue(name);
  }
});

test('Quick Start launches the edited shared copy without changing the original', async ({ page, player }) => {
  await openBuilder(page);
  await commit(page, 'Preset name', 'Original shared preset');
  const original = await save(page);
  const other = await player();
  await other.goto(`/#preset/${original}`);
  await other.getByRole('button', { name: 'Edit copy' }).click();
  await commit(other, 'Preset name', 'Edited shared preset');
  await other.getByRole('tab', { name: 'Quick Start' }).click();
  await expect(other.locator('.preset-preview h3')).toHaveText('Edited shared preset');
  await other.getByRole('button', { name: 'Start draft' }).click();
  await expect(other).toHaveURL(/#room\/[^/]+\/[^/]+$/);
  expect(new URL(other.url()).hash.split('/').at(-1)).not.toBe(original);
  await expect(other).toHaveTitle('Edited shared preset · BanPick');
  await page.goto(`/#preset/${original}`);
  await expect(page.locator('.preset-preview h3')).toHaveText('Original shared preset');
});

test('another browser can edit a saved preset only as a copy', async ({ page, player }) => {
  await openBuilder(page);
  await commit(page, 'Preset name', 'Owner preset');
  const presetId = await save(page);
  const url = `/#preset/${presetId}`;

  const other = await player();
  await other.goto(url);
  await other.getByRole('button', { name: 'Edit copy' }).click();
  await expect(nameBox(other)).toHaveValue('Owner preset');
  await commit(other, 'Preset name', 'Copy by someone else');
  const copyId = await save(other);
  expect(copyId).not.toBe(presetId);

  const again = await page.context().newPage();
  await again.goto(url);
  await expect(again.locator('.preset-preview h3')).toHaveText('Owner preset');
});

test('the builder fits a 390px phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openWith(page, heroes(6));
  const m = await page.evaluate(() => {
    const tabs = document.querySelector('.tablist')!;
    return {
      pageWidth: document.documentElement.scrollWidth,
      summary: document.querySelector('.step-summary')!.getBoundingClientRect().width,
      tabsScroll: tabs.scrollWidth - tabs.clientWidth,
      bar: document.querySelector('.builder-bar')!.getBoundingClientRect().height,
      tallest: Math.max(...[...document.querySelectorAll('.bar-actions button')].map((b) => b.getBoundingClientRect().height)),
    };
  });
  expect(m.pageWidth).toBeLessThanOrEqual(390);
  expect(m.summary).toBeGreaterThan(250);
  expect(m.tabsScroll).toBeLessThanOrEqual(1);
  expect(m.tallest).toBeLessThan(50);
  expect(m.bar).toBeLessThan(160);

  await page.locator('summary[aria-label="heroes pool actions"]').click();
  const menu = (await page.locator('.menu-list').boundingBox())!;
  expect([menu.x >= 0, menu.x + menu.width <= 390]).toEqual([true, true]);

  const row = await page.evaluate(() => {
    const head = document.querySelector('.step-head')!.getBoundingClientRect();
    const last = document.querySelector('.step-head > button:last-child')!.getBoundingClientRect();
    return Math.round(head.right - last.right);
  });
  expect(row).toBeLessThan(16);

  await page.keyboard.press('Escape');
  await save(page);
  await expect(page.getByRole('button', { name: 'Create room' })).toBeVisible();
  const after = await page.evaluate(() => ({
    pageWidth: document.documentElement.scrollWidth,
    tallest: Math.max(...[...document.querySelectorAll('.bar-actions button')].map((b) => Math.round(b.getBoundingClientRect().height))),
    bar: document.querySelector('.builder-bar')!.getBoundingClientRect().height,
  }));
  expect(after.pageWidth).toBeLessThanOrEqual(390);
  expect(after.tallest).toBeLessThan(50);
  expect(after.bar).toBeLessThan(160);
});

test('a long pool id wraps instead of widening a 390px phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const id = 'averyveryverylongpoolidentifierwithoutanyspacesatallinside';
  await openWith(page, draft('Builder test', { [id]: { items: items('h', 6) } }, [team('A', 'ban', id)]));
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('the builder fits a 390px phone with a wide font', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openWith(page, heroes(6));
  await page.addStyleTag({ content: "#app, #app * { font-family: Verdana, 'DejaVu Sans', sans-serif !important; }" });
  const m = await page.evaluate(() => {
    const t = document.querySelector('.tablist')!;
    const tallest = Math.max(...[...document.querySelectorAll('.bar-actions button')].map((b) => b.getBoundingClientRect().height));
    return { tabsScroll: t.scrollWidth - t.clientWidth, pageWidth: document.documentElement.scrollWidth, squeezed: tallest >= 50 };
  });
  expect(m).toEqual({ tabsScroll: 0, pageWidth: 390, squeezed: false });
});
