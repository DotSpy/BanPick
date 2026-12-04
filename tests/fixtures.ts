import type { Room } from '../src/room/room';
import { createState, setReady, type DraftState } from '../src/draft';
import type { PlayStep, Preset, Step } from '../src/model';

export const items = (...ids: string[]) => ids.map((id) => ({ id, name: id }));

/** A fresh preset on every call (tests never share mutable data). Divisions carry a `side` tag and are shared. */
export function makePreset(steps: Step[], over: Partial<Preset> = {}): Preset {
  return {
    version: 1,
    name: 'Test',
    tagging: { assignment: 'none' },
    pools: {
      maps: { items: items('map-1', 'map-2', 'map-3') },
      divisions: {
        scope: 'shared',
        items: [
          { id: 'cav', name: 'cav', tags: { side: 'nato' } },
          { id: 'ranger', name: 'ranger', tags: { side: 'nato' } },
          { id: 'gd', name: 'gd', tags: { side: 'pact' } },
          { id: 'tank', name: 'tank', tags: { side: 'pact' } },
        ],
      },
    },
    steps,
    pauses: { between: false },
    ...over,
  };
}

/** Divisions with a side and a nation each, as in the WARNO data. */
export const nationDivisions = () => [
  { id: 'cav', name: 'cav', tags: { side: 'nato', nation: 'US' } },
  { id: 'ranger', name: 'ranger', tags: { side: 'nato', nation: 'UK' } },
  { id: 'gd', name: 'gd', tags: { side: 'pact', nation: 'USSR' } },
  { id: 'tank', name: 'tank', tags: { side: 'pact', nation: 'DDR' } },
];

export const sideTagging = (sameTag: 'allow' | 'forbid' = 'forbid'): Preset['tagging'] => ({
  assignment: 'chosen',
  tag: 'side',
  values: ['nato', 'pact'],
  sameTag,
});

export const step = (team: 'A' | 'B', action: PlayStep['action'], target: string, extra: Partial<PlayStep> = {}): PlayStep =>
  action === 'choose' ? { team, action, tag: target, count: 1, ...extra } : { team, action, pool: target, count: 1, ...extra };

/** Lobby state with both captains connected but not ready. */
export const lobby = (preset: Preset): DraftState => {
  const s = createState('t', preset, { A: 'Team A', B: 'Team B' }, 0);
  s.teams.A.connected = s.teams.B.connected = true;
  return s;
};

/** Draft started: both captains ready at t=0. */
export function started(preset: Preset): DraftState {
  const s = lobby(preset);
  setReady(s, 'A', true, 0);
  setReady(s, 'B', true, 0);
  return s;
}

/** Opens both rooms; their captains join and settle sides by hand, so `a` plays Team A and `b` Team B. */
export async function seatRooms(a: Room, b: Room, names: [string, string] = ['Team A', 'Team B']) {
  await a.open();
  await b.open();
  await a.joinCaptain(names[0]);
  await b.joinCaptain(names[1]);
  await a.pickSide('A');
}
