import { describe, expect, it } from 'vitest';
import { captainsOf, joinCaptain, leaveCaptain, pickSide, sidesSettled } from '../src/captains';
import type { DraftState } from '../src/draft';
import { acceptFlip, chooseSide, flipCommit, flipWinner, proposeFlip, revealFlip } from '../src/flip';
import { lobby, makePreset, step } from './fixtures';

const SALT = 'a'.repeat(32);
const fresh = (): DraftState => {
  const s = lobby(makePreset([step('A', 'ban', 'maps')]));
  s.teams.A.connected = s.teams.B.connected = false;
  return s;
};
const twoCaptains = () => {
  const s = fresh();
  joinCaptain(s, 'ua', 'Alice');
  joinCaptain(s, 'ub', 'Bob');
  return s;
};
const owners = (s: DraftState) => [s.teams.A.owner, s.teams.B.owner];

async function flipped(s: DraftState) {
  const c = await flipCommit('0', SALT);
  proposeFlip(s, 'ua', c);
  acceptFlip(s, 'ub', '0', 5);
  revealFlip(s, 'ua', '0', SALT, c);
  return flipWinner(s.flip!)!;
}

describe('captains', () => {
  it('requires a name to join', () => {
    expect(joinCaptain(fresh(), 'ua', '   ')).not.toBeNull();
  });

  it('takes at most two captains, each once', () => {
    const s = twoCaptains();

    expect(joinCaptain(s, 'uc', 'Cy')).not.toBeNull();
    expect(joinCaptain(s, 'ua', 'Alice')).not.toBeNull();
    expect(s.captains).toEqual(['ua', 'ub']);
    expect(owners(s)).toEqual([null, null]);
  });

  it('seats both captains on a hand pick, first click wins', () => {
    const s = twoCaptains();

    expect(pickSide(s, 'ub', 'A')).toBeNull();
    expect(owners(s)).toEqual(['ub', 'ua']);
    expect([s.teams.A.name, s.teams.B.name]).toEqual(['Bob', 'Alice']);
    expect(sidesSettled(s)).toBe(true);
    expect(pickSide(s, 'ua', 'A')).not.toBeNull();
  });

  it('refuses a hand pick with one captain or during a pending flip', () => {
    const s = fresh();
    joinCaptain(s, 'ua', 'Alice');
    expect(pickSide(s, 'ua', 'A')).not.toBeNull();

    const t = twoCaptains();
    proposeFlip(t, 'ua', 'c'.repeat(64));
    expect(pickSide(t, 'ub', 'A')).not.toBeNull();
  });

  it('lets a coin flip after a hand pick override it', async () => {
    const s = twoCaptains();
    pickSide(s, 'ua', 'A');

    const winner = await flipped(s);
    chooseSide(s, winner, 'B');

    expect(s.teams.B.owner).toBe(winner);
    expect(s.teams.A.owner).toBe(winner === 'ua' ? 'ub' : 'ua');
  });

  it('removes a captain who leaves before sides are settled, with an unaccepted flip', () => {
    const s = twoCaptains();
    proposeFlip(s, 'ua', 'c'.repeat(64));

    expect(leaveCaptain(s, 'ub')).toBeNull();
    expect(s.captains).toEqual(['ua']);
    expect(s.flip).toBeNull();
  });

  it('frees only the seat of a captain who leaves after settling, and seats the next captain there', () => {
    const s = twoCaptains();
    pickSide(s, 'ua', 'A');

    leaveCaptain(s, 'ub');
    expect(owners(s)).toEqual(['ua', null]);

    expect(joinCaptain(s, 'uc', 'Cy')).toBeNull();
    expect(owners(s)).toEqual(['ua', 'uc']);
    expect(s.teams.B.name).toBe('Cy');
  });

  it('keeps the flip winner until they choose a side', async () => {
    const s = twoCaptains();
    const winner = await flipped(s);
    const loser = winner === 'ua' ? 'ub' : 'ua';

    expect(leaveCaptain(s, winner)).not.toBeNull();
    expect(leaveCaptain(s, loser)).toBeNull();
    expect(chooseSide(s, winner, 'A')).toBeNull();
    expect(owners(s)).toEqual([winner, null]);
  });

  it('treats the seated owners of an older draft as its captains', () => {
    const s = fresh();
    s.teams.A.owner = 'ua';
    s.teams.B.owner = 'ub';

    expect(captainsOf(s)).toEqual(['ua', 'ub']);
    expect(sidesSettled(s)).toBe(true);
  });
});
