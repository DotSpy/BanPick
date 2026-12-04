// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { Room } from '../src/room/room';
import { mountRoom } from '../src/room/view';
import { memoryDraftStore } from './memory-store';
import { items, makePreset, nationDivisions, sideTagging, step, seatRooms } from './fixtures';
import type { Preset } from '../src/model';

const flush = () => new Promise((r) => setTimeout(r, 0));

/** Both captains seated and ready, so the draft is running; the view is mounted for captain A. */
const drafting = async (preset: Preset) => {
  const { store } = memoryDraftStore();
  const mk = (uid: string) => new Room({ store, roomId: 'r', preset, uid, now: () => 1000 });
  const [a, b] = [mk('ua'), mk('ub')];
  await seatRooms(a, b);
  await a.setReady(true);
  await b.setReady(true);
  const root = document.createElement('div');
  mountRoom(root, a);
  return { a, b, root };
};

const tiles = (root: HTMLElement) => [...root.querySelectorAll('.items button')].map((b) => b.textContent);

describe('room header while drafting', () => {
  it('collapses to one line naming both captains', async () => {
    const { root } = await drafting(makePreset([step('A', 'ban', 'maps')]));

    expect(root.querySelector('.room-line')!.textContent).toBe('Test \u00b7 You are Captain A (Team A) \u00b7 vs Captain B (Team B)');
  });

  it('drops the lobby summary, state line and seat cards', async () => {
    const { root } = await drafting(makePreset([step('A', 'ban', 'maps')]));

    expect(root.querySelectorAll('.preset-summary, .room-state, .seat-card').length).toBe(0);
  });

  it('hides the name form once the draft has started', async () => {
    const { root } = await drafting(makePreset([step('A', 'ban', 'maps')]));

    expect(root.querySelector<HTMLElement>('form.name')!.hidden).toBe(true);
  });
});

describe('step numbers', () => {
  it('give the action bar, the timeline chip and the log entry the same step', async () => {
    const { a, root } = await drafting(makePreset([step('A', 'ban', 'maps'), step('B', 'pick', 'maps')]));

    await a.act('map-1');
    await flush();

    expect([
      root.querySelector<HTMLElement>('.turn')!.dataset.step,
      root.querySelector<HTMLElement>('.timeline li.current .tl-head')!.dataset.step,
      root.querySelector<HTMLElement>('.history li')!.dataset.step,
    ]).toEqual(['2', '2', '1']);
  });

  it('keep matching after a step was skipped for lack of options', async () => {
    const preset = makePreset([step('A', 'ban', 'maps'), step('B', 'ban', 'maps'), step('A', 'pick', 'divisions')]);
    preset.pools.maps.items = items('only');
    const { a, root } = await drafting(preset);

    await a.act('only');
    await flush();

    expect([
      root.querySelector<HTMLElement>('.turn')!.dataset.step,
      root.querySelector<HTMLElement>('.timeline li.skipped .tl-head')!.dataset.step,
      root.querySelector<HTMLElement>('.history li')!.dataset.step,
    ]).toEqual(['3', '2', '1']);
  });
});

describe('log', () => {
  it('is a collapsed section', async () => {
    const { a, root } = await drafting(makePreset([step('A', 'ban', 'maps'), step('B', 'pick', 'maps')]));

    await a.act('map-1');
    await flush();

    expect(root.querySelector<HTMLDetailsElement>('details.log')!.open).toBe(false);
  });
});

describe('turn timer', () => {
  it('shows the seconds left without a leading separator', async () => {
    const { root } = await drafting(makePreset([step('A', 'pick', 'maps', { timer: 30 })]));

    expect([root.querySelector('.timer')!.textContent, root.querySelector('.turn')!.textContent]).toEqual([expect.stringMatching(/^\d+s$/), expect.stringMatching(/to pick maps \d+s$/)]);
  });
});

const buttons = (el: Element) => [...el.querySelectorAll('button')].map((b) => b.textContent);
const press = (root: HTMLElement, name: string) => [...root.querySelectorAll('.filter-row button')].find((b) => b.textContent === name)!.dispatchEvent(new MouseEvent('click'));
const nations = (steps: Parameters<typeof makePreset>[0]) => {
  const preset = makePreset(steps, { tagging: sideTagging() });
  preset.pools.divisions.items = nationDivisions();
  return preset;
};

