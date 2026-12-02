import { describe, expect, it } from 'vitest';
import { applyPick, currentTurn, type DraftState } from '../src/draft';
import type { Team } from '../src/model';
import { availableList, pickersOf, shownList, sideSections, visibleHistory } from '../src/rules';
import { items, makePreset, sideTagging, started, step } from './fixtures';

const options = (s: DraftState) => availableList(s, currentTurn(s)!);

describe('global pool', () => {
  const twoSteps = () => makePreset([step('A', 'ban', 'maps'), step('B', 'pick', 'maps')]);

  it('a ban removes the item for the opponent', () => {
    const s = started(twoSteps());

    applyPick(s, 'A', 'map-1', 0, false);

    expect(options(s)).toEqual(['map-2', 'map-3']);
  });

  it('a pick removes the item for everyone', () => {
    const s = started(makePreset([step('A', 'pick', 'maps'), step('A', 'ban', 'maps')]));

    applyPick(s, 'A', 'map-2', 0, false);

    expect(options(s)).toEqual(['map-1', 'map-3']);
  });

  it('refuses an item that was already taken', () => {
    const s = started(twoSteps());
    applyPick(s, 'A', 'map-1', 0, false);

    expect(applyPick(s, 'B', 'map-1', 0, false)).toBe('Item not available');
  });

  it('refuses an id that is not in the pool', () => {
    const s = started(twoSteps());

    expect(applyPick(s, 'A', 'nope', 0, false)).toBe('Item not available');
  });
});

describe('shared pool', () => {
  const steps = () => [step('A', 'ban', 'divisions'), step('B', 'pick', 'divisions'), step('A', 'pick', 'divisions'), step('B', 'pick', 'divisions')];

  it('a ban removes the item for the opponent', () => {
    const s = started(makePreset(steps()));

    applyPick(s, 'A', 'cav', 0, false);

    expect(options(s)).not.toContain('cav');
  });

  it('a ban removes the item for the banning team too', () => {
    const s = started(makePreset(steps()));
    applyPick(s, 'A', 'cav', 0, false);
    applyPick(s, 'B', 'gd', 0, false);

    expect([options(s), applyPick(s, 'A', 'cav', 0, false)]).toEqual([expect.not.arrayContaining(['cav']), 'Item not available']);
  });

  it('an item banned twice cannot be banned again', () => {
    const s = started(makePreset([step('A', 'ban', 'divisions'), step('B', 'ban', 'divisions')]));

    applyPick(s, 'A', 'cav', 0, false);

    expect(applyPick(s, 'B', 'cav', 0, false)).toBe('Item not available');
  });

  it('a pick leaves the item available to the opponent (shared pool)', () => {
    const s = started(makePreset([step('A', 'pick', 'divisions'), step('B', 'pick', 'divisions')]));

    applyPick(s, 'A', 'cav', 0, false);

    expect(options(s)).toContain('cav');
  });

  it('the picker cannot take the same item twice', () => {
    const s = started(makePreset([step('A', 'pick', 'divisions'), step('A', 'pick', 'divisions')]));
    applyPick(s, 'A', 'cav', 0, false);

    expect(options(s)).not.toContain('cav');
  });
});

describe('restrict', () => {
  const sided = (steps: ReturnType<typeof step>[]) => makePreset([step('A', 'choose', 'side'), ...steps], { tagging: sideTagging() });

  it('a pick is limited to items with the team tag value', () => {
    const s = started(sided([step('A', 'pick', 'divisions', { restrict: 'tag' })]));

    applyPick(s, 'A', 'nato', 0, false);

    expect(options(s)).toEqual(['cav', 'ranger']);
  });

  it('a pick of the other tag value is refused', () => {
    const s = started(sided([step('A', 'pick', 'divisions', { restrict: 'tag' })]));
    applyPick(s, 'A', 'nato', 0, false);

    expect(applyPick(s, 'A', 'gd', 0, false)).toBe('Item not available');
  });

  it('a ban on a shared pool is limited to the opponent tag value', () => {
    const s = started(sided([step('A', 'ban', 'divisions', { restrict: 'tag' })]));

    applyPick(s, 'A', 'nato', 0, false);

    expect(options(s)).toEqual(['gd', 'tank']);
  });

  it('an unrestricted step ignores tags', () => {
    const s = started(sided([step('A', 'pick', 'divisions')]));

    applyPick(s, 'A', 'nato', 0, false);

    expect(options(s)).toHaveLength(4);
  });

  it('with fixed tags the restriction applies from the first turn', () => {
    const tagging = { ...sideTagging(), assignment: 'fixed' as const, seats: { A: 'nato', B: 'pact' } };
    const s = started(makePreset([step('B', 'pick', 'divisions', { restrict: 'tag' })], { tagging }));

    expect(options(s)).toEqual(['gd', 'tank']);
  });
});

