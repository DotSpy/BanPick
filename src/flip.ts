import { sha256Hex } from './blind';
import type { DraftState } from './draft';
import type { Team } from './model';
import { otherTeam } from './rules';

export type Bit = '0' | '1';

/**
 * Coin flip for sides, by commit-reveal: the proposer commits to a hidden bit, the other seat adds a plain bit, the proposer
 * reveals. Equal bits make the proposer the winner. firestore.rules checks each step, so neither seat can steer the result.
 */
export interface Flip {
  by: Team;
  /** `flipCommit(bit, salt)` of the proposer's hidden bit. */
  commit: string;
  accept?: Bit;
  acceptedAt?: number;
  reveal?: { bit: Bit; salt: string };
  /** The proposer did not reveal in time; the accepting seat wins. */
  forfeit?: boolean;
  /** Side the winner chose; the flip is settled once set. */
  side?: Team;
}

export const FLIP_REVEAL_MS = 15_000;

/** firestore.rules recomputes this hash to accept a reveal, so the format must match there. */
export const flipCommit = (bit: Bit, salt: string) => sha256Hex(`${bit}:${salt}`);

export const flipPending = (s: DraftState) => !!s.flip && !s.flip.side;

/** Accepted, and neither revealed nor forfeited yet. */
export const awaitingReveal = (f: Flip | null | undefined): f is Flip & { accept: Bit; acceptedAt: number } => !!f?.accept && !f.reveal && !f.forfeit;

export function flipWinner(f: Flip): Team | null {
  if (f.forfeit) return otherTeam(f.by);
  if (!f.reveal || !f.accept) return null;
  return f.reveal.bit === f.accept ? f.by : otherTeam(f.by);
}

export function proposeFlip(s: DraftState, team: Team, commit: string): string | null {
  if (s.phase !== 'lobby') return 'The draft has already started';
  if (s.flip) return 'A coin flip was already proposed';
  if (!s.teams.A.owner || !s.teams.B.owner) return 'Both captains must be seated';
  s.flip = { by: team, commit };
  // A Ready given before the flip was for a side that may change
  s.teams.A.ready = s.teams.B.ready = false;
  return null;
}

export function cancelFlip(s: DraftState): string | null {
  if (!s.flip) return 'No coin flip to cancel';
  if (s.flip.accept) return 'The coin flip was already accepted';
  s.flip = null;
  return null;
}

export function acceptFlip(s: DraftState, team: Team, bit: Bit, now: number): string | null {
  const f = s.flip;
  if (!f || f.by === team) return 'No coin flip to accept';
  if (f.accept) return 'The coin flip was already accepted';
  f.accept = bit;
  f.acceptedAt = now;
  return null;
}

/** `commit` is `flipCommit(bit, salt)`, computed by the caller so this stays synchronous inside a transaction. */
export function revealFlip(s: DraftState, team: Team, bit: Bit, salt: string, commit: string): string | null {
  const f = s.flip;
  if (!awaitingReveal(f) || f.by !== team) return 'Nothing to reveal';
  if (commit !== f.commit) return 'The reveal does not match the commitment';
  f.reveal = { bit, salt };
  return null;
}

export function forfeitFlip(s: DraftState, team: Team, now: number): string | null {
  const f = s.flip;
  if (!awaitingReveal(f) || f.by === team) return 'No coin flip to forfeit';
  if (now < f.acceptedAt + FLIP_REVEAL_MS) return 'The reveal is not overdue yet';
  f.forfeit = true;
  return null;
}

export function chooseSide(s: DraftState, team: Team, side: Team): string | null {
  const f = s.flip;
  if (!f || f.side || flipWinner(f) !== team) return 'Only the winner of the coin flip chooses a side';
  if (side !== team) [s.teams.A, s.teams.B] = [s.teams.B, s.teams.A];
  f.side = side;
  return null;
}

/** Names of the people involved: once the winner took the other side, each of them sits in the other seat. */
export function flipNames(s: DraftState): { proposer: string; accepter: string; winner: string | null } {
  const f = s.flip!;
  const won = flipWinner(f);
  const swapped = !!f.side && f.side !== won;
  const nameAt = (t: Team) => s.teams[swapped ? otherTeam(t) : t].name;
  return { proposer: nameAt(f.by), accepter: nameAt(otherTeam(f.by)), winner: won && nameAt(won) };
}
