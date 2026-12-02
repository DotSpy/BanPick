// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import type { Pool, Step } from '../src/model';
import { Room } from '../src/room/room';
import { mountRoom } from '../src/room/view';
import { memoryDraftStore } from './memory-store';
import { makePreset, step } from './fixtures';

const items = ['x', 'y', 'z'].map((id) => ({ id, name: id }));
const flush = () => new Promise((r) => setTimeout(r, 0));

/** Both captains seated, A picks `y` on the first step; `mount` renders the room as one viewer. */
const afterPick = async (steps: Step[] = [step('A', 'pick', 'maps'), step('B', 'pick', 'maps'), step('A', 'pick', 'maps')], divisions?: Pool) => {
  const { store } = memoryDraftStore();
  const preset = makePreset(steps, { pools: { maps: { items }, ...(divisions ? { divisions } : {}) } });
  const room = (uid: string) => new Room({ store, roomId: 'r', preset, uid, now: () => 1000 });
  const [a, b] = [room('ua'), room('ub')];
  await a.open('A');
  await b.open('B');
  await a.setReady(true);
  await b.setReady(true);
  await a.act('y');
  const mount = async (r: Room) => {
    const root = document.createElement('div');
    mountRoom(root, r);
    await flush();
    return root;
  };
  const spectator = async () => {
    const s = room('us');
    await s.open(null);
    return mount(s);
  };
  return { a, b, mount, spectator };
};
const shared = (): Pool => ({ scope: 'shared', items });
const tile = (root: HTMLElement, name: string) => [...root.querySelectorAll<HTMLButtonElement>('.items button')].find((b) => b.querySelector('.tile-name')?.textContent === name)!;
const badges = (b: HTMLElement) => [...b.querySelectorAll('.pick-badge')].map((x) => x.textContent);

describe('picked options stay in the pool', () => {
  it('keeps the picked item in its place, in pool order', async () => {
    const { b, mount } = await afterPick();
    const root = await mount(b);

    expect([...root.querySelectorAll('.items .tile-name')].map((n) => n.textContent)).toEqual(['x', 'y', 'z']);
  });

  it('marks the picked tile and disables it, without the ban cross', async () => {
    const { b, mount } = await afterPick();
    const y = tile(await mount(b), 'y');

    expect([y.classList.contains('picked'), y.classList.contains('banned'), y.disabled]).toEqual([true, false, true]);
  });

  it('tells the opponent it was the opponent\'s pick', async () => {
    const { b, mount } = await afterPick();

    expect(badges(tile(await mount(b), 'y'))).toEqual(['OPPONENT PICK']);
  });

  it('tells the picking team it was their pick', async () => {
    const { a, mount } = await afterPick();

    expect(badges(tile(await mount(a), 'y'))).toEqual(['YOUR PICK']);
  });

  it('shows spectators which team picked', async () => {
    const { spectator } = await afterPick();

    expect(badges(tile(await spectator(), 'y'))).toEqual(['A PICK']);
  });

  it('colours the badge by the picking team', async () => {
    const { b, mount } = await afterPick();

    expect(tile(await mount(b), 'y').querySelector('.pick-badge')!.classList.contains('team-A')).toBe(true);
  });

  it('leaves an opponent\'s pick in a shared pool selectable, with the badge', async () => {
    const { b, mount } = await afterPick([step('A', 'pick', 'divisions'), step('B', 'pick', 'divisions')], shared());
    const y = tile(await mount(b), 'y');

    expect([y.disabled, y.classList.contains('picked'), badges(y)]).toEqual([false, false, ['OPPONENT PICK']]);
  });

  it('shows both badges on a mirror pick', async () => {
    const { a, b, mount } = await afterPick([step('A', 'pick', 'divisions'), step('B', 'pick', 'divisions'), step('A', 'pick', 'divisions')], shared());
    await b.act('y');

    expect(badges(tile(await mount(a), 'y'))).toEqual(['YOUR PICK', 'OPPONENT PICK']);
  });
});
