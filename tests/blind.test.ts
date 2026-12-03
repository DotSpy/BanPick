import { describe, expect, it } from 'vitest';
import { applyCommit, applyPick, currentTurn, verifyState, type DraftState } from '../src/draft';
import type { Step } from '../src/model';
import { visibleHistory } from '../src/rules';
import { makePreset, started, step } from './fixtures';

/** A blind-picks map; B bans a map; B bans a division. `reveal` applies to step 0. */
const blindDraft = (reveal: Step['reveal']) =>
  started(makePreset([step('A', 'pick', 'maps', { blind: true, reveal }), step('B', 'ban', 'maps'), step('B', 'ban', 'divisions')]));

const seenBy = (s: ReturnType<typeof blindDraft>, viewer: 'A' | 'B' | null) => visibleHistory(s, currentTurn(s), viewer)[0].itemId;

describe('blind pick visibility', () => {
  it('shows the pick to the team that made it', () => {
    const s = blindDraft(1);
    applyPick(s, 'A', 'map-1', 0, false);

    expect(seenBy(s, 'A')).toBe('map-1');
  });

  it('hides the pick from the opponent', () => {
    const s = blindDraft(1);
    applyPick(s, 'A', 'map-1', 0, false);

    expect(seenBy(s, 'B')).toBe('');
  });

  it('hides the pick from spectators', () => {
    const s = blindDraft(1);
    applyPick(s, 'A', 'map-1', 0, false);

    expect(seenBy(s, null)).toBe('');
  });

  it('reveals it once the reveal step has completed', () => {
    const s = blindDraft(1);
    applyPick(s, 'A', 'map-1', 0, false);

    applyPick(s, 'B', 'map-2', 0, false);

    expect(seenBy(s, 'B')).toBe('map-1');
  });

  it('keeps it hidden while the reveal step is still running', () => {
    const s = blindDraft(2);
    applyPick(s, 'A', 'map-1', 0, false);
    applyPick(s, 'B', 'map-2', 0, false);

    expect(seenBy(s, 'B')).toBe('');
  });

  it("with reveal 'end' stays hidden until the draft is done", () => {
    const s = blindDraft('end');
    applyPick(s, 'A', 'map-1', 0, false);
    applyPick(s, 'B', 'map-2', 0, false);

    expect(seenBy(s, 'B')).toBe('');
  });

  it("with reveal 'end' is shown when the draft is done", () => {
    const s = blindDraft('end');
    applyPick(s, 'A', 'map-1', 0, false);
    applyPick(s, 'B', 'map-2', 0, false);
    applyPick(s, 'B', 'cav', 0, false);

    expect(seenBy(s, 'B')).toBe('map-1');
  });

  it('does not hide entries of steps that are not blind', () => {
    const s = blindDraft('end');
    applyPick(s, 'A', 'map-1', 0, false);
    applyPick(s, 'B', 'map-2', 0, false);

    expect(visibleHistory(s, currentTurn(s), 'A')[1].itemId).toBe('map-2');
  });
});

describe('blind pick storage', () => {
  it('keeps the real item in the history', () => {
    const s = blindDraft('end');

    applyPick(s, 'A', 'map-1', 0, false);

    expect(s.history[0].itemId).toBe('map-1');
  });

  it('does not change the history when computing a view', () => {
    const s = blindDraft('end');
    applyPick(s, 'A', 'map-1', 0, false);

    visibleHistory(s, currentTurn(s), 'B');

    expect(s.history[0].itemId).toBe('map-1');
  });

  it('still passes history verification', () => {
    const s = blindDraft('end');

    applyPick(s, 'A', 'map-1', 0, false);

    expect(verifyState(s)).toBeNull();
  });
});

