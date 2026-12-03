import { describe, expect, it } from 'vitest';
import { applyPick, currentTurn, type DraftState } from '../src/draft';
import { draftResults, formatDuration, unmatched } from '../src/results';
import { choiceOf } from '../src/rules';
import { items, makePreset, sideTagging, started, step } from './fixtures';

/** Plays every step in order with the given item ids, finishing at `end`. */
const play = (s: DraftState, ids: string[], end = 0) => {
  ids.forEach((id, i) => applyPick(s, s.preset.steps[i].team!, id, i === ids.length - 1 ? end : 0, false));
  return s;
};

const finished = (end = 0) =>
  play(
    started(makePreset([step('A', 'choose', 'side'), step('A', 'ban', 'maps'), step('B', 'pick', 'maps'), step('A', 'pick', 'divisions'), step('B', 'pick', 'divisions')], { tagging: sideTagging() })),
    ['nato', 'map-1', 'map-2', 'cav', 'gd'],
    end,
  );

describe('draftResults', () => {
  it('shows a target picked by one team only once, as shared', () => {
    const r = draftResults(finished());

    expect(r.shared).toEqual([{ target: 'maps', picks: [{ id: 'map-2', name: 'map-2', by: 'Team B' }] }]);
  });

  it('keeps shared picks out of the team columns', () => {
    const r = draftResults(finished());

    expect(r.teams[1].groups.map((g) => g.target)).toEqual(['divisions']);
  });

  it('lists each team\'s own picks and bans per target', () => {
    const r = draftResults(finished());

    expect(r.teams[0].groups).toEqual([
      { target: 'maps', picks: [], bans: [{ id: 'map-1', name: 'map-1' }] },
      { target: 'divisions', picks: [{ id: 'cav', name: 'cav' }], bans: [] },
    ]);
  });

  it('takes the team title from its choose step', () => {
    const r = draftResults(finished());

    expect(r.teams[0].chosen).toBe('nato');
  });

  it('keeps the item id on every step so the image can draw its icon', () => {
    const r = draftResults(finished());

    expect(r.steps.map((s) => [s.action, s.id, s.label])).toEqual([['choose', 'nato', 'nato'], ['ban', 'map-1', 'map-1'], ['pick', 'map-2', 'map-2'], ['pick', 'cav', 'cav'], ['pick', 'gd', 'gd']]);
  });

  it('marks items drawn at random, in the matches, the team columns and the step list', () => {
    const s = started(makePreset([step('A', 'ban', 'maps'), step('B', 'pick', 'maps'), step('A', 'pick', 'divisions'), step('B', 'pick', 'divisions')]));
    applyPick(s, 'A', 'map-1', 0, true, true);
    applyPick(s, 'B', 'map-2', 0, false);
    applyPick(s, 'A', 'cav', 0, true, true);
    applyPick(s, 'B', 'gd', 0, false);
    const r = draftResults(s);

    expect([r.matches[0].A[0].random, r.matches[0].B[0].random, r.teams[0].groups[0].bans[0].random, r.steps.map((x) => !!x.random)]).toEqual([true, undefined, true, [true, false, true, false]]);
  });

  it('measures the duration from start to finish', () => {
    const s = finished(372000);
    s.startedAt = 0;

    expect(draftResults(s).durationMs).toBe(372000);
  });

  it('leaves the duration empty for drafts stored without a start time', () => {
    const s = finished(372000);
    delete s.startedAt;

    expect(draftResults(s).durationMs).toBeNull();
  });
});

