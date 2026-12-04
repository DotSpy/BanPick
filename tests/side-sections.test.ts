// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import type { PlayStep, Step } from '../src/model';
import { Room } from '../src/room/room';
import { mountRoom } from '../src/room/view';
import { memoryDraftStore } from './memory-store';
import { makePreset, sideTagging, step, seatRooms } from './fixtures';

const flush = () => new Promise((r) => setTimeout(r, 0));
const sideBan = (team: 'A' | 'B', extra: Partial<PlayStep> = {}) => step(team, 'ban', 'divisions', { restrict: 'tag', ...extra });

/** Both captains seated, A has chosen NATO, so A bans PACT divisions and B bans NATO ones. */
const sided = async (steps: Step[] = [step('A', 'choose', 'side'), sideBan('A'), sideBan('B'), step('A', 'pick', 'maps')]) => {
  const { store } = memoryDraftStore();
  const preset = makePreset(steps, { tagging: sideTagging() });
  const room = (uid: string) => new Room({ store, roomId: 'r', preset, uid, now: () => 1000 });
  const [a, b] = [room('ua'), room('ub')];
  await seatRooms(a, b);
  await a.setReady(true);
  await b.setReady(true);
  await a.act('nato');
  const mount = async (r: Room) => {
    const root = document.createElement('div');
    mountRoom(root, r);
    await flush();
    return root;
  };
  return { a, b, mount };
};
const headings = (root: HTMLElement) => [...root.querySelectorAll('.items-heading')].map((x) => x.textContent);
const tile = (root: HTMLElement, name: string) => [...root.querySelectorAll<HTMLButtonElement>('.items button')].find((b) => b.querySelector('.tile-name')?.textContent === name)!;
const tabs = (root: HTMLElement) => [...root.querySelectorAll<HTMLButtonElement>('button.tab')];

describe('whole pool in side sections', () => {
  it('shows both sides with the captain ban side first', async () => {
    const { a, mount } = await sided();

    expect(headings(await mount(a))).toEqual(['PACT · this step', 'NATO · not this step']);
  });

  it('puts the step side first while the opponent bans', async () => {
    const { a, mount } = await sided();
    await a.act('gd');

    expect(headings(await mount(a))).toEqual(['NATO · this step', 'PACT · not this step']);
  });

  it('greys the other side, keeping its ban cross', async () => {
    const { a, mount } = await sided();
    await a.act('gd');
    const root = await mount(a);

    expect([tile(root, 'tank').disabled, tile(root, 'tank').classList.contains('off-side'), tile(root, 'gd').classList.contains('banned')]).toEqual([true, true, true]);
  });

  it('does not select an other-side tile on click', async () => {
    const { a, mount } = await sided();
    const root = await mount(a);
    const select = vi.spyOn(a, 'select');

    tile(root, 'cav').click();

    expect(select).not.toHaveBeenCalled();
  });

  it('keeps the side tabs in pool order on every step', async () => {
    const { a, mount } = await sided();
    const root = await mount(a);
    const order = () => tabs(root).map((t) => t.textContent);
    const first = order();
    await a.act('gd');
    await flush();

    expect([first, order()]).toEqual([['All', 'nato', 'pact'], ['All', 'nato', 'pact']]);
  });

  it('shows only the chosen side section', async () => {
    const { a, mount } = await sided();
    const root = await mount(a);

    tabs(root).find((t) => t.textContent === 'nato')!.click();
    await flush();

    expect(headings(root)).toEqual(['NATO · not this step']);
  });

  it('hides the opponent blind pick on the other side', async () => {
    const sidePick = (team: 'A' | 'B', extra: Partial<PlayStep> = {}) => step(team, 'pick', 'divisions', { restrict: 'tag', ...extra });
    const { a, b, mount } = await sided([step('A', 'choose', 'side'), sidePick('B', { blind: true, reveal: 'end' }), sidePick('A')]);
    await b.act('gd');
    const gd = tile(await mount(a), 'gd');

    expect([gd.className.split(' ').filter((c) => c !== 'tile-medium'), gd.querySelectorAll('.pick-badge').length]).toEqual([['off-side'], 0]);
  });

  const typeSearch = async (root: HTMLElement, text: string) => {
    const box = root.querySelector<HTMLInputElement>('input[type="search"]')!;
    box.value = text;
    box.dispatchEvent(new Event('input'));
    await flush();
  };
  const names = (root: HTMLElement) => [...root.querySelectorAll('.items .tile-name')].map((n) => n.textContent);

  it('searches the other side section too', async () => {
    const { a, mount } = await sided();
    const root = await mount(a);

    await typeSearch(root, 'rang');

    expect([headings(root), names(root)]).toEqual([['PACT · this step', 'NATO · not this step'], ['ranger']]);
  });

  it('says nothing matches when the search finds no tile on either side', async () => {
    const { a, mount } = await sided();
    const root = await mount(a);

    await typeSearch(root, 'zzz');

    expect(root.querySelector('.hint:not(.role)')?.textContent).toBe('No items match the filter.');
  });

  it('keeps a single grid on map steps', async () => {
    const { a, b, mount } = await sided();
    await a.act('gd');
    await b.act('cav');

    expect(headings(await mount(a))).toEqual([]);
  });
});
