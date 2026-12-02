import { describe, expect, it } from 'vitest';
import { setReady, type DraftState } from '../src/draft';
import {
  acceptFlip, cancelFlip, chooseSide, flipCommit, flipNames, flipWinner, forfeitFlip, proposeFlip, revealFlip, type Bit,
} from '../src/flip';
import { freeSeat } from '../src/room/claim';
import { lobby, makePreset, step } from './fixtures';

const SALT = 'a'.repeat(32);

const seated = (): DraftState => {
  const s = lobby(makePreset([step('A', 'ban', 'maps')]));
  s.teams.A.owner = 'ua';
  s.teams.B.owner = 'ub';
  s.teams.A.name = s.teams.A.captain = 'Alice';
  s.teams.B.name = s.teams.B.captain = 'Bob';
  return s;
};

/** A proposes with `p`, B accepts with `q` at t=5, A reveals. */
async function decided(p: Bit, q: Bit) {
  const s = seated();
  const c = await flipCommit(p, SALT);
  proposeFlip(s, 'A', c);
  acceptFlip(s, 'B', q, 5);
  expect(revealFlip(s, 'A', p, SALT, c)).toBeNull();
  return s;
}

describe('coin flip', () => {
  it('proposes once both seats are taken', () => {
    const s = seated();
    const c = 'c'.repeat(64);

    expect(proposeFlip(s, 'A', c)).toBeNull();
    expect(s.flip).toEqual({ by: 'A', commit: c });
    expect(proposeFlip(s, 'B', c)).not.toBeNull();

    const half = seated();
    half.teams.B.owner = null;
    expect(proposeFlip(half, 'A', c)).not.toBeNull();
  });

  it('clears Ready flags given before the proposal, so nobody starts on a side they did not confirm', () => {
    const s = seated();
    setReady(s, 'A', true, 0);

    proposeFlip(s, 'B', 'c'.repeat(64));

    expect([s.teams.A.ready, s.teams.B.ready]).toEqual([false, false]);
  });

  it('only the other seat accepts', () => {
    const s = seated();
    proposeFlip(s, 'A', 'c'.repeat(64));

    expect(acceptFlip(s, 'A', '1', 5)).not.toBeNull();
    expect(acceptFlip(s, 'B', '1', 5)).toBeNull();
    expect(s.flip!.acceptedAt).toBe(5);
    expect(acceptFlip(s, 'B', '0', 6)).not.toBeNull();
  });

  it('can be cancelled or declined until accepted', () => {
    const s = seated();
    proposeFlip(s, 'A', 'c'.repeat(64));
    expect(cancelFlip(s, 'B')).toBeNull();
    expect(s.flip).toBeNull();

    proposeFlip(s, 'A', 'c'.repeat(64));
    acceptFlip(s, 'B', '1', 5);
    expect(cancelFlip(s, 'A')).not.toBeNull();
  });

  it('accepts only a reveal that matches the commit', async () => {
    const s = seated();
    const c = await flipCommit('0', SALT);
    proposeFlip(s, 'A', c);
    acceptFlip(s, 'B', '1', 5);

    expect(revealFlip(s, 'A', '1', SALT, await flipCommit('1', SALT))).not.toBeNull();
    expect(revealFlip(s, 'B', '0', SALT, c)).not.toBeNull();
    expect(revealFlip(s, 'A', '0', SALT, c)).toBeNull();
  });

  it('gives the proposer the win when the bits match', async () => {
    expect(flipWinner((await decided('0', '0')).flip!)).toBe('A');
    expect(flipWinner((await decided('1', '1')).flip!)).toBe('A');
    expect(flipWinner((await decided('0', '1')).flip!)).toBe('B');
  });

  it('lets only the accepter claim a forfeit, and only after 15 s', async () => {
    const s = seated();
    const c = await flipCommit('0', SALT);
    proposeFlip(s, 'A', c);
    acceptFlip(s, 'B', '0', 5);

    expect(forfeitFlip(s, 'B', 5 + 14_999)).not.toBeNull();
    expect(forfeitFlip(s, 'A', 5 + 15_000)).not.toBeNull();
    expect(forfeitFlip(s, 'B', 5 + 15_000)).toBeNull();
    expect(flipWinner(s.flip!)).toBe('B');
    expect(revealFlip(s, 'A', '0', SALT, c)).not.toBeNull();
  });

  it('lets the winner choose a side, swapping seats for the other one', async () => {
    const s = await decided('0', '0');

    expect(chooseSide(s, 'B', 'A')).not.toBeNull();
    expect(chooseSide(s, 'A', 'B')).toBeNull();
    expect([s.teams.A.owner, s.teams.B.owner]).toEqual(['ub', 'ua']);
    expect([s.teams.A.name, s.teams.B.name]).toEqual(['Bob', 'Alice']);
    expect(s.flip!.side).toBe('B');
    expect(chooseSide(s, 'B', 'A')).not.toBeNull();
  });

  it('keeps names with people after a swap', async () => {
    const s = await decided('0', '0');
    chooseSide(s, 'A', 'B');

    expect(flipNames(s)).toEqual({ proposer: 'Alice', accepter: 'Bob', winner: 'Alice' });
  });

  it('refuses Ready until the flip is settled', async () => {
    const s = await decided('0', '0');

    expect(setReady(s, 'A', true, 0)).toMatch(/coin flip/);
    chooseSide(s, 'A', 'A');
    setReady(s, 'A', true, 0);
    setReady(s, 'B', true, 0);
    expect(s.phase).toBe('drafting');
  });

  it('clears an unaccepted flip when a seat is freed, but keeps an accepted one', () => {
    const s = seated();
    proposeFlip(s, 'A', 'c'.repeat(64));
    freeSeat(s, 'A');
    expect(s.flip).toBeNull();

    const t = seated();
    proposeFlip(t, 'A', 'c'.repeat(64));
    acceptFlip(t, 'B', '1', 5);
    const before = structuredClone(t.flip);
    freeSeat(t, 'B');
    expect(t.flip).toEqual(before);
  });
});