describe('matches', () => {
  /** Plays turn by turn (steps may have a count) with divisions d1..d8, failing on any rejected pick. */
  const games = (steps: ReturnType<typeof step>[], ids: string[]) => {
    const preset = makePreset(steps);
    preset.pools.divisions = { scope: 'shared', items: items('d1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7', 'd8') };
    const s = started(preset);
    for (const id of ids) expect(applyPick(s, currentTurn(s)!.team, id, 0, false)).toBeNull();
    return draftResults(s).matches;
  };
  const names = (m: ReturnType<typeof games>) => m.map((g) => [g.map.id, g.A.map((c) => c.id), g.B.map((c) => c.id)]);

  it('pairs one map with one division per team in a 1v1', () => {
    expect(names(draftResults(finished()).matches)).toEqual([['map-2', ['cav'], ['gd']]]);
  });

  it('puts every division on the one map of a team game', () => {
    const m = games([step('A', 'pick', 'maps'), step('A', 'pick', 'divisions'), step('B', 'pick', 'divisions'), step('A', 'pick', 'divisions'), step('B', 'pick', 'divisions')], ['map-1', 'd1', 'd2', 'd3', 'd4']);

    expect(names(m)).toEqual([['map-1', ['d1', 'd3'], ['d2', 'd4']]]);
  });

  it('gives each map its share of divisions in pick order when several maps are picked', () => {
    const m = games(
      [step('A', 'pick', 'maps'), step('B', 'pick', 'maps'), step('A', 'pick', 'divisions', { count: 4 }), step('B', 'pick', 'divisions', { count: 4 })],
      ['map-1', 'map-2', 'd1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7', 'd8'],
    );

    expect([names(m), m.map((g) => g.map.by)]).toEqual([[['map-1', ['d1', 'd2'], ['d5', 'd6']], ['map-2', ['d3', 'd4'], ['d7', 'd8']]], ['Team A', 'Team B']]);
  });

  it('gives the earlier maps one more division when they do not split evenly', () => {
    const m = games([step('A', 'pick', 'maps'), step('A', 'pick', 'maps'), step('A', 'pick', 'divisions', { count: 3 })], ['map-1', 'map-2', 'd1', 'd2', 'd3']);

    expect(names(m)).toEqual([['map-1', ['d1', 'd2'], []], ['map-2', ['d3'], []]]);
  });

  /** Pick order label of each division, per team. */
  const orders = (g: ReturnType<typeof games>[number]) => ({ A: g.A.map((c) => c.order), B: g.B.map((c) => c.order) });

  it('marks the division picked first and the one that counterpicked after seeing it', () => {
    const m = games(
      [step('A', 'pick', 'maps'), step('B', 'pick', 'maps'), step('A', 'pick', 'divisions'), step('B', 'pick', 'divisions', { count: 2 }), step('A', 'pick', 'divisions')],
      ['map-1', 'map-2', 'd1', 'd2', 'd3', 'd4'],
    );

    expect(m.map(orders)).toEqual([{ A: ['first'], B: ['counter'] }, { A: ['counter'], B: ['first'] }]);
  });

  it('labels each division of a team game on its own (1-2-2-1)', () => {
    const m = games(
      [step('A', 'pick', 'maps'), step('A', 'pick', 'divisions'), step('B', 'pick', 'divisions', { count: 2 }), step('A', 'pick', 'divisions', { count: 2 }), step('B', 'pick', 'divisions')],
      ['map-1', 'd1', 'd2', 'd3', 'd4', 'd5', 'd6'],
    );

    expect(orders(m[0])).toEqual({ A: ['first', 'counter', 'counter'], B: ['counter', 'counter', 'counter'] });
  });

  it('marks picks made without seeing the other side as blind', () => {
    const m = games(
      [step('A', 'pick', 'maps'), step('A', 'pick', 'divisions', { blind: true, reveal: 'end' }), step('B', 'pick', 'divisions', { blind: true, reveal: 'end' })],
      ['map-1', 'd1', 'd2'],
    );

    expect(orders(m[0])).toEqual({ A: ['blind'], B: ['blind'] });
  });

  it('counts a blind pick made after the opponent\'s revealed pick as a counterpick', () => {
    const m = games([step('A', 'pick', 'maps'), step('A', 'pick', 'divisions'), step('B', 'pick', 'divisions', { blind: true, reveal: 'end' })], ['map-1', 'd1', 'd2']);

    expect(orders(m[0])).toEqual({ A: ['first'], B: ['counter'] });
  });

  it('is empty for drafts without both a map and a division pool', () => {
    const preset = makePreset([step('A', 'pick', 'maps')]);
    delete preset.pools.divisions;

    expect(draftResults(play(started(preset), ['map-1'])).matches).toEqual([]);
  });

  it('leaves only bans and unpaired results beside the matches', () => {
    const rest = unmatched(draftResults(finished()));

    expect([rest.shared, rest.teams.map((t) => t.groups)]).toEqual([[], [[{ target: 'maps', picks: [], bans: [{ id: 'map-1', name: 'map-1' }] }], []]]);
  });
});

describe('formatDuration', () => {
  it('writes minutes and seconds', () => {
    expect(formatDuration(372000)).toBe('6 min 12s');
  });

  it('writes seconds alone under a minute', () => {
    expect(formatDuration(45000)).toBe('45s');
  });
});

describe('random picks', () => {
  const withRandom = (done: boolean) => {
    const s = started(makePreset([step('A', 'ban', 'maps', { random: true }), step('B', 'pick', 'maps')]));
    applyPick(s, 'A', 'map-1', 0, false, true);
    if (done) applyPick(s, 'B', 'map-2', 0, false);
    return s;
  };

  it('names a random pick in the results once the draft is finished', () => {
    const r = draftResults(withRandom(true));

    expect(r.teams[0].groups[0].bans).toEqual([{ id: 'map-1', name: 'map-1', random: true }]);
  });
});

describe('items with the same id in two pools', () => {
  const twoPools = () =>
    makePreset([step('A', 'pick', 'heroes'), step('B', 'pick', 'maps')], {
      pools: {
        heroes: { iconSize: 'small', items: [{ id: 'a', name: 'Archer', image: 'https://example.com/archer.png' }] },
        maps: { iconSize: 'large', items: [{ id: 'a', name: 'Arena', image: 'https://example.com/arena.png' }] },
      },
    });

  it('shows each pick with the item of its own pool', () => {
    const r = draftResults(play(started(twoPools()), ['a', 'a']));

    expect(r.steps.map((s) => s.label)).toEqual(['Archer', 'Arena']);
  });

  it('takes the image and icon size from the pool of the turn', () => {
    const p = twoPools();

    expect([choiceOf(p, { action: 'pick', target: 'heroes' }, 'a'), choiceOf(p, { action: 'ban', target: 'maps' }, 'a')]).toEqual([
      { item: p.pools.heroes.items[0], size: 'small' },
      { item: p.pools.maps.items[0], size: 'large' },
    ]);
  });
});
