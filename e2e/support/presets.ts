import type { Item, PlayStep, Preset, Step } from '../../src/model';

export function items(prefix: string, n: number, tags?: Record<string, string>): Item[] {
  const label = prefix.charAt(0).toUpperCase() + prefix.slice(1);
  return Array.from({ length: n }, (_, k) => ({ id: `${prefix}${k + 1}`, name: `${label} ${k + 1}`, ...(tags && { tags }) }));
}

const step = (team: 'A' | 'B', action: PlayStep['action'], rest: Partial<PlayStep> = {}): PlayStep => ({ team, action, count: 1, ...rest });

const make = (name: string, pools: Preset['pools'], steps: Step[], extra: Partial<Preset> = {}): Preset => ({
  version: 1,
  name: `E2E ${name}`,
  tagging: { assignment: 'none' },
  pools,
  steps,
  pauses: { between: false },
  ...extra,
});

const heroes = (n: number, scope?: 'shared'): Preset['pools'] => ({ heroes: { items: items('h', n), ...(scope && { scope }) } });

export type PresetKey =
  | 'basic'
  | 'scopes'
  | 'exhaust'
  | 'random'
  | 'big'
  | 'sides'
  | 'nations'
  | 'timed'
  | 'paused'
  | 'pauseStep'
  | 'blindEnd'
  | 'blindStep'
  | 'blindLast';

export const presets: Record<PresetKey, Preset> = {
  basic: make('basic', { heroes: { items: items('h', 6), scope: 'global' } }, [
    step('A', 'ban', { pool: 'heroes' }),
    step('B', 'ban', { pool: 'heroes' }),
    step('A', 'pick', { pool: 'heroes' }),
    step('B', 'pick', { pool: 'heroes' }),
  ]),
  scopes: make(
    'scopes',
    {
      g: { items: items('g', 3), scope: 'global' },
      s: { items: items('s', 3), scope: 'shared' },
      x: { items: items('x', 3), scope: 'exclusive' },
    },
    [
      step('A', 'ban', { pool: 's' }),
      step('A', 'pick', { pool: 'g' }),
      step('B', 'pick', { pool: 'g' }),
      step('A', 'pick', { pool: 's' }),
      step('B', 'pick', { pool: 's' }),
      step('A', 'pick', { pool: 'x' }),
      step('B', 'pick', { pool: 'x' }),
      step('A', 'pick', { pool: 's' }),
    ],
  ),
  exhaust: make(
    'exhaust',
    { p: { items: items('p', 2), scope: 'global' }, m: { items: items('m', 2), scope: 'global' } },
    [step('A', 'pick', { pool: 'p' }), step('B', 'pick', { pool: 'p' }), step('A', 'pick', { pool: 'p' }), step('B', 'ban', { pool: 'm' })],
  ),
  random: make('random', { heroes: { items: items('h', 4), scope: 'global' } }, [
    step('A', 'pick', { pool: 'heroes', random: true }),
    step('B', 'pick', { pool: 'heroes', random: true }),
  ]),
  big: make('big', { heroes: { items: items('h', 40), scope: 'global' } }, [step('A', 'pick', { pool: 'heroes' }), step('B', 'pick', { pool: 'heroes' })]),
  /** WARNO-like divisions tagged with a side and a nation, and no side step (as in the built-in WARNO presets). */
  nations: make(
    'nations',
    {
      divs: {
        items: [
          ...items('us', 4, { side: 'nato', nation: 'US' }),
          ...items('uk', 4, { side: 'nato', nation: 'UK' }),
          ...items('su', 4, { side: 'pact', nation: 'USSR' }),
          ...items('dd', 4, { side: 'pact', nation: 'DDR' }),
          // One division each, so the nation row is as long as WARNO's and overflows a phone
          ...['BEL', 'CAN', 'DK', 'ESP', 'FRA', 'GER', 'NL', 'BR'].map((nation, k) => ({ id: `xn${k + 1}`, name: `Xn ${k + 1}`, tags: { side: 'nato', nation } })),
          ...['CZ', 'POL', 'CUB', 'VE'].map((nation, k) => ({ id: `xp${k + 1}`, name: `Xp ${k + 1}`, tags: { side: 'pact', nation } })),
        ],
      },
    },
    Array.from({ length: 12 }, (_, i) => step(i % 2 ? 'B' : 'A', i < 4 ? 'ban' : 'pick', { pool: 'divs' })),
  ),
  sides: make(
    'sides',
    {
      divs: { items: [...items('n', 3, { side: 'nato' }), ...items('p', 3, { side: 'pact' })], scope: 'shared' },
    },
    [
      step('A', 'choose', { tag: 'side' }),
      step('B', 'choose', { tag: 'side' }),
      step('A', 'ban', { pool: 'divs', restrict: 'tag' }),
      step('B', 'ban', { pool: 'divs', restrict: 'tag' }),
      step('A', 'pick', { pool: 'divs', restrict: 'tag' }),
      step('B', 'pick', { pool: 'divs', restrict: 'tag' }),
    ],
    { tagging: { assignment: 'chosen', tag: 'side', values: ['nato', 'pact'], sameTag: 'forbid' } },
  ),
  timed: make('timed', { heroes: { items: items('h', 4), scope: 'global' } }, [
    step('A', 'pick', { pool: 'heroes', timer: 2 }),
    step('B', 'pick', { pool: 'heroes', timer: 2 }),
  ]),
  paused: make(
    'paused',
    { heroes: { items: items('h', 6), scope: 'global' } },
    [
      step('A', 'ban', { pool: 'heroes' }),
      step('B', 'ban', { pool: 'heroes', pause: 2 }),
      step('A', 'pick', { pool: 'heroes', pause: 'ready' }),
      step('B', 'pick', { pool: 'heroes' }),
      step('A', 'pick', { pool: 'heroes' }),
    ],
    { pauses: { between: true } },
  ),
  pauseStep: make(
    'pauseStep',
    { heroes: { items: items('h', 6), scope: 'global' } },
    [
      step('A', 'ban', { pool: 'heroes' }),
      { action: 'pause', timer: 2 },
      step('B', 'ban', { pool: 'heroes' }),
      { action: 'pause' },
      step('A', 'pick', { pool: 'heroes' }),
      step('B', 'pick', { pool: 'heroes' }),
      step('A', 'pick', { pool: 'heroes' }),
    ],
    { pauses: { between: true } },
  ),
  blindEnd: make('blindEnd', heroes(4, 'shared'), [
    step('A', 'pick', { pool: 'heroes', blind: true, reveal: 'end' }),
    step('B', 'pick', { pool: 'heroes' }),
    step('A', 'ban', { pool: 'heroes' }),
  ]),
  blindStep: make('blindStep', heroes(4, 'shared'), [
    step('A', 'pick', { pool: 'heroes', blind: true, reveal: 1 }),
    step('B', 'pick', { pool: 'heroes' }),
    step('A', 'pick', { pool: 'heroes' }),
  ]),
  blindLast: make('blindLast', heroes(4, 'shared'), [
    step('B', 'pick', { pool: 'heroes' }),
    step('A', 'pick', { pool: 'heroes', blind: true, reveal: 'end' }),
  ]),
};