describe('item filter', () => {
  it('shows side tabs when the options carry two tag values', async () => {
    const { root } = await drafting(makePreset([step('A', 'pick', 'divisions')], { tagging: sideTagging() }));

    expect(buttons(root.querySelector('[aria-label="Filter by side"]')!)).toEqual(['All', 'nato', 'pact']);
  });

  it('hides the other side after choosing a tab', async () => {
    const { root } = await drafting(makePreset([step('A', 'pick', 'divisions')], { tagging: sideTagging() }));

    press(root, 'pact');

    expect(tiles(root)).toEqual(['gd', 'tank']);
  });

  it('shows one labelled row per item tag', async () => {
    const { root } = await drafting(nations([step('A', 'pick', 'divisions')]));

    expect([...root.querySelectorAll('.filter-row')].map((r) => [r.querySelector('.filter-key')!.textContent, r.querySelector('[role=group]')!.getAttribute('aria-label'), buttons(r)]))
      .toEqual([['Side', 'Filter by side', ['All', 'nato', 'pact']], ['Nation', 'Filter by nation', ['All', 'US', 'UK', 'USSR', 'DDR']]]);
  });

  it('filters by nation and marks the pressed button', async () => {
    const { root } = await drafting(nations([step('A', 'pick', 'divisions')]));

    press(root, 'UK');

    expect([tiles(root), [...root.querySelectorAll('[aria-pressed=true]')].map((b) => b.textContent)]).toEqual([['ranger'], ['All', 'UK']]);
  });

  it('filters by nation inside the side sections and drops a section left empty', async () => {
    const { a, root } = await drafting(nations([step('A', 'choose', 'side'), step('A', 'ban', 'divisions', { restrict: 'tag' })]));
    await a.act('nato');
    await flush();

    press(root, 'DDR');

    expect([[...root.querySelectorAll('.items-heading')].map((h) => h.textContent), tiles(root)]).toEqual([['PACT · this step'], ['tank']]);
  });

  it('keeps every nation and greys the other side', async () => {
    const { root } = await drafting(nations([step('A', 'pick', 'divisions')]));

    press(root, 'nato');

    const row = [...root.querySelectorAll<HTMLButtonElement>('[aria-label="Filter by nation"] button')];
    expect([row.map((b) => b.textContent), row.map((b) => b.disabled)]).toEqual([['All', 'US', 'UK', 'USSR', 'DDR'], [false, false, false, true, true]]);
  });

  it('draws the preset tag row as a switch and other rows as pills', async () => {
    const { root } = await drafting(nations([step('A', 'pick', 'divisions')]));

    expect([...root.querySelectorAll('.filter-row [role=group]')].map((g) => g.className)).toEqual(['faction-tabs switch', 'faction-tabs pills']);
  });

  it('draws the first row as the switch when the preset has no main tag', async () => {
    const preset = nations([step('A', 'pick', 'divisions')]);
    preset.tagging = { assignment: 'none' };
    const { root } = await drafting(preset);

    expect([...root.querySelectorAll('.filter-row [role=group]')].map((g) => g.className)).toEqual(['faction-tabs switch', 'faction-tabs pills']);
  });

  const fading = (root: HTMLElement) => [...root.querySelectorAll('.items button.fade-in')].map((b) => b.textContent);

  it('fades in only the tiles a filter button brings back, not on a live update', async () => {
    const { a, root } = await drafting(nations([step('A', 'pick', 'divisions')]));

    press(root, 'UK');
    const narrowed = fading(root);
    press(root, 'All');
    const widened = fading(root);
    await a.select('ranger');
    await flush();

    expect([narrowed, widened, fading(root)]).toEqual([[], ['cav', 'gd', 'tank'], []]);
  });

  it('does not fade tiles that stay while typing a search', async () => {
    const { root } = await drafting(nations([step('A', 'pick', 'divisions')]));
    const search = root.querySelector<HTMLInputElement>('.filter input')!;
    const type = (text: string) => {
      search.value = text;
      search.dispatchEvent(new Event('input'));
    };

    type('ra');
    const typed = fading(root);
    type('');

    expect([typed, fading(root)]).toEqual([[], ['cav', 'gd', 'tank']]);
  });

  it('keeps the side tag as the switch on a step that lists one side only', async () => {
    const preset = nations([step('A', 'pick', 'divisions')]);
    preset.tagging = { assignment: 'none' };
    preset.pools.divisions.items = nationDivisions().filter((i) => i.tags.side === 'pact');
    const { root } = await drafting(preset);

    expect([...root.querySelectorAll('.filter-row [role=group]')].map((g) => g.className)).toEqual(['faction-tabs pills']);
  });

  it('moves focus to All when the focused value comes back greyed', async () => {
    const { root } = await drafting(nations([step('A', 'pick', 'divisions')]));
    document.body.append(root);
    [...root.querySelectorAll<HTMLButtonElement>('[aria-label="Filter by nation"] button')].find((b) => b.textContent === 'USSR')!.focus();

    press(root, 'nato');

    expect([document.activeElement?.textContent, document.activeElement?.closest('[role=group]')?.getAttribute('aria-label')]).toEqual(['All', 'Filter by nation']);
    root.remove();
  });

  it('clears a nation choice when the side changes, so it does not come back', async () => {
    const { root } = await drafting(nations([step('A', 'pick', 'divisions')]));

    press(root, 'UK');
    press(root, 'pact');
    press(root, 'All');

    expect(tiles(root)).toEqual(['cav', 'ranger', 'gd', 'tank']);
  });

  it('has no filter for a short list without tags', async () => {
    const { root } = await drafting(makePreset([step('A', 'ban', 'maps')]));

    expect(root.querySelector('.filter')).toBeNull();
  });

  it('searches a long list by name', async () => {
    const many = makePreset([step('A', 'ban', 'maps')]);
    many.pools.maps.items = items(...Array.from({ length: 14 }, (_, i) => `m${i + 1}`));
    const { root } = await drafting(many);
    const search = root.querySelector<HTMLInputElement>('.filter input')!;

    search.value = 'm13';
    search.dispatchEvent(new Event('input'));

    expect(tiles(root)).toEqual(['m13']);
  });
});
