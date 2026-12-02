import { describe, expect, it } from 'vitest';
import { joinCaptain, leaveCaptain } from '../src/captains';
import { setReady, type DraftState } from '../src/draft';
import {
  acceptFlip, cancelFlip, chooseSide, flipCommit, flipNames, flipWinner, forfeitFlip, proposeFlip, revealFlip, type Bit,
} from '../src/flip';
import { lobby, makePreset, step } from './fixtures';

const SALT = 'a'.repeat(32);

const joined = (): DraftState => {
  const s = lobby(makePreset([step('A', 'ban', 'maps')]));
  s.teams.A.connected = s.teams.B.connected = false;
  joinCaptain(s, 'ua', 'Alice');
  joinCaptain(s, 'ub', 'Bob');
  return s;
};

/** ua proposes with `p`, ub accepts with `q` at t=5, ua reveals. */
async function decided(p: Bit, q: Bit) {
  const s = joined();
  const c = await flipCommit(p, SALT);
  proposeFlip(s, 'ua', c);
  acceptFlip(s, 'ub', q, 5);
  expect(revealFlip(s, 'ua', p, SALT, c)).toBeNull();
  return s;
}

describe('coin flip', () => {
  it('proposes once two captains have joined', () => {
    const s = joined();
    const c = 'c'.repeat(64);

    expect(proposeFlip(s, 'ua', c)).toBeNull();
    expect(s.flip).toEqual({ by: 'ua', commit: c });
    expect(proposeFlip(s, 'ub', c)).not.toBeNull();

    const alone = joined();
    leaveCaptain(alone, 'ub');
    expect(proposeFlip(alone, 'ua', c)).not.toBeNull();
    expect(proposeFlip(joined(), 'uc', c)).not.toBeNull();
  });

  it('clears Ready flags given before the proposal', () => {
    const s = joined();
    s.teams.A.ready = true;

    proposeFlip(s, 'ub', 'c'.repeat(64));

    expect([s.teams.A.ready, s.teams.B.ready]).toEqual([false, false]);
  });

  it('is accepted only by the other captain, who is recorded', () => {
    const s = joined();
    proposeFlip(s, 'ua', 'c'.repeat(64));

    expect(acceptFlip(s, 'ua', '1', 5)).not.toBeNull();
    expect(acceptFlip(s, 'uc', '1', 5)).not.toBeNull();
    expect(acceptFlip(s, 'ub', '1', 5)).toBeNull();
    expect(s.flip).toMatchObject({ accept: '1', acceptedAt: 5, acceptedBy: 'ub' });
    expect(acceptFlip(s, 'ub', '0', 6)).not.toBeNull();
  });

  it('can be cancelled or declined until accepted', () => {
    const s = joined();
    proposeFlip(s, 'ua', 'c'.repeat(64));
    expect(cancelFlip(s, 'ub')).toBeNull();
    expect(s.flip).toBeNull();

    proposeFlip(s, 'ua', 'c'.repeat(64));
    acceptFlip(s, 'ub', '1', 5);
    expect(cancelFlip(s, 'ub')).not.toBeNull();
  });

  it('accepts only a reveal by the proposer that matches the commit', async () => {
    const s = joined();
    const c = await flipCommit('0', SALT);
    proposeFlip(s, 'ua', c);
    acceptFlip(s, 'ub', '1', 5);

    expect(revealFlip(s, 'ua', '1', SALT, await flipCommit('1', SALT))).not.toBeNull();
    expect(revealFlip(s, 'ub', '0', SALT, c)).not.toBeNull();
    expect(revealFlip(s, 'ua', '0', SALT, c)).toBeNull();
  });

  it('gives the proposer the win when the bits match', async () => {
    expect(flipWinner((await decided('0', '0')).flip!)).toBe('ua');
    expect(flipWinner((await decided('1', '1')).flip!)).toBe('ua');
    expect(flipWinner((await decided('0', '1')).flip!)).toBe('ub');
  });

  it('lets only the accepter claim a forfeit, and only after 15 s', async () => {
    const s = joined();
    const c = await flipCommit('0', SALT);
    proposeFlip(s, 'ua', c);
    acceptFlip(s, 'ub', '0', 5);

    expect(forfeitFlip(s, 'ub', 5 + 14_999)).not.toBeNull();
    expect(forfeitFlip(s, 'ua', 5 + 15_000)).not.toBeNull();
    expect(forfeitFlip(s, 'ub', 5 + 15_000)).toBeNull();
    expect(flipWinner(s.flip!)).toBe('ub');
    expect(revealFlip(s, 'ua', '0', SALT, c)).not.toBeNull();
  });

  it('does not let a captain who joined later claim the forfeit', () => {
    const s = joined();
    proposeFlip(s, 'ua', 'c'.repeat(64));
    acceptFlip(s, 'ub', '0', 5);
    leaveCaptain(s, 'ub');
    joinCaptain(s, 'uc', 'Cy');

    expect(forfeitFlip(s, 'uc', 5 + 15_000)).not.toBeNull();
  });

  it('seats the winner on the chosen side and the other captain opposite', async () => {
    const s = await decided('0', '0');

    expect(chooseSide(s, 'ub', 'A')).not.toBeNull();
    expect(chooseSide(s, 'ua', 'B')).toBeNull();
    expect([s.teams.A.owner, s.teams.B.owner]).toEqual(['ub', 'ua']);
    expect([s.teams.A.name, s.teams.B.name]).toEqual(['Bob', 'Alice']);
    expect(chooseSide(s, 'ua', 'A')).not.toBeNull();
  });

  it('names the people involved', async () => {
    const s = await decided('0', '0');
    chooseSide(s, 'ua', 'B');

    expect(flipNames(s)).toEqual({ proposer: 'Alice', accepter: 'Bob', winner: 'Alice' });
  });

  it('refuses Ready until the flip is settled', async () => {
    const s = await decided('0', '0');
    s.teams.A.owner = 'ua';
    s.teams.A.connected = true;

    expect(setReady(s, 'A', true, 0)).toMatch(/coin flip/);
  });
});
