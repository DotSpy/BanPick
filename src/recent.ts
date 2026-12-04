import { DRAFT_TTL_MS } from './persist/docs';

export const RECENT_KEY = 'banpick-recent-drafts';
const MAX_RECENT = 10;

type Store = Pick<Storage, 'getItem' | 'setItem'>;
type Side = 'A' | 'B';

/** A draft this browser opened; `side` is null while it only watched. */
export interface RecentDraft { roomId: string; presetRef: string; name: string; side: Side | null; at: number }

const isDraft = (x: unknown): x is RecentDraft => {
  const d = x as RecentDraft | null;
  return !!d && typeof d.roomId === 'string' && typeof d.presetRef === 'string' && typeof d.name === 'string'
    && (d.side === null || d.side === 'A' || d.side === 'B') && typeof d.at === 'number';
};

const read = (storage: Store): RecentDraft[] => {
  try {
    const v: unknown = JSON.parse(storage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter(isDraft) : [];
  } catch {
    return [];
  }
};

const write = (list: RecentDraft[], storage: Store) => {
  try {
    storage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
    // Private mode: the list just lasts for this page.
  }
};

/** Drafts opened last, newest first, without those whose rooms are already deleted. */
export function loadDrafts(storage: Store = localStorage, now = Date.now()): RecentDraft[] {
  return read(storage).filter((d) => now - d.at < DRAFT_TTL_MS).slice(0, MAX_RECENT);
}

/** Moves the room's entry to the front, keeping a side it already knew, and returns the new list. */
export function rememberDraft(entry: Omit<RecentDraft, 'side'> & { side?: Side | null }, storage: Store = localStorage, now = Date.now()): RecentDraft[] {
  const list = loadDrafts(storage, now);
  const side = entry.side ?? list.find((d) => d.roomId === entry.roomId)?.side ?? null;
  const next = [{ ...entry, side }, ...list.filter((d) => d.roomId !== entry.roomId)].slice(0, MAX_RECENT);
  write(next, storage);
  return next;
}

export function setDraftSide(roomId: string, side: Side, storage: Store = localStorage) {
  const list = read(storage);
  const d = list.find((x) => x.roomId === roomId);
  if (!d || d.side === side) return;
  d.side = side;
  write(list, storage);
}

/** Records an opened room, then the side this browser takes in it; leaving the seat keeps the last side. */
export function trackRoom(room: { role: string; subscribe(fn: () => void): unknown }, entry: Omit<RecentDraft, 'side' | 'at'>, storage: Store = localStorage, now: () => number = Date.now) {
  rememberDraft({ ...entry, at: now() }, storage, now());
  const update = () => { if (room.role === 'A' || room.role === 'B') setDraftSide(entry.roomId, room.role, storage); };
  update();
  room.subscribe(update);
}
