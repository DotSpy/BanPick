import type { DraftState } from './draft';
import type { Entry, IconSize, Team, Turn } from './model';
import { choiceOf, isRevealed, otherTeam, visibleHistory } from './rules';
import { turnsOf } from './turns';

export interface Choice {
  id: string;
  name: string;
  image?: string;
  /** Icon size of the item's pool; omitted for medium. */
  size?: IconSize;
  /** Name of the team that picked it; set on shared results. */
  by?: string;
  /** How a division in a match was picked. */
  order?: PickOrder;
  /** Drawn at random: by the captain's Random button or by the timer. */
  random?: boolean;
}
export interface Group {
  target: string;
  picks: Choice[];
  bans: Choice[];
}
export interface TeamResult {
  team: Team;
  name: string;
  /** The value this team chose on a "choose" step, if any (for example a side). */
  chosen: string | null;
  groups: Group[];
}
/** How a team picked its divisions for a game: first, after seeing the opponent's, or blind without seeing them. */
export type PickOrder = 'first' | 'counter' | 'blind';
/** One game: a picked map and the divisions each team plays on it. */
export interface Match {
  map: Choice;
  A: Choice[];
  B: Choice[];
}
export interface DraftResults {
  preset: string;
  /** Map-by-map pairing of division picks, for drafts with "maps" and "divisions" pools (WARNO); empty otherwise. */
  matches: Match[];
  /** Targets picked by only one team (for example a map); both teams play them, so they are shown once. */
  shared: { target: string; picks: Choice[] }[];
  teams: [TeamResult, TeamResult];
  durationMs: number | null;
  finishedAt: number | null;
  steps: { index: number; team: Team; action: Turn['action']; id: string; label: string; image?: string; random?: boolean }[];
}

const TEAMS: Team[] = ['A', 'B'];
const choiceFor = (state: DraftState, e: Entry): Choice => {
  if (!e.itemId) return { id: '', name: 'Not revealed' };
  const { item, size } = choiceOf(state.preset, e, e.itemId);
  return { id: e.itemId, name: item?.name ?? e.itemId, ...(item?.image ? { image: item.image } : {}), ...(size !== 'medium' ? { size } : {}), ...(e.random ? { random: true } : {}) };
};

/** Pools that `matches` covers: their picks are shown per map instead of in the shared card and team columns. */
const MATCHED = new Set(['maps', 'divisions']);

/**
 * Pairs maps with division picks in pick order: each team's divisions are split evenly over the maps, so
 * 1 map and 2 divisions is a 2v2 game, 3 maps and 3 divisions is one division per map. An uneven split
 * gives the earlier maps one more.
 */
function pairMatches(state: DraftState, entries: Entry[]): Match[] {
  if (!state.preset.pools.maps || !state.preset.pools.divisions) return [];
  const picks = (target: string, team?: Team) => entries.filter((e) => e.action === 'pick' && e.target === target && (!team || e.team === team));
  const maps = picks('maps').map((e) => ({ ...choiceFor(state, e), by: state.teams[e.team].name }));
  const [a, b] = TEAMS.map((t) => picks('divisions', t));
  if (!maps.length || (!a.length && !b.length)) return [];
  const share = (list: Entry[], i: number) => {
    const [base, extra] = [Math.floor(list.length / maps.length), list.length % maps.length];
    const start = i * base + Math.min(i, extra);
    return list.slice(start, start + base + (i < extra ? 1 : 0));
  };
  const turns = turnsOf(state.preset);
  return maps.map((map, i) => {
    const mine: Record<Team, Entry[]> = { A: share(a, i), B: share(b, i) };
    /** Counter when an opponent's division on this map was visible at this pick's turn; else blind on a blind step; else first. */
    const orderOf = (team: Team, e: Entry): PickOrder => {
      const turn = turns[e.index];
      if (mine[otherTeam(team)].some((o) => o.index < e.index && isRevealed(state, o, turn))) return 'counter';
      return turn?.blind ? 'blind' : 'first';
    };
    const side = (team: Team) => mine[team].map((e) => ({ ...choiceFor(state, e), order: orderOf(team, e) }));
    return { map, A: side('A'), B: side('B') };
  });
}

export const PICK_ORDER_LABEL: Record<PickOrder, string> = { first: 'Pick', counter: 'Counterpick', blind: 'Blind pick' };

/** What is left to show beside the matches: shared results and team groups without the paired picks. */
export function unmatched(r: DraftResults): Pick<DraftResults, 'shared' | 'teams'> {
  if (!r.matches.length) return r;
  const teams = r.teams.map((t) => ({ ...t, groups: t.groups.map((g) => (MATCHED.has(g.target) ? { ...g, picks: [] } : g)).filter((g) => g.picks.length || g.bans.length) })) as DraftResults['teams'];
  return { shared: r.shared.filter((s) => !MATCHED.has(s.target)), teams };
}

/** Plain data for a finished draft; the text, card and image outputs all render from this one shape. */
export function draftResults(state: DraftState, viewer: Team | null = null): DraftResults {
  // A secret pick that was never revealed still counts, shown as "Not revealed"
  const entries = visibleHistory(state, null, viewer).filter((e) => e.itemId || e.commit);
  const targetsOf = (team: Team) => new Set(entries.filter((e) => e.team === team && e.action === 'pick').map((e) => e.target));
  const [a, b] = [targetsOf('A'), targetsOf('B')];
  const sharedTargets = new Set([...a, ...b].filter((t) => !(a.has(t) && b.has(t))));
  const shared = [...sharedTargets].map((target) => ({
    target,
    picks: entries.filter((e) => e.action === 'pick' && e.target === target).map((e) => ({ ...choiceFor(state, e), by: state.teams[e.team].name })),
  }));
  const result = (team: Team): TeamResult => {
    const mine = entries.filter((e) => e.team === team);
    const targets = [...new Set(mine.filter((e) => e.action !== 'choose').map((e) => e.target))];
    const groups = targets
      .map((target) => ({
        target,
        picks: sharedTargets.has(target) ? [] : mine.filter((e) => e.target === target && e.action === 'pick').map((e) => choiceFor(state, e)),
        bans: mine.filter((e) => e.target === target && e.action === 'ban').map((e) => choiceFor(state, e)),
      }))
      .filter((g) => g.picks.length || g.bans.length);
    const chose = mine.find((e) => e.action === 'choose');
    return { team, name: state.teams[team].name, chosen: chose ? choiceFor(state, chose).name : null, groups };
  };
  const [ra, rb] = TEAMS.map(result);
  return {
    preset: state.preset.name,
    matches: pairMatches(state, entries),
    shared,
    teams: [ra, rb],
    durationMs: state.startedAt != null && state.finishedAt != null ? Math.max(0, state.finishedAt - state.startedAt) : null,
    finishedAt: state.finishedAt,
    steps: entries.map((e) => {
      const c = choiceFor(state, e);
      return { index: e.index, team: e.team, action: e.action, id: e.itemId, label: c.name, ...(c.image ? { image: c.image } : {}), ...(c.random ? { random: true } : {}) };
    }),
  };
}

export function formatDuration(ms: number): string {
  const total = Math.round(ms / 1000);
  const [m, s] = [Math.floor(total / 60), total % 60];
  return m ? `${m} min ${s}s` : `${s}s`;
}

export const teamTitle = (t: TeamResult) => `${t.name}${t.chosen ? ` (${t.chosen.toUpperCase()})` : ''}`;
