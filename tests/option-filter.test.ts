import { describe, expect, it } from 'vitest';
import { filterIds, filterRows } from '../src/room/filter';
import { turnsOf } from '../src/turns';
import type { Preset } from '../src/model';
import { makePreset, nationDivisions, sideTagging, step } from './fixtures';

const setup = () => {
  const preset = makePreset([step('A', 'pick', 'divisions')], { tagging: sideTagging() });
  return { preset, turn: turnsOf(preset)[0], all: ['cav', 'ranger', 'gd', 'tank'] };
};

describe('option filter', () => {
  it('keeps only the items of the chosen side', () => {
    const { preset, turn, all } = setup();

    expect(filterIds(preset, turn, all, { query: '', tags: { side: 'pact' } })).toEqual(['gd', 'tank']);
  });

  it('matches the search text on the name, ignoring case', () => {
    const { preset, turn, all } = setup();

    expect(filterIds(preset, turn, all, { query: ' RAN', tags: {} })).toEqual(['ranger']);
  });

  it('treats a choice that no longer applies as all', () => {
    const { preset, turn, all } = setup();

    expect(filterIds(preset, turn, ['cav', 'ranger'], { query: '', tags: { side: 'pact' } })).toEqual(['cav', 'ranger']);
    expect(filterIds(preset, turn, all, { query: '', tags: { side: 'gone' } })).toEqual(all);
  });
});

/** WARNO-like divisions: every one has a side, all but `free` a nation. */
const tagged = (tagging: Preset['tagging'] = sideTagging()) => {
  const preset = makePreset([step('A', 'pick', 'divisions')], { tagging });
  preset.pools.divisions.items = [...nationDivisions(), { id: 'free', name: 'free', tags: { side: 'nato' } }];
  return { preset, turn: turnsOf(preset)[0], all: ['cav', 'ranger', 'gd', 'tank', 'free'] };
};
const rows = (r: ReturnType<typeof filterRows>) => r.map((x) => [x.key, x.values, x.open, x.active]);

describe('filter rows from item tags', () => {
  it('hides a row with nothing left to press under the rows above', () => {
    const { preset, turn } = tagged();
    preset.pools.divisions.items = [{ id: 'n1', name: 'n1', tags: { side: 'nato' } }, { id: 'n2', name: 'n2', tags: { side: 'nato' } }, ...nationDivisions().filter((i) => i.tags.side === 'pact')];

    expect(filterRows(preset, turn, ['n1', 'n2', 'gd', 'tank'], { side: 'nato' }).map((r) => r.key)).toEqual(['side']);
  });

  it('offers one row per tag key, the preset tag first', () => {
    const { preset, turn, all } = tagged();

    expect(rows(filterRows(preset, turn, all, {}))).toEqual([['side', ['nato', 'pact'], ['nato', 'pact'], null], ['nation', ['US', 'UK', 'USSR', 'DDR'], ['US', 'UK', 'USSR', 'DDR'], null]]);
  });

  it('keeps every nation but leaves only the chosen side open', () => {
    const { preset, turn, all } = tagged();

    expect(rows(filterRows(preset, turn, all, { side: 'nato' }))).toEqual([['side', ['nato', 'pact'], ['nato', 'pact'], 'nato'], ['nation', ['US', 'UK', 'USSR', 'DDR'], ['US', 'UK'], null]]);
  });

  it('keeps items without the chosen key only under All', () => {
    const { preset, turn, all } = tagged();

    expect([filterIds(preset, turn, all, { query: '', tags: {} }), filterIds(preset, turn, all, { query: '', tags: { nation: 'UK' } })]).toEqual([all, ['ranger']]);
  });

  it('drops a nation that the chosen side does not have', () => {
    const { preset, turn, all } = tagged();
    const tags = { side: 'pact', nation: 'UK' };

    expect([filterRows(preset, turn, all, tags)[1].active, filterIds(preset, turn, all, { query: '', tags })]).toEqual([null, ['gd', 'tank']]);
  });

  it('reads the tags even without a side step', () => {
    const { preset, turn, all } = tagged({ assignment: 'none' });

    expect(filterRows(preset, turn, all, {}).map((x) => x.key)).toEqual(['side', 'nation']);
  });

  it('offers no rows for items without tags', () => {
    const preset = makePreset([step('A', 'pick', 'maps')]);

    expect(filterRows(preset, turnsOf(preset)[0], ['map-1', 'map-2'], {})).toEqual([]);
  });

  it('offers no row for a key with a single value', () => {
    const { preset, turn } = tagged();

    expect(filterRows(preset, turn, ['cav', 'free'], {})).toEqual([]);
  });
});
