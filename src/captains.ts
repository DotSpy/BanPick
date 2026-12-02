import type { DraftState } from './draft';
import { awaitingReveal, flipPending, flipWinner } from './flip';
import type { Team } from './model';
import { cleanName, freeSeat } from './room/claim';
import { otherTeam } from './rules';

/**
 * Captains join a lobby by name, without a side. Once two have joined they settle sides by hand or by the coin flip,
 * and only then are seats A and B assigned to them.
 */

/** Captains in join order. Drafts stored before captains existed have none listed, so their seated owners count. */
export const captainsOf = (s: DraftState): string[] =>
  s.captains ?? [s.teams.A.owner, s.teams.B.owner].filter((o): o is string => !!o);

export const sidesSettled = (s: DraftState) => !!(s.teams.A.owner && s.teams.B.owner);

export const isCaptain = (s: DraftState, uid: string) => captainsOf(s).includes(uid);

export function nameOf(s: DraftState, uid: string): string {
  const seat = (['A', 'B'] as Team[]).find((t) => s.teams[t].owner === uid);
  return s.captainNames?.[uid] ?? (seat ? s.teams[seat].name : 'Captain');
}

export function joinCaptain(s: DraftState, uid: string, name: string): string | null {
  const clean = cleanName(name);
  if (!clean) return 'Enter a name.';
  if (s.phase !== 'lobby') return 'The draft has already started; you can watch.';
  const captains = captainsOf(s);
  if (captains.includes(uid)) return 'You are already a captain.';
  if (captains.length >= 2) return 'Two captains have already joined; you can watch.';
  s.captains = [...captains, uid];
  s.captainNames = { ...s.captainNames, [uid]: clean };
  // A captain who left after sides were settled left a free seat; sides stay as they were
  const free = (['A', 'B'] as Team[]).find((t) => !s.teams[t].owner);
  if (free && s.teams[otherTeam(free)].owner) seat(s, free, uid);
  return null;
}

/** Why `uid` must stay for the coin flip, or null: the winner until they choose, the accepter until the coin arrives. */
export function heldByFlip(s: DraftState, uid: string): string | null {
  const f = s.flip;
  if (!f || f.side) return null;
  if (flipWinner(f) === uid) return 'Choose a side first: you won the coin flip.';
  if (awaitingReveal(f) && f.acceptedBy === uid) return 'Wait for the coin flip result.';
  return null;
}

export function leaveCaptain(s: DraftState, uid: string): string | null {
  if (s.phase !== 'lobby') return 'The draft has started, so you cannot leave.';
  const captains = captainsOf(s);
  if (!captains.includes(uid)) return 'You are not a captain.';
  const held = heldByFlip(s, uid);
  if (held) return held;
  s.captains = captains.filter((c) => c !== uid);
  const { [uid]: _, ...rest } = s.captainNames ?? {};
  s.captainNames = rest;
  const mine = (['A', 'B'] as Team[]).find((t) => s.teams[t].owner === uid);
  if (mine) freeSeat(s, mine);
  const f = s.flip;
  // A settled flip goes with the last seated captain, or new captains could never settle sides
  if (f && (!f.accept || (f.side && !s.teams.A.owner && !s.teams.B.owner))) s.flip = null;
  return null;
}

/** First click wins: `uid` takes `side` and the other captain the remaining one. */
export function pickSide(s: DraftState, uid: string, side: Team): string | null {
  const captains = captainsOf(s);
  if (s.phase !== 'lobby' || !captains.includes(uid)) return 'You are not a captain.';
  if (captains.length < 2) return 'Wait for the second captain.';
  if (s.teams.A.owner || s.teams.B.owner) return 'Sides are already settled.';
  if (flipPending(s)) return 'Finish the coin flip first.';
  seatCaptains(s, uid, side);
  return null;
}

/** Seats `uid` on `side` and the other captain, if any, on the other side. */
export function seatCaptains(s: DraftState, uid: string, side: Team): void {
  const other = captainsOf(s).find((c) => c !== uid);
  seat(s, side, uid);
  if (other) seat(s, otherTeam(side), other);
  else Object.assign(s.teams[otherTeam(side)], { name: `Team ${otherTeam(side)}`, owner: null, connected: false, ready: false, captain: null });
}

function seat(s: DraftState, t: Team, uid: string) {
  const name = nameOf(s, uid);
  Object.assign(s.teams[t], { owner: uid, name, captain: name, connected: true, ready: false });
}

export function renameCaptain(s: DraftState, uid: string, name: string): string | null {
  const clean = cleanName(name);
  if (!clean) return 'Enter a name.';
  if (!isCaptain(s, uid)) return 'You are not a captain.';
  s.captainNames = { ...s.captainNames, [uid]: clean };
  const mine = (['A', 'B'] as Team[]).find((t) => s.teams[t].owner === uid);
  if (mine) s.teams[mine].name = s.teams[mine].captain = clean;
  return null;
}
