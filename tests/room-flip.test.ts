import { describe, expect, it } from 'vitest';
import { flipWinner } from '../src/flip';
import type { Team } from '../src/model';
import { Room } from '../src/room/room';
import { memoryDraftStore } from './memory-store';
import { makePreset, step } from './fixtures';

const storage = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};
const settle = () => new Promise((r) => setTimeout(r, 20));

async function setup() {
  const { store } = memoryDraftStore();
  const preset = makePreset([step('A', 'ban', 'maps')]);
  const clock = { now: 1000 };
  const secrets = { ua: storage(), ub: storage() };
  const open = async (uid: 'ua' | 'ub', seat: Team | null) => {
    const room = new Room({ store, roomId: 'r', preset, uid, now: () => clock.now, secrets: secrets[uid] });
    await room.open(seat, uid === 'ua' ? 'Alice' : 'Bob');
    return room;
  };
  return { open, clock, a: await open('ua', 'A'), b: await open('ub', 'B') };
}

describe('coin flip in a room', () => {
  it('reveals automatically and lets the winner take the other side', async () => {
    const { a, b } = await setup();

    await a.proposeFlip();
    await b.acceptFlip();
    await settle();

    const flip = a.state!.flip!;
    expect(flip.reveal).toBeDefined();
    const winner = flipWinner(flip)!;
    const [winRoom, loseRoom] = winner === 'A' ? [a, b] : [b, a];
    const loser: Team = winner === 'A' ? 'B' : 'A';

    await winRoom.chooseSide(loser);
    await settle();

    expect(winRoom.role).toBe(loser);
    expect(loseRoom.role).toBe(winner);
    expect(winRoom.state!.teams[loser].name).toBe(winRoom === a ? 'Alice' : 'Bob');
  });

  it('reveals after the proposer reloads the page', async () => {
    const { a, b, open } = await setup();
    await a.proposeFlip();
    a.dispose();
    await b.acceptFlip();
    await settle();
    expect(b.state!.flip!.reveal).toBeUndefined();

    await open('ua', null);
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
    expect(flipWinner(b.state!.flip!)).toBe('B');
  });

  it('lets the other captain decline', async () => {
    const { a, b } = await setup();
    await a.proposeFlip();

    await b.cancelFlip();

    expect(a.state!.flip ?? null).toBeNull();
  });
});
