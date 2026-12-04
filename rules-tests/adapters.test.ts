import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, setLogLevel, type Timestamp } from 'firebase/firestore';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createState } from '../src/draft';
import { DRAFT_TTL_MS, draftToDoc, type DraftDoc, type PresetDoc } from '../src/persist/docs';
import { firestorePresetStore } from '../src/persist/firestore';
import { Room } from '../src/room/room';
import { firestoreDraftStore } from '../src/room/firestore';
import { makePreset, step } from '../tests/fixtures';

let env: RulesTestEnvironment;

beforeAll(async () => {
  setLogLevel('silent');
  env = await initializeTestEnvironment({
    projectId: 'demo-banpick-drafts',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});
afterAll(() => env.cleanup());
beforeEach(() => env.clearFirestore());

const dbFor = (uid: string) => env.authenticatedContext(uid).firestore();
const preset = makePreset([step('A', 'ban', 'maps'), step('B', 'ban', 'maps')]);
const newDraft = (): DraftDoc => draftToDoc(createState('r', preset, { A: 'A', B: 'B' }, 0), 0);
const waitFor = async (cond: () => boolean) => {
  for (let i = 0; i < 100 && !cond(); i++) await new Promise((r) => setTimeout(r, 50));
  expect(cond()).toBe(true);
};

describe('firestorePresetStore against the emulator', () => {
  const now = Date.now();
  const doc: PresetDoc = { preset: '{"x":1}', ownerUid: 'owner', createdAt: now, updatedAt: now };

  it('returns null for a missing preset', async () => {
    const store = firestorePresetStore(dbFor('owner'));

    expect(await store.get('none')).toBeNull();
  });

  it('round-trips a preset document', async () => {
    const store = firestorePresetStore(dbFor('owner'));

    await store.set('p1', doc);

    expect(await store.get('p1')).toEqual(doc);
  });

  it('rejects an update by a non-owner', async () => {
    await firestorePresetStore(dbFor('owner')).set('p1', doc);

    const attempt = firestorePresetStore(dbFor('intruder')).set('p1', { ...doc, preset: '{}' });

    await expect(attempt).rejects.toThrow();
  });
});

describe('firestoreDraftStore against the emulator', () => {
  it('create does not overwrite an existing draft', async () => {
    const store = firestoreDraftStore(dbFor('u1'));
    await store.create('r', { ...newDraft(), ownerA: 'u1' });

    await store.create('r', newDraft());

    let seen: DraftDoc | null = null;
    store.subscribe('r', (d) => (seen = d), () => {});
    await waitFor(() => seen !== null);
    expect(seen!.ownerA).toBe('u1');
  });

  it('create stamps expireAt 3 months after the draft was created, for the TTL policy', async () => {
    const store = firestoreDraftStore(dbFor('u1'));
    await store.create('r', { ...newDraft(), updatedAt: 1_000 });

    let seen: (DraftDoc & { expireAt?: Timestamp }) | null = null;
    store.subscribe('r', (d) => (seen = d), () => {});
    await waitFor(() => seen !== null);
    expect(seen!.expireAt?.toMillis()).toBe(1_000 + DRAFT_TTL_MS);
  });

  it('subscribe reports null for a missing draft', async () => {
    const store = firestoreDraftStore(dbFor('u1'));
    let called = false;
    let seen: DraftDoc | null = newDraft();

    store.subscribe('missing', (d) => { seen = d; called = true; }, () => {});

    await waitFor(() => called);
    expect(seen).toBeNull();
  });

  it('transact applies the change atomically and notifies subscribers', async () => {
    const store = firestoreDraftStore(dbFor('u1'));
    await store.create('r', newDraft());
    let seen: DraftDoc | null = null;
    store.subscribe('r', (d) => (seen = d), () => {});

    await store.transact('r', (cur) => ({ ...cur!, captains: ['u1'] }));

    await waitFor(() => (seen as DraftDoc | null)?.captains?.[0] === 'u1');
  });

  it('transact removes a flip the new document no longer has', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const store = firestoreDraftStore(ctx.firestore());
      await store.create('r', { ...newDraft(), flip: { by: 'A', commit: 'c'.repeat(64) } });

      await store.transact('r', (cur) => {
        const { flip: _, ...rest } = cur!;
        return rest;
      });

      expect((await getDoc(doc(ctx.firestore(), 'drafts/r'))).data()).not.toHaveProperty('flip');
    });
  });
});

describe('Room over Firestore', () => {
  const openAs = async (uid: string, p = preset) => {
    const room = new Room({ store: firestoreDraftStore(dbFor(uid)), roomId: 'r', preset: p, uid, now: () => Date.now() });
    await room.open();
    return room;
  };
  const captains = async (p = preset) => {
    const a = await openAs('ua', p);
    const b = await openAs('ub', p);
    await a.joinCaptain('Alice');
    await b.joinCaptain('Bob');
    return { a, b };
  };

  it('lets two captains join and settle sides, and keeps a third visitor watching', async () => {
    const { a, b } = await captains();
    const c = await openAs('uc');

    await c.joinCaptain('Cy');
    await a.pickSide('A');
    // Each room learns its seat from its own snapshot, so wait for both.
    await waitFor(() => a.role === 'A' && b.role === 'B');

    expect([a.role, c.isCaptain, c.notice]).toEqual(['A', false, expect.stringMatching(/Two captains/)]);
    [a, b, c].forEach((r) => r.dispose());
  });

  it('runs a coin flip through the rules and seats the winner on the chosen side', async () => {
    const { a, b } = await captains();

    await a.proposeFlip();
    await waitFor(() => !!b.state?.flip);
    await b.acceptFlip();
    await waitFor(() => !!b.state?.flip?.reveal);
    const [winner, loser] = b.state!.flip!.reveal!.bit === b.state!.flip!.accept ? [a, b] : [b, a];
    await waitFor(() => !!winner.state?.flip?.reveal);
    await winner.chooseSide('B');
    await waitFor(() => winner.role === 'B' && loser.role === 'A');

    expect([winner.role, winner.notice, loser.notice]).toEqual(['B', null, null]);
    [a, b].forEach((r) => r.dispose());
  });

  it('keeps a blind pick secret in the stored draft until the picker reveals it at the end', async () => {
    const blind = makePreset([step('A', 'pick', 'divisions', { blind: true, reveal: 'end' }), step('B', 'pick', 'divisions')]);
    const stored = async () => (await getDoc(doc(dbFor('ua'), 'drafts/r'))).data() as DraftDoc;
    const { a, b } = await captains(blind);
    await a.pickSide('A');
    await a.setReady(true);
    await b.setReady(true);

    await a.act('cav');
    await waitFor(() => b.state?.history.length === 1);
    const whilePlaying = await stored();
    await b.act('gd');
    await waitFor(() => (b.state?.reveals?.length ?? 0) === 1);

    expect([JSON.stringify({ ...whilePlaying, preset: '' }).includes('cav'), b.state!.reveals![0].itemId, a.notice, b.notice, b.integrity]).toEqual([false, 'cav', null, null, null]);
    [a, b].forEach((r) => r.dispose());
  });
});
