import { describe, expect, it } from 'vitest';
import { DRAFT_TTL_MS } from '../src/persist/docs';
import { loadDrafts, RECENT_KEY, rememberDraft, setDraftSide, trackRoom } from '../src/recent';

const memory = (seed?: string) => {
  let v = seed ?? null;
  return { getItem: () => v, setItem: (_k: string, x: string) => void (v = x) };
};

const NOW = 1_800_000_000_000;
const draft = (roomId: string, at = NOW) => ({ roomId, presetRef: `builtin-${roomId}`, name: `Preset ${roomId}`, at });

describe('recent drafts', () => {
  it('uses its own storage key', () => {
    expect(RECENT_KEY).toBe('banpick-recent-drafts');
  });

  it('is empty with no history', () => {
    expect(loadDrafts(memory(), NOW)).toEqual([]);
  });

  it('puts the newest first and keeps one entry per room', () => {
    const s = memory();
    rememberDraft(draft('a', NOW - 2), s, NOW);
    rememberDraft(draft('b', NOW - 1), s, NOW);

    expect(rememberDraft(draft('a', NOW), s, NOW).map((d) => d.roomId)).toEqual(['a', 'b']);
  });

  it('keeps the side when the same room is opened again', () => {
    const s = memory();
    rememberDraft({ ...draft('a'), side: 'B' }, s, NOW);

    expect(rememberDraft(draft('a', NOW + 5), s, NOW)[0]).toEqual({ ...draft('a', NOW + 5), side: 'B', since: NOW });
  });

  it('keeps only the last ten', () => {
    const s = memory();
    for (let i = 0; i < 12; i++) rememberDraft(draft(`r${i}`, NOW - 100 + i), s, NOW);

    expect(loadDrafts(s, NOW).map((d) => d.roomId)).toEqual(['r11', 'r10', 'r9', 'r8', 'r7', 'r6', 'r5', 'r4', 'r3', 'r2']);
  });

  it('drops drafts older than rooms live', () => {
    const s = memory();
    rememberDraft(draft('old', NOW - DRAFT_TTL_MS), s, NOW);
    rememberDraft(draft('new', NOW - DRAFT_TTL_MS + 1), s, NOW);

    expect(loadDrafts(s, NOW).map((d) => d.roomId)).toEqual(['new']);
  });

  it('drops a room 92 days after this browser first saw it, even when reopened since', () => {
    const s = memory();
    rememberDraft(draft('a', NOW - DRAFT_TTL_MS), s, NOW - DRAFT_TTL_MS);
    rememberDraft(draft('a', NOW - 1000), s, NOW - 1000);

    expect(loadDrafts(s, NOW)).toEqual([]);
  });

  it('ignores corrupt stored data', () => {
    expect(loadDrafts(memory('{not json'), NOW)).toEqual([]);
  });

  it('ignores stored entries with missing or wrong fields', () => {
    const good = { ...draft('a'), side: null, since: NOW };
    const s = memory(JSON.stringify([1, null, { roomId: 'x' }, { ...good, side: 'C' }, good]));

    expect(loadDrafts(s, NOW)).toEqual([good]);
  });

  it('sets the side without moving the entry', () => {
    const s = memory();
    rememberDraft(draft('a', NOW - 1), s, NOW);
    rememberDraft(draft('b'), s, NOW);
    setDraftSide('a', 'A', s);

    expect(loadDrafts(s, NOW).map((d) => [d.roomId, d.side])).toEqual([['b', null], ['a', 'A']]);
  });

  it('survives storage that refuses writes', () => {
    const s = { getItem: () => null, setItem: () => { throw new Error('quota'); } };

    expect(rememberDraft(draft('a'), s, NOW).map((d) => d.roomId)).toEqual(['a']);
  });
});

describe('trackRoom', () => {
  const fakeRoom = () => {
    const fns: (() => void)[] = [];
    return { role: 'spec', subscribe: (fn: () => void) => void fns.push(fn), emit() { fns.forEach((f) => f()); } };
  };

  it('records the room as watching, then the side once this browser takes one, and keeps it after leaving', () => {
    const s = memory();
    const room = fakeRoom();
    trackRoom(room, { roomId: 'r', presetRef: 'p', name: 'N' }, s, () => NOW);
    const before = loadDrafts(s, NOW)[0].side;
    room.role = 'B'; room.emit();
    const taken = loadDrafts(s, NOW)[0].side;
    room.role = 'spec'; room.emit();

    expect([before, taken, loadDrafts(s, NOW)[0]]).toEqual([null, 'B', { roomId: 'r', presetRef: 'p', name: 'N', side: 'B', at: NOW, since: NOW }]);
  });
});
