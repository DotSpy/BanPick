import type { Entry, IconSize, Item, Preset, Reveal, Team, Turn } from './model';
import { turnsOf } from './turns';

/** Item ids are unique only within a pool. */
export const findItem = (preset: Preset, pool: string, id: string) => preset.pools[pool]?.items.find((i) => i.id === id);

/** What to show for a chosen id: a tag value on a "choose" turn, otherwise an item of the turn's pool. */
export const choiceOf = (preset: Preset, { action, target }: Pick<Turn, 'action' | 'target'>, id: string): { item: Pick<Item, 'name' | 'image'> | undefined; size: IconSize } =>
  action === 'choose' ? { item: { name: id, image: preset.tagging.images?.[id] }, size: 'medium' } : { item: findItem(preset, target, id), size: preset.pools[target]?.iconSize ?? 'medium' };

export const TEAMS: Team[] = ['A', 'B'];
export const otherTeam = (t: Team): Team => (t === 'A' ? 'B' : 'A');

export type TagAssignment = Record<Team, string | null>;

/** What the rules need from a draft: the preset and what has happened so far. */
export interface Ctx {
  preset: Preset;
  history: Entry[];
  reveals?: Reveal[];
}

const revealOf = (ctx: Ctx, position: number) => ctx.reveals?.find((r) => r.entry === position);

/** History with the published reveals filled in. */
export function resolvedHistory(ctx: Ctx): Entry[] {
  return ctx.history.map((e, i) => {
    const r = e.commit && !e.itemId ? revealOf(ctx, i) : undefined;
    return r ? { ...e, itemId: r.itemId } : e;
  });
}

/**
 * What the acting team could know on `turn`: the other team's secret picks count only from the turn their reveal was published.
 * Replay uses the same view, so moves made while a pick was hidden stay legal after it is revealed.
 */
function knownHistory(ctx: Ctx, turn: Turn): Entry[] {
  return resolvedHistory(ctx).filter((e, i) => !ctx.history[i].commit || e.team === turn.team || (revealOf(ctx, i)?.at ?? Infinity) <= turn.index);
}

/** Tag value held by each team: fixed seats, or replayed from `choose` entries. Two values + forbid: the opponent gets the other value. */
export function tagsOf({ preset, history }: Ctx): TagAssignment {
  const t = preset.tagging;
  if (t.assignment === 'none') return { A: null, B: null };
  if (t.assignment === 'fixed') return { A: t.seats!.A, B: t.seats!.B };
  const tags: TagAssignment = { A: null, B: null };
  const values = t.values!;
  for (const e of history) {
    if (e.action !== 'choose') continue;
    tags[e.team] = e.itemId;
    if (t.sameTag === 'forbid' && values.length === 2) tags[otherTeam(e.team)] = values.find((v) => v !== e.itemId)!;
  }
  return tags;
}

/** The team whose tag and options a turn concerns: the opponent for a ban on a non-global pool, else the acting team. */
export function ownerOf(preset: Preset, turn: Turn): Team {
  return turn.action === 'ban' && (preset.pools[turn.target]?.scope ?? 'global') !== 'global' ? otherTeam(turn.team) : turn.team;
}

/** Candidate item ids of a turn, before any availability rule. */
export function itemsFor(preset: Preset, turn: Turn): string[] {
  return turn.action === 'choose' ? preset.tagging.values! : preset.pools[turn.target].items.map((i) => i.id);
}

/** The turn's tag restriction, if any: the item must carry the owner's tag. */
function passesRestriction(ctx: Ctx, turn: Turn, itemId: string): boolean {
  if (!turn.restrict) return true;
  const { preset } = ctx;
  const owner = ownerOf(preset, turn);
  const item = preset.pools[turn.target].items.find((i) => i.id === itemId)!;
  const tag = tagsOf(ctx)[owner];
  return tag !== null && item.tags?.[preset.tagging.tag!] === tag;
}

/** Whether a ban in `history` (default: the draft's own) removes the item from this turn's options. */
export function isBanned(ctx: Ctx, turn: Turn, itemId: string, history: Entry[] = ctx.history): boolean {
  if (turn.action === 'choose') return false;
  return history.some((e) => e.action === 'ban' && e.target === turn.target && e.itemId === itemId);
}

