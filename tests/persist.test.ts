import { describe, expect, it } from 'vitest';
import { newPreset } from '../src/builder/edit';
import { applyPick, createState } from '../src/draft';
import { captainsOf } from '../src/captains';
import { canEditPreset, draftFromDoc, draftToDoc, isPresetExpired, PRESET_TTL_MS, presetFromDoc, presetToDoc, type PresetDoc } from '../src/persist/docs';
import { loadPreset, savePreset, type PresetStore, type Session } from '../src/persist/presets';
import { makePreset, started, step } from './fixtures';

const memoryStore = (): PresetStore & { docs: Map<string, PresetDoc> } => {
  const docs = new Map<string, PresetDoc>();
  return { docs, get: async (id) => docs.get(id) ?? null, set: async (id, d) => void docs.set(id, d) };
};

const session = (uid: string | null, now = 1000): Session => ({ uid, now: () => now, newId: () => 'new-id' });

describe('preset documents', () => {
  it('round-trips a preset', () => {
    const p = newPreset();

    expect(presetFromDoc(presetToDoc(p, 'u1', 1))).toEqual({ ok: true, value: p });
  });

  it('records the owner and timestamps', () => {
    const doc = presetToDoc(newPreset(), 'u1', 50);

    expect(doc).toMatchObject({ ownerUid: 'u1', createdAt: 50, updatedAt: 50 });
  });

  it('rejects stored text that is not JSON', () => {
    const doc = { ...presetToDoc(newPreset(), 'u1', 1), preset: '{oops' };

    expect(presetFromDoc(doc).ok).toBe(false);
  });

  it('rejects a stored preset that fails validation', () => {
    const doc = { ...presetToDoc(newPreset(), 'u1', 1), preset: JSON.stringify({ ...newPreset(), steps: [] }) };

    expect(presetFromDoc(doc).ok).toBe(false);
  });

  it('allows only the owner to edit', () => {
    const doc = presetToDoc(newPreset(), 'owner', 1);

    expect([canEditPreset(doc, 'owner'), canEditPreset(doc, 'other'), canEditPreset(doc, null)]).toEqual([true, false, false]);
  });

  it('expires 6 months after the last save, not after creation', () => {
    const doc = presetToDoc(newPreset(), 'owner', 1000, 0);

    expect([isPresetExpired(doc, 1000 + PRESET_TTL_MS - 1), isPresetExpired(doc, 1000 + PRESET_TTL_MS), isPresetExpired(doc, PRESET_TTL_MS)]).toEqual([false, true, false]);
  });

  it('keeps presets for 183 days', () => {
    expect(PRESET_TTL_MS).toBe(183 * 24 * 60 * 60 * 1000);
  });
});

describe('preset store use cases', () => {
  it('creates a preset under a new id', async () => {
    const store = memoryStore();

    const r = await savePreset(store, session('u1'), newPreset());

    expect(r).toEqual({ ok: true, value: 'new-id' });
    expect(store.docs.get('new-id')?.ownerUid).toBe('u1');
  });

  it('refuses to save when signed out', async () => {
    const store = memoryStore();

    const r = await savePreset(store, session(null), newPreset());

    expect(r.ok).toBe(false);
    expect(store.docs.size).toBe(0);
  });

  it('never writes an invalid preset', async () => {
    const store = memoryStore();

    const r = await savePreset(store, session('u1'), { ...newPreset(), steps: [] });

    expect(r.ok).toBe(false);
    expect(store.docs.size).toBe(0);
  });

  it('lets the owner update and keeps createdAt', async () => {
    const store = memoryStore();
    await savePreset(store, session('u1', 100), newPreset());

    await savePreset(store, session('u1', 200), { ...newPreset(), name: 'Renamed' }, 'new-id');

    expect(store.docs.get('new-id')).toMatchObject({ createdAt: 100, updatedAt: 200 });
  });

  it('refuses an update from another user and leaves the stored preset unchanged', async () => {
    const store = memoryStore();
    await savePreset(store, session('u1'), newPreset());
    const before = store.docs.get('new-id');

    const r = await savePreset(store, session('u2'), { ...newPreset(), name: 'Hijack' }, 'new-id');

    expect(r.ok).toBe(false);
    expect(store.docs.get('new-id')).toBe(before);
  });

  it('loads a saved preset by id', async () => {
    const store = memoryStore();
    const p = newPreset();
    await savePreset(store, session('u1'), p);

    expect(await loadPreset(store, 'new-id', () => 1000)).toEqual({ ok: true, value: p });
  });

  it('reports a missing preset', async () => {
    expect((await loadPreset(memoryStore(), 'nope')).ok).toBe(false);
  });

  it('refuses a preset not saved for 6 months', async () => {
    const store = memoryStore();
    await savePreset(store, session('u1', 1000), newPreset());

    const r = await loadPreset(store, 'new-id', () => 1000 + PRESET_TTL_MS);

    expect(r).toEqual({ ok: false, error: expect.stringContaining('expired') });
  });

  it('serves a preset until the day it expires', async () => {
    const store = memoryStore();
    await savePreset(store, session('u1', 1000), newPreset());

    expect((await loadPreset(store, 'new-id', () => 1000 + PRESET_TTL_MS - 1)).ok).toBe(true);
  });

  it('renews the expiry when the owner saves again', async () => {
    const store = memoryStore();
    await savePreset(store, session('u1', 1000), newPreset());
    await savePreset(store, session('u1', 1000 + PRESET_TTL_MS - 1), newPreset(), 'new-id');

    expect((await loadPreset(store, 'new-id', () => 1000 + PRESET_TTL_MS)).ok).toBe(true);
  });
});

