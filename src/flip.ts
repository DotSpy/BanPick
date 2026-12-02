import { sha256Hex } from './blind';
import type { DraftState } from './draft';
import { captainsOf, nameOf, seatCaptains } from './captains';
import type { Team } from './model';

export type Bit = '0' | '1';

/**
 * Coin flip for sides between the two captains, by commit-reveal: the proposer commits to a hidden bit, the other captain
 * adds a plain bit, the proposer reveals. Equal bits make the proposer the winner. firestore.rules checks each step, so
 * neither captain can steer the result.
 */
export interface Flip {
  /** Proposer's uid. */
  by: string;
  /** `flipCommit(bit, salt)` of the proposer's hidden bit. */
  commit: string;
  accept?: Bit;
  acceptedAt?: number;
  /** Uid of the accepting captain; the forfeit and the win belong to them, not to whoever joins later. */
  acceptedBy?: string;
  reveal?: { bit: Bit; salt: string };
  /** The proposer did not reveal in time; the accepting captain wins. */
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

/** Uid of the winner, or null until revealed or forfeited. */
export function flipWinner(f: Flip): string | null {
  if (f.forfeit) return f.acceptedBy ?? null;
  if (!f.reveal || !f.accept) return null;
  return f.reveal.bit === f.accept ? f.by : f.acceptedBy ?? null;
}

export function proposeFlip(s: DraftState, uid: string, commit: string): string | null {
  if (s.phase !== 'lobby') return 'The draft has already started';
  if (s.flip) return 'A coin flip was already proposed';
  const captains = captainsOf(s);
  if (!captains.includes(uid) || captains.length < 2) return 'Both captains must have joined';
  s.flip = { by: uid, commit };
  // A Ready given before the flip was for a side that may change
  s.teams.A.ready = s.teams.B.ready = false;
  return null;
}

export function cancelFlip(s: DraftState, uid: string): string | null {
  if (!captainsOf(s).includes(uid)) return 'You are not a captain.';
  if (!s.flip) return 'No coin flip to cancel';
  if (s.flip.accept) return 'The coin flip was already accepted';
  s.flip = null;
  return null;
}

export function acceptFlip(s: DraftState, uid: string, bit: Bit, now: number): string | null {
  const f = s.flip;
  if (!f || f.by === uid || !captainsOf(s).includes(uid)) return 'No coin flip to accept';
  if (f.accept) return 'The coin flip was already accepted';
  Object.assign(f, { accept: bit, acceptedAt: now, acceptedBy: uid });
  return null;
}

/** `commit` is `flipCommit(bit, salt)`, computed by the caller so this stays synchronous inside a transaction. */
export function revealFlip(s: DraftState, uid: string, bit: Bit, salt: string, commit: string): string | null {
  const f = s.flip;
  if (!awaitingReveal(f) || f.by !== uid) return 'Nothing to reveal';
  if (commit !== f.commit) return 'The reveal does not match the commitment';
  f.reveal = { bit, salt };
  return null;
}

export function forfeitFlip(s: DraftState, uid: string, now: number): string | null {
  const f = s.flip;
  if (!awaitingReveal(f) || f.acceptedBy !== uid) return 'No coin flip to forfeit';
  if (now < f.acceptedAt + FLIP_REVEAL_MS) return 'The reveal is not overdue yet';
  f.forfeit = true;
  return null;
}

/** The winner takes `side` and the other captain the remaining one, replacing any sides picked by hand. */
export function chooseSide(s: DraftState, uid: string, side: Team): string | null {
  const f = s.flip;
  if (!f || f.side || flipWinner(f) !== uid) return 'Only the winner of the coin flip chooses a side';
  seatCaptains(s, uid, side);
  f.side = side;
  return null;
}

export function flipNames(s: DraftState): { proposer: string; accepter: string; winner: string | null } {
  const f = s.flip!;
  const accepter = f.acceptedBy ?? captainsOf(s).find((c) => c !== f.by);
  const won = flipWinner(f);
  return { proposer: nameOf(s, f.by), accepter: accepter ? nameOf(s, accepter) : 'the other captain', winner: won && nameOf(s, won) };
}
