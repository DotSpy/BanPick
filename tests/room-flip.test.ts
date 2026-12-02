import { describe, expect, it } from 'vitest';
import { flipWinner } from '../src/flip';
import { memoryStorage, Room, type DraftStore } from '../src/room/room';
import { memoryDraftStore } from './memory-store';
import { makePreset, step } from './fixtures';

const settle = () => new Promise((r) => setTimeout(r, 20));
type Uid = 'ua' | 'ub';

/** Two joined captains, Alice (ua) and Bob (ub), with no sides yet. `down` makes one browser's writes fail. */
async function setup() {
  const { store } = memoryDraftStore();
  const preset = makePreset([step('A', 'ban', 'maps')]);
  const clock = { now: 1000 };
  const secrets = { ua: memoryStorage(), ub: memoryStorage() };
  const down = { ua: false, ub: false };
  const storeFor = (uid: Uid): DraftStore => ({
    ...store,
    transact: (id, change) => (down[uid] ? Promise.reject({ code: 'permission-denied' }) : store.transact(id, change)),
  });
  const open = async (uid: Uid) => {
    const room = new Room({ store: storeFor(uid), roomId: 'r', preset, uid, now: () => clock.now, secrets: secrets[uid], sleep: async () => {} });
    await room.open();
    return room;
  };
  const a = await open('ua');
  const b = await open('ub');
  await a.joinCaptain('Alice');
  await b.joinCaptain('Bob');
  return { open, clock, down, a, b };
}

describe('coin flip in a room', () => {
  it('reveals automatically and seats the winner on the side they choose', async () => {
    const { a, b } = await setup();

    await a.proposeFlip();
    await b.acceptFlip();
    await settle();

    const flip = a.state!.flip!;
    expect(flip.reveal).toBeDefined();
    const [winRoom, loseRoom] = flipWinner(flip) === 'ua' ? [a, b] : [b, a];

    await winRoom.chooseSide('B');
    await settle();

    expect([winRoom.role, loseRoom.role]).toEqual(['B', 'A']);
    expect(winRoom.state!.teams.B.name).toBe(winRoom === a ? 'Alice' : 'Bob');
  });

  it('reveals after the proposer reloads the page', async () => {
    const { a, b, open } = await setup();
    await a.proposeFlip();
    a.dispose();
    await b.acceptFlip();
    await settle();
    expect(b.state!.flip!.reveal).toBeUndefined();

    await open('ua');
    await settle();

    expect(b.state!.flip!.reveal).toBeDefined();
  });

  it('gives the accepter the win when no reveal arrives within 15 s', async () => {
    const { a, b, clock } = await setup();
    await a.proposeFlip();
    a.dispose();
    await b.acceptFlip();

    clock.now += 14_000;
    await b.tick();
    expect(b.state!.flip!.forfeit).toBeUndefined();

    clock.now += 1_000;
    await b.tick();
    expect(flipWinner(b.state!.flip!)).toBe('ub');
  });

  it('lets the other captain decline', async () => {
    const { a, b } = await setup();
    await a.proposeFlip();

    await b.cancelFlip();

    expect(a.state!.flip ?? null).toBeNull();
  });
});

describe('coin flip background writes', () => {
  it('retries a failed reveal on the next tick', async () => {
    const { a, b, down } = await setup();
    await a.proposeFlip();
    down.ua = true;
    await b.acceptFlip();
    await settle();
    expect(b.state!.flip!.reveal).toBeUndefined();

    down.ua = false;
    await a.tick();
    await settle();

    expect(b.state!.flip!.reveal).toBeDefined();
  });

  it('keeps quiet when an early forfeit is refused', async () => {
    const { a, b, clock, down } = await setup();
    await a.proposeFlip();
    a.dispose();
    await b.acceptFlip();
    clock.now += 15_000;
    down.ub = true;

    await b.tick();

    expect(b.notice).toBeNull();
  });
});