describe('draft documents', () => {
  const draft = () => started(makePreset([step('A', 'ban', 'maps')]));

  it('exposes the fields the security rules inspect', () => {
    const s = draft();
    s.teams.A.owner = 'uA';

    expect(draftToDoc(s, 5)).toMatchObject({ ownerA: 'uA', ownerB: null, phase: 'drafting', turnIndex: 0 });
  });

  it('round-trips a legal draft', () => {
    const s = draft();

    const r = draftFromDoc(draftToDoc(s, 1));

    expect(r.ok && r.value.history).toEqual(s.history);
  });

  it('rejects a draft whose history is not a legal outcome', () => {
    const s = draft();
    s.history.push({ index: 0, team: 'B', action: 'ban', target: 'maps', itemId: 'm1', at: 0 } as never);
    s.turnIndex = 1;

    expect(draftFromDoc(draftToDoc(s, 1)).ok).toBe(false);
  });

  it('accepts a draft after a real pick', () => {
    const s = draft();
    applyPick(s, 'A', 'm1', 0, false);

    expect(draftFromDoc(draftToDoc(s, 1)).ok).toBe(true);
  });

  it('rejects a draft that embeds an invalid preset', () => {
    const s = draft();
    s.preset = { ...s.preset, steps: [] };

    expect(draftFromDoc(draftToDoc(s, 1)).ok).toBe(false);
  });

  it('rejects a document whose seat fields disagree with the state', () => {
    const s = draft();
    s.teams.A.owner = 'uA';

    const r = draftFromDoc({ ...draftToDoc(s, 1), ownerA: 'mallory' });

    expect(r.ok).toBe(false);
  });

  it('rejects a lobby draft that already has history', () => {
    const s = createState('t', makePreset([step('A', 'ban', 'maps')]), { A: 'A', B: 'B' }, 0);
    s.history.push({ index: 0, team: 'A', action: 'ban', target: 'maps', itemId: 'm1', auto: false });

    expect(draftFromDoc(draftToDoc(s, 1)).ok).toBe(false);
  });
});

const lobbyState = () => createState('r', makePreset([step('A', 'ban', 'maps')]), { A: 'A', B: 'B' }, 0);

describe('coin flip in draft documents', () => {
  it('keeps the coin flip outside the state blob', () => {
    const s = lobbyState();
    s.flip = { by: 'A', commit: 'c'.repeat(64), accept: '1', acceptedAt: 5 };

    const doc = draftToDoc(s, 0);
    const loaded = draftFromDoc(doc);

    expect(doc.flip).toEqual(s.flip);
    expect(JSON.parse(doc.state).flip).toBeUndefined();
    expect(loaded.ok && loaded.value.flip).toEqual(s.flip);
  });

  it('leaves the flip key out when there is none, so older drafts see no changed key', () => {
    const doc = draftToDoc(lobbyState(), 0);
    const loaded = draftFromDoc(doc);

    expect('flip' in doc).toBe(false);
    expect(loaded.ok && 'flip' in loaded.value).toBe(false);
  });

  it('ignores a flip smuggled into the state blob', () => {
    const doc = draftToDoc(lobbyState(), 0);
    doc.state = JSON.stringify({ ...JSON.parse(doc.state), flip: { by: 'A', commit: 'x' } });

    const loaded = draftFromDoc(doc);

    expect(loaded.ok && loaded.value.flip).toBeFalsy();
  });
});

describe('captains in draft documents', () => {
  it('keeps the captain list outside the state blob', () => {
    const s = lobbyState();
    s.captains = ['ua', 'ub'];

    const doc = draftToDoc(s, 0);
    const loaded = draftFromDoc(doc);

    expect(doc.captains).toEqual(['ua', 'ub']);
    expect(JSON.parse(doc.state).captains).toBeUndefined();
    expect(loaded.ok && loaded.value.captains).toEqual(['ua', 'ub']);
  });

  it('leaves an older draft without a captain list, so saving it adds no field the rules would refuse', () => {
    const s = lobbyState();
    delete s.captains;
    s.teams.A.owner = 'ua';
    s.teams.B.owner = 'ub';

    const loaded = draftFromDoc(draftToDoc(s, 0));

    expect(loaded.ok && 'captains' in draftToDoc(loaded.value, 1)).toBe(false);
    expect(loaded.ok && captainsOf(loaded.value)).toEqual(['ua', 'ub']);
  });

  it('ignores a captain list smuggled into the state blob', () => {
    const doc = draftToDoc(lobbyState(), 0);
    doc.state = JSON.stringify({ ...JSON.parse(doc.state), captains: ['x', 'y'] });

    const loaded = draftFromDoc(doc);

    expect(loaded.ok && loaded.value.captains).toEqual([]);
  });
});