/** Teams that picked the item from this turn's pool in `history`, A before B. */
export function pickersOf(turn: Turn, itemId: string, history: Entry[]): Team[] {
  if (turn.action === 'choose') return [];
  return (['A', 'B'] as const).filter((t) => history.some((e) => e.action === 'pick' && e.team === t && e.target === turn.target && e.itemId === itemId));
}

export function isAvailable(ctx: Ctx, turn: Turn, itemId: string): boolean {
  const { preset } = ctx;
  if (!itemsFor(preset, turn).includes(itemId)) return false;
  const tags = tagsOf(ctx);

  if (turn.action === 'choose') {
    return tags[turn.team] === null && !(preset.tagging.sameTag === 'forbid' && tags[otherTeam(turn.team)] === itemId);
  }

  const owner = ownerOf(preset, turn);
  if (!passesRestriction(ctx, turn, itemId)) return false;
  const scope = preset.pools[turn.target].scope ?? 'global';
  return !knownHistory(ctx, turn).some((e) => {
    if (e.action === 'choose' || e.target !== turn.target || e.itemId !== itemId) return false;
    if (scope === 'global' || e.action === 'ban') return true;
    return scope === 'exclusive' || e.team === owner;
  });
}

/** Options to show: the available ones plus banned and picked ones that pass the turn's restriction, in pool order. `history` is the viewer's view of it, so hidden blind bans and picks stay hidden. */
export function shownList(ctx: Ctx, turn: Turn, history: Entry[] = ctx.history): string[] {
  return itemsFor(ctx.preset, turn).filter((id) => isAvailable(ctx, turn, id) || ((isBanned(ctx, turn, id, history) || pickersOf(turn, id, history).length > 0) && passesRestriction(ctx, turn, id)));
}

/** One side's tiles on a side-restricted step: the step's own side (`current`) or the whole of another. */
export interface SideSection {
  tag: string;
  ids: string[];
  current: boolean;
}

/**
 * The whole pool split by side for a side-restricted step, or null for other steps. A captain always gets the side they ban from
 * (the opponent's) first, so the order never changes between steps; spectators get the step's side first.
 */
export function sideSections(ctx: Ctx, turn: Turn, history: Entry[], viewer: Team | null): SideSection[] | null {
  const { preset } = ctx;
  const tag = preset.tagging.tag;
  if (turn.restrict !== 'tag' || !tag) return null;
  const tags = tagsOf(ctx);
  const own = tags[ownerOf(preset, turn)];
  if (own === null) return null;
  const sections = (preset.tagging.values ?? [own]).map((value): SideSection =>
    value === own
      ? { tag: value, ids: shownList(ctx, turn, history), current: true }
      : { tag: value, ids: preset.pools[turn.target].items.filter((i) => i.tags?.[tag] === value).map((i) => i.id), current: false });
  const first = viewer ? tags[otherTeam(viewer)] : own;
  const lead = sections.find((x) => x.tag === first) ?? sections.find((x) => x.current)!;
  return [lead, ...sections.filter((x) => x !== lead)];
}

export function availableList(ctx: Ctx, turn: Turn): string[] {
  return itemsFor(ctx.preset, turn).filter((id) => isAvailable(ctx, turn, id));
}

/** A blind entry is hidden from the opponent until the draft passes its reveal step (or ends). */
export function isRevealed(ctx: Ctx, entry: Entry, current: Turn | null): boolean {
  const turn = turnsOf(ctx.preset)[entry.index];
  if (!turn?.blind) return true;
  if (current === null) return true;
  return typeof turn.reveal === 'number' && current.step > turn.reveal;
}

/** History as seen by `viewer` (null = spectator): hidden blind picks lose their itemId. */
export function visibleHistory(ctx: Ctx, current: Turn | null, viewer: Team | null): Entry[] {
  return resolvedHistory(ctx).map((e) => ((e.team === viewer || isRevealed(ctx, e, current)) ? e : { ...e, itemId: '' }));
}
