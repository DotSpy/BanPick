import type { DraftState } from '../draft';
import type { Team } from '../model';

export const cleanName = (name: string) => name.trim().slice(0, 30);

/** Frees a lobby seat so the link can claim it again. */
export function freeSeat(s: DraftState, team: Team): void {
  Object.assign(s.teams[team], { name: `Team ${team}`, owner: null, connected: false, ready: false, captain: null });
  // Once accepted, the outcome belongs to the seat, so leaving cannot force a re-flip
  if (s.flip && !s.flip.accept) s.flip = null;
}