describe('skipping turns without options', () => {
  it('moves past a turn when nothing is available', () => {
    const preset = makePreset([{ ...step('A', 'ban', 'maps'), count: 2 }, step('B', 'ban', 'maps')]);
    preset.pools.maps.items = items('only');
    const s = started(preset);

    applyPick(s, 'A', 'only', 0, false);

    expect(s.phase).toBe('done');
  });
});

describe('shown options', () => {
  const shown = (s: DraftState, viewer: Team | null = currentTurn(s)!.team) => shownList(s, currentTurn(s)!, visibleHistory(s, currentTurn(s)!, viewer));

  it('keeps a picked map in place and names who picked it', () => {
    const s = started(makePreset([step('A', 'pick', 'maps'), step('B', 'pick', 'maps')]));
    applyPick(s, 'A', 'map-2', 0, false);

    expect([shown(s), pickersOf(currentTurn(s)!, 'map-2', s.history)]).toEqual([['map-1', 'map-2', 'map-3'], ['A']]);
  });

  it('names both teams for a mirror pick in a shared pool', () => {
    const s = started(makePreset([step('A', 'pick', 'divisions'), step('B', 'pick', 'divisions'), step('A', 'ban', 'maps')]));
    applyPick(s, 'A', 'cav', 0, false);
    applyPick(s, 'B', 'cav', 0, false);

    expect(pickersOf({ ...currentTurn(s)!, target: 'divisions' }, 'cav', s.history)).toEqual(['A', 'B']);
  });

  it('keeps the other side\'s picked divisions hidden on a restricted turn', () => {
    const s = started(makePreset([step('A', 'choose', 'side'), step('A', 'pick', 'divisions', { restrict: 'tag' }), step('B', 'pick', 'divisions', { restrict: 'tag' })], { tagging: sideTagging() }));
    applyPick(s, 'A', 'nato', 0, false);
    applyPick(s, 'A', 'cav', 0, false);

    expect(shown(s)).toEqual(['gd', 'tank']);
  });

  it('does not show a hidden blind pick to the opponent', () => {
    const s = started(makePreset([step('A', 'pick', 'maps', { blind: true, reveal: 'end' }), step('B', 'pick', 'maps')]));
    applyPick(s, 'A', 'map-2', 0, false);

    expect(shown(s, 'B')).not.toContain('map-2');
  });
});

describe('side sections', () => {
  const sided = () => started(makePreset([step('A', 'choose', 'side'), step('A', 'ban', 'divisions', { restrict: 'tag' }), step('B', 'ban', 'divisions', { restrict: 'tag' })], { tagging: sideTagging() }));
  const view = (s: DraftState, viewer: Team | null) => sideSections(s, currentTurn(s)!, visibleHistory(s, currentTurn(s)!, viewer), viewer)!.map((x) => [x.tag, x.current, x.ids]);
  const onBsBan = () => {
    const s = sided();
    applyPick(s, 'A', 'nato', 0, false);
    applyPick(s, 'A', 'gd', 0, false);
    return s;
  };

  it('puts the side a captain bans from first on their own ban step', () => {
    const s = sided();
    applyPick(s, 'A', 'nato', 0, false);

    expect(view(s, 'A')).toEqual([['pact', true, ['gd', 'tank']], ['nato', false, ['cav', 'ranger']]]);
  });

  it('keeps the same order for that captain on the opponent step', () => {
    expect(view(onBsBan(), 'A')).toEqual([['pact', false, ['gd', 'tank']], ['nato', true, ['cav', 'ranger']]]);
  });

  it('puts the side the other captain bans from first for them', () => {
    expect(view(onBsBan(), 'B')[0]).toEqual(['nato', true, ['cav', 'ranger']]);
  });

  it('puts the step side first for spectators', () => {
    expect(view(onBsBan(), null).map((x) => x[0])).toEqual(['nato', 'pact']);
  });

  it('is null on steps without a side restriction', () => {
    const s = started(makePreset([step('A', 'pick', 'maps')]));

    expect(sideSections(s, currentTurn(s)!, s.history, 'A')).toBeNull();
  });
});