describe('secret blind picks', () => {
  /** A picks a division in secret (revealed after step 1), B bans a division, A picks again. */
  const secret = () => started(makePreset([step('A', 'pick', 'divisions', { blind: true, reveal: 1 }), step('B', 'ban', 'divisions'), step('A', 'pick', 'divisions')]));
  const reveal = (s: DraftState, entry: number, itemId: string, at: number) => (s.reveals = [...(s.reveals ?? []), { entry, itemId, salt: 'salt', at }]);

  it('records only the commitment', () => {
    const s = secret();

    applyCommit(s, 'A', 'c1', 0, false);

    expect(s.history[0]).toEqual({ index: 0, team: 'A', action: 'pick', target: 'divisions', itemId: '', commit: 'c1', auto: false });
  });

  it('refuses to keep a pick secret on a step that is not blind', () => {
    const s = secret();
    applyCommit(s, 'A', 'c1', 0, false);

    expect(applyCommit(s, 'B', 'c2', 0, false)).toBe('Only a blind pick can be kept secret');
  });

  it('does not limit the opponent while hidden', () => {
    const s = secret();
    applyCommit(s, 'A', 'c1', 0, false);

    expect(applyPick(s, 'B', 'cav', 0, false)).toBeNull();
  });

  it('shows a revealed pick to the opponent once its reveal step is over', () => {
    const s = secret();
    applyCommit(s, 'A', 'c1', 0, false);
    applyPick(s, 'B', 'gd', 0, false);

    reveal(s, 0, 'cav', 2);

    expect(visibleHistory(s, currentTurn(s), 'B')[0].itemId).toBe('cav');
  });

  it('accepts a draft whose secret pick is not revealed yet', () => {
    const s = secret();

    applyCommit(s, 'A', 'c1', 0, false);

    expect(verifyState(s)).toBeNull();
  });

  it('keeps a ban made while the pick was hidden legal after the reveal', () => {
    const s = secret();
    applyCommit(s, 'A', 'c1', 0, false);
    applyPick(s, 'B', 'cav', 0, false);

    reveal(s, 0, 'cav', 2);

    expect(verifyState(s)).toBeNull();
  });

  it("catches a revealed pick that repeats its own team's later pick", () => {
    const s = secret();
    applyCommit(s, 'A', 'c1', 0, false);
    applyPick(s, 'B', 'gd', 0, false);
    applyPick(s, 'A', 'cav', 0, false);

    reveal(s, 0, 'cav', 3);

    expect(verifyState(s)).toMatch(/Entry 3 is illegal/);
  });

  it('catches a revealed item that was never an option', () => {
    const s = secret();
    applyCommit(s, 'A', 'c1', 0, false);

    reveal(s, 0, 'map-1', 1);

    expect(verifyState(s)).toMatch(/Entry 1 is illegal/);
  });
});

describe('blind picks on an exclusive pool', () => {
  /** A picks a division in secret (revealed after step 0), B picks, A bans, B picks again. */
  const exclusive = () => {
    const p = makePreset([step('A', 'pick', 'divisions', { blind: true, reveal: 0 }), step('B', 'pick', 'divisions'), step('A', 'ban', 'divisions'), step('B', 'pick', 'divisions')]);
    p.pools.divisions.scope = 'exclusive';
    return started(p);
  };
  const reveal = (s: DraftState, itemId: string, at: number) => (s.reveals = [{ entry: 0, itemId, salt: 'salt', at }]);

  it('lets the opponent pick the same item while it is hidden', () => {
    const s = exclusive();
    applyCommit(s, 'A', 'c1', 0, false);

    expect(applyPick(s, 'B', 'cav', 0, false)).toBeNull();
  });

  it('keeps that mirror pick legal after the reveal', () => {
    const s = exclusive();
    applyCommit(s, 'A', 'c1', 0, false);
    applyPick(s, 'B', 'cav', 0, false);

    reveal(s, 'cav', 2);

    expect(verifyState(s)).toBeNull();
  });

  it('stops the opponent picking it once it is revealed', () => {
    const s = exclusive();
    applyCommit(s, 'A', 'c1', 0, false);
    reveal(s, 'cav', 1);
    applyPick(s, 'B', 'gd', 0, false);
    applyPick(s, 'A', 'tank', 0, false);

    expect(applyPick(s, 'B', 'cav', 0, false)).not.toBeNull();
  });
});
