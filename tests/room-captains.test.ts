import { describe, expect, it } from 'vitest';
import { createState } from '../src/draft';
import { flipWinner } from '../src/flip';
import { draftToDoc } from '../src/persist/docs';
import { memoryStorage, Room } from '../src/room/room';
import { memoryDraftStore } from './memory-store';
import { makePreset, step } from './fixtures';

const settle = () => new Promise((r) => setTimeout(r, 20));

async function setup() {
  const { store, docs } = memoryDraftStore();
  const preset = makePreset([step('A', 'ban', 'maps')]);
  const secrets = { ua: memoryStorage(), ub: memoryStorage(), uc: memoryStorage() };
  const open = async (uid: 'ua' | 'ub' | 'uc') => {
    const room = new Room({ store, roomId: 'r', preset, uid, now: () => 1000, secrets: secrets[uid] });
    await room.open();
    return room;
  };
  return { open, docs, preset };
}

describe('captains in a room', () => {
  it('joins two captains without sides, then seats them on a hand pick', async () => {
    const { open } = await setup();
    const a = await open('ua');
    const b = await open('ub');

    await a.joinCaptain('Alice');
    await b.joinCaptain('Bob');
    expect([a.isCaptain, b.isCaptain, a.role, b.role]).toEqual([true, true, 'spec', 'spec']);

    await b.pickSide('A');

    expect([a.role, b.role]).toEqual(['B', 'A']);
    expect(a.state!.teams.A.name).toBe('Bob');
  });

  it('keeps a third visitor a spectator', async () => {
    const { open } = await setup();
    await (await open('ua')).joinCaptain('Alice');
    await (await open('ub')).joinCaptain('Bob');
    const c = await open('uc');

    await c.joinCaptain('Cy');

    expect(c.isCaptain).toBe(false);
    expect(c.notice).toMatch(/Two captains/);
  });

  it('lets the flip winner reconnect and choose a side', async () => {
    const { open } = await setup();
    const a = await open('ua');
    const b = await open('ub');
    await a.joinCaptain('Alice');
    await b.joinCaptain('Bob');
    await a.proposeFlip();
    await b.acceptFlip();
    await settle();
    const winner = flipWinner(b.state!.flip!) as 'ua' | 'ub';
    (winner === 'ua' ? a : b).dispose();

    const back = await open(winner);
    await back.chooseSide('B');

    expect(back.role).toBe('B');
  });

  it('lets the captains of an older seated lobby get ready and start', async () => {
    const { open, docs, preset } = await setup();
    const s = createState('r', preset, { A: 'Alice', B: 'Bob' }, 0);
    delete s.captains;
    Object.assign(s.teams.A, { owner: 'ua', connected: true });
    Object.assign(s.teams.B, { owner: 'ub', connected: true });
    docs.set('r', draftToDoc(s, 0));
    const a = await open('ua');
    const b = await open('ub');

    await a.setReady(true);
    await b.setReady(true);

    expect([a.isCaptain, a.role, b.state!.phase]).toEqual([true, 'A', 'drafting']);
  });

  it('frees the seat of a captain who leaves after settling, for the next captain', async () => {
    const { open } = await setup();
    const a = await open('ua');
    const b = await open('ub');
    await a.joinCaptain('Alice');
    await b.joinCaptain('Bob');
    await a.pickSide('A');

    await b.leave();
    const c = await open('uc');
    await c.joinCaptain('Cy');

    expect([b.isCaptain, c.role]).toEqual([false, 'B']);
  });
});
