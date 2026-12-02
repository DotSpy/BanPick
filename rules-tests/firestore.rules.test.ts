import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, deleteField, doc, getDoc, getDocs, setDoc, setLogLevel, Timestamp, updateDoc } from 'firebase/firestore';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import { createState } from '../src/draft';
import { DRAFT_TTL_MS, draftToDoc } from '../src/persist/docs';
import { makePreset, step } from '../tests/fixtures';

let env: RulesTestEnvironment;

beforeAll(async () => {
  setLogLevel('silent'); // expected denials would otherwise flood the output
  env = await initializeTestEnvironment({
    projectId: 'demo-banpick-drafts',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});
afterAll(() => env.cleanup());
beforeEach(() => env.clearFirestore());

type Db = ReturnType<typeof as>;
const as = (uid: string) => env.authenticatedContext(uid).firestore();
const anon = () => env.unauthenticatedContext().firestore();
const seed = (path: string, data: object) =>
  env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), path), data));

const inDays = (days: number) => Timestamp.fromMillis(Date.now() + days * 24 * 60 * 60 * 1000);
const baseDraft = () => ({ ...draftToDoc(createState('r', makePreset([step('A', 'ban', 'maps')]), { A: 'A', B: 'B' }, 0), 0), expireAt: Timestamp.fromMillis(Date.now() + DRAFT_TTL_MS) });
const lobbyDraft = (seats: { ownerA?: string | null; ownerB?: string | null } = {}) => ({ ...baseDraft(), ...seats });
/** A lobby stored before captains existed: no captain list, so the old seat claim and release still apply. */
const legacyLobby = (seats: { ownerA?: string | null; ownerB?: string | null } = {}) => {
  const { captains: _, ...doc } = lobbyDraft(seats) as ReturnType<typeof lobbyDraft> & { captains?: string[] };
  return doc;
};
const draftingDraft = (over: object = {}) => ({
  ...baseDraft(),
  ownerA: 'ua',
  ownerB: 'ub',
  phase: 'drafting',
  turnIndex: 0,
  deadline: null,
  ...over,
});
const draftRef = (db: Db) => doc(db, 'drafts/r');

describe('rules: presets', () => {
  const now = Date.now();
  const sixMonths = 183 * 24 * 60 * 60 * 1000;
  const presetDoc = (over: object = {}) => ({ preset: '{}', ownerUid: 'owner', createdAt: now, updatedAt: now, ...over });
  const ref = (db: Db) => doc(db, 'presets/p1');

  it('lets a signed-in user read a preset by id', async () => {
    await seed('presets/p1', presetDoc());

    await assertSucceeds(getDoc(ref(as('anyone'))));
  });

  it('still serves a preset saved just under 6 months ago', async () => {
    await seed('presets/p1', presetDoc({ updatedAt: now - sixMonths + 60_000 }));

    await assertSucceeds(getDoc(ref(as('anyone'))));
  });

  it('refuses reading a preset not saved for 6 months, even for the owner', async () => {
    await seed('presets/p1', presetDoc({ updatedAt: now - sixMonths }));

    await assertFails(getDoc(ref(as('owner'))));
  });

  it('refuses a preset whose updatedAt is missing or not a number', async () => {
    await seed('presets/p1', { preset: '{}', ownerUid: 'owner', createdAt: now, updatedAt: 'later' });

    await assertFails(getDoc(ref(as('owner'))));
  });

  it('refuses creating a preset with updatedAt in the future', async () => {
    await assertFails(setDoc(ref(as('owner')), presetDoc({ updatedAt: now + 60 * 60 * 1000 })));
  });

  it('refuses an update that moves updatedAt into the future', async () => {
    await seed('presets/p1', presetDoc());

    await assertFails(updateDoc(ref(as('owner')), { preset: '{"v":2}', updatedAt: now + 60 * 60 * 1000 }));
  });

  it('refuses reads when signed out', async () => {
    await seed('presets/p1', presetDoc());

    await assertFails(getDoc(ref(anon())));
  });

  it('refuses listing presets', async () => {
    await seed('presets/p1', presetDoc());

    await assertFails(getDocs(collection(as('owner'), 'presets')));
  });

  it('lets a user create a preset owned by themselves', async () => {
    await assertSucceeds(setDoc(ref(as('owner')), presetDoc()));
  });

  it('refuses creating a preset on behalf of another uid', async () => {
    await assertFails(setDoc(ref(as('mallory')), presetDoc()));
  });

  it('refuses creating a preset with extra fields', async () => {
    await assertFails(setDoc(ref(as('owner')), presetDoc({ admin: true })));
  });

  it('refuses creating an oversized preset', async () => {
    await assertFails(setDoc(ref(as('owner')), presetDoc({ preset: 'x'.repeat(100_000) })));
  });

  it('refuses a preset that is not a string', async () => {
    await assertFails(setDoc(ref(as('owner')), presetDoc({ preset: { a: 1 } })));
  });

  it('lets the owner update the preset', async () => {
    await seed('presets/p1', presetDoc());

    await assertSucceeds(updateDoc(ref(as('owner')), { preset: '{"v":2}', updatedAt: 2 }));
  });

  it('refuses an update from another user', async () => {
    await seed('presets/p1', presetDoc());

    await assertFails(updateDoc(ref(as('mallory')), { preset: '{"v":2}', updatedAt: 2 }));
  });

  it('refuses the owner handing the preset to someone else', async () => {
    await seed('presets/p1', presetDoc());

    await assertFails(updateDoc(ref(as('owner')), { ownerUid: 'mallory' }));
  });

  it('refuses changing createdAt', async () => {
    await seed('presets/p1', presetDoc());

    await assertFails(updateDoc(ref(as('owner')), { createdAt: 99 }));
  });

  it('refuses deleting a preset, even for the owner', async () => {
    await seed('presets/p1', presetDoc());

    await assertFails(deleteDoc(ref(as('owner'))));
  });
});

describe('rules: drafts, access', () => {
  it('refuses reads when signed out', async () => {
    await seed('drafts/r', lobbyDraft());

    await assertFails(getDoc(draftRef(anon())));
  });

  it('lets a signed-in user create a draft and another read it', async () => {
    await assertSucceeds(setDoc(draftRef(as('u1')), lobbyDraft()));

    await assertSucceeds(getDoc(draftRef(as('u2'))));
  });

  it('refuses creating a draft without an empty captain list', async () => {
    const { captains: _, ...noList } = lobbyDraft() as { captains?: string[] };

    await assertFails(setDoc(draftRef(as('u1')), noList));
    await assertFails(setDoc(draftRef(as('u1')), { ...lobbyDraft(), captains: ['u1'] }));
  });

  it('refuses creating a draft when signed out', async () => {
    await assertFails(setDoc(draftRef(anon()), lobbyDraft()));
  });

  it('refuses deleting a draft, even for a seat owner', async () => {
    await seed('drafts/r', draftingDraft());

    await assertFails(deleteDoc(draftRef(as('ua'))));
  });
});

describe('rules: drafts, seats in the lobby', () => {
  it('lets a user claim an empty seat', async () => {
    await seed('drafts/r', legacyLobby());

    await assertSucceeds(updateDoc(draftRef(as('u1')), { ownerA: 'u1', state: 's', updatedAt: 1 }));
  });

  it('refuses claiming a seat in the name of another uid', async () => {
    await seed('drafts/r', legacyLobby());

    await assertFails(updateDoc(draftRef(as('u1')), { ownerA: 'u2', state: 's', updatedAt: 1 }));
  });

  it('refuses taking a seat that is already held', async () => {
    await seed('drafts/r', legacyLobby({ ownerA: 'ua' }));

    await assertFails(updateDoc(draftRef(as('u2')), { ownerA: 'u2', state: 's', updatedAt: 1 }));
  });

  it('refuses a claim that also changes the phase', async () => {
    await seed('drafts/r', legacyLobby());

    await assertFails(updateDoc(draftRef(as('u1')), { ownerA: 'u1', phase: 'drafting', state: 's', updatedAt: 1 }));
  });

  it('refuses claiming both seats in one write', async () => {
    await seed('drafts/r', legacyLobby());

    await assertFails(updateDoc(draftRef(as('u1')), { ownerA: 'u1', ownerB: 'u1', state: 's', updatedAt: 1 }));
  });

  it('refuses claiming a seat once the draft has started', async () => {
    await seed('drafts/r', draftingDraft({ ownerB: null }));

    await assertFails(updateDoc(draftRef(as('u2')), { ownerB: 'u2', state: 's', updatedAt: 1 }));
  });

  it('lets a seat owner release their own seat in the lobby', async () => {
    await seed('drafts/r', legacyLobby({ ownerA: 'ua' }));

    await assertSucceeds(updateDoc(draftRef(as('ua')), { ownerA: null, state: 's', updatedAt: 1 }));
  });

  it("refuses releasing someone else's seat", async () => {
    await seed('drafts/r', legacyLobby({ ownerA: 'ua' }));

    await assertFails(updateDoc(draftRef(as('u2')), { ownerA: null, state: 's', updatedAt: 1 }));
  });
});

const fourTurns = makePreset([step('A', 'ban', 'maps'), step('B', 'ban', 'maps'), step('A', 'ban', 'maps'), step('B', 'ban', 'maps')]);
const turnDraft = (over: object = {}) => ({ ...draftToDoc(createState('r', fourTurns, { A: 'A', B: 'B' }, 0), 0), ownerA: 'ua', ownerB: 'ub', phase: 'drafting', deadline: null, ...over });
const entry = (over: object = {}) => ({ index: 0, team: 'A', action: 'ban', target: 'maps', itemId: 'map-1', auto: false, ...over });
const overdue = { deadline: 1 };
const live = { deadline: Date.now() + 3_600_000 };
const later = { deadline: Date.now() + 60_000 };
const record = (e: object, over: object = {}) => ({ history: [e], turnIndex: 1, state: 's2', updatedAt: 2, ...over });
const afterFirst = (over: object = {}) => turnDraft({ history: [entry()], turnIndex: 1, ...over });

describe('rules: drafts, recording a turn', () => {
  it('lets the acting seat record its own entry and advance one turn', async () => {
    await seed('drafts/r', turnDraft());

    await assertSucceeds(updateDoc(draftRef(as('ua')), record(entry())));
  });

  it("refuses the other seat recording the acting team's entry", async () => {
    await seed('drafts/r', turnDraft());

    await assertFails(updateDoc(draftRef(as('ub')), record(entry())));
  });

  it('refuses an entry for a team that is not acting', async () => {
    await seed('drafts/r', turnDraft());

    await assertFails(updateDoc(draftRef(as('ua')), record(entry({ team: 'B' }))));
  });

  it('refuses an entry for a different turn index', async () => {
    await seed('drafts/r', turnDraft());

    await assertFails(updateDoc(draftRef(as('ua')), record(entry({ index: 1 }))));
  });

  it('refuses an entry with extra fields', async () => {
    await seed('drafts/r', turnDraft());

    await assertFails(updateDoc(draftRef(as('ua')), record({ ...entry(), admin: true })));
  });

  it('refuses a write from someone without a seat', async () => {
    await seed('drafts/r', turnDraft());

    await assertFails(updateDoc(draftRef(as('spectator')), record(entry())));
  });

  it('refuses recording two entries in one write', async () => {
    await seed('drafts/r', turnDraft());

    await assertFails(updateDoc(draftRef(as('ua')), { history: [entry(), entry({ index: 1, team: 'B' })], turnIndex: 2, state: 's2', updatedAt: 2 }));
  });

  it('refuses moving the turn without recording an entry', async () => {
    await seed('drafts/r', turnDraft());

    await assertFails(updateDoc(draftRef(as('ua')), { turnIndex: 1, state: 's2', updatedAt: 2 }));
  });

  it('refuses recording an entry without moving the turn', async () => {
    await seed('drafts/r', turnDraft());

    await assertFails(updateDoc(draftRef(as('ua')), record(entry(), { turnIndex: 0 })));
  });

  it('refuses moving the turn backwards', async () => {
    await seed('drafts/r', afterFirst());

    await assertFails(updateDoc(draftRef(as('ua')), { turnIndex: 0, state: 's2', updatedAt: 2 }));
  });

  it('refuses moving the turn past the end of the draft', async () => {
    await seed('drafts/r', turnDraft());

    await assertFails(updateDoc(draftRef(as('ua')), record(entry(), { turnIndex: 5 })));
  });

  it('refuses a seat rewriting an entry already recorded', async () => {
    await seed('drafts/r', afterFirst());

    await assertFails(updateDoc(draftRef(as('ub')), { history: [entry({ itemId: 'other' }), entry({ index: 1, team: 'B' })], turnIndex: 2, state: 's2', updatedAt: 2 }));
  });

  it('refuses a seat deleting a recorded entry', async () => {
    await seed('drafts/r', afterFirst());

    await assertFails(updateDoc(draftRef(as('ub')), { history: [], state: 's2', updatedAt: 2 }));
  });

  it('refuses a seat changing the preset', async () => {
    await seed('drafts/r', turnDraft());

    await assertFails(updateDoc(draftRef(as('ua')), { preset: '{}', state: 's2', updatedAt: 2 }));
  });

  it('refuses a seat changing the turn order', async () => {
    await seed('drafts/r', turnDraft());

    await assertFails(updateDoc(draftRef(as('ua')), { turnTeams: ['A', 'A', 'A', 'A'], state: 's2', updatedAt: 2 }));
  });

  it('refuses a seat changing seats while writing', async () => {
    await seed('drafts/r', turnDraft());

    await assertFails(updateDoc(draftRef(as('ua')), { ...record(entry()), ownerB: 'ua' }));
  });

  it('refuses a write with fields outside the allowed set', async () => {
    await seed('drafts/r', turnDraft());

    await assertFails(updateDoc(draftRef(as('ua')), { ...record(entry()), extra: 1 }));
  });

  it('lets either seat write state that changes nothing else', async () => {
    await seed('drafts/r', turnDraft());

    await assertSucceeds(updateDoc(draftRef(as('ub')), { state: 's2', updatedAt: 2 }));
  });
});

describe('rules: drafts, phase', () => {
  it('lets the draft start from the lobby', async () => {
    await seed('drafts/r', turnDraft({ phase: 'lobby' }));

    await assertSucceeds(updateDoc(draftRef(as('ua')), { phase: 'drafting', state: 's2', updatedAt: 2 }));
  });

  it('refuses skipping from the lobby to done', async () => {
    await seed('drafts/r', turnDraft({ phase: 'lobby' }));

    await assertFails(updateDoc(draftRef(as('ua')), { phase: 'done', state: 's2', updatedAt: 2 }));
  });

  it('refuses reopening a finished draft', async () => {
    await seed('drafts/r', turnDraft({ phase: 'done', turnIndex: 4 }));

    await assertFails(updateDoc(draftRef(as('ua')), { phase: 'drafting', state: 's2', updatedAt: 2 }));
  });
});

describe('rules: drafts, overdue timers', () => {
  const auto = (over: object = {}) => entry({ auto: true, ...over });

  it('lets the waiting seat commit an auto entry once the deadline has passed', async () => {
    await seed('drafts/r', turnDraft(overdue));

    await assertSucceeds(updateDoc(draftRef(as('ub')), record(auto())));
  });

  it('lets the acting seat commit its own auto entry once the deadline has passed', async () => {
    await seed('drafts/r', turnDraft(overdue));

    await assertSucceeds(updateDoc(draftRef(as('ua')), record(auto())));
  });

  it('refuses an auto entry before the deadline', async () => {
    await seed('drafts/r', turnDraft(live));

    await assertFails(updateDoc(draftRef(as('ub')), record(auto())));
  });

  it('refuses an auto entry when there is no deadline', async () => {
    await seed('drafts/r', turnDraft({ deadline: null }));

    await assertFails(updateDoc(draftRef(as('ub')), record(auto())));
  });

  it('refuses a manual entry from the waiting seat even when overdue', async () => {
    await seed('drafts/r', turnDraft(overdue));

    await assertFails(updateDoc(draftRef(as('ub')), record(entry())));
  });

  it('refuses a spectator advancing an overdue turn', async () => {
    await seed('drafts/r', turnDraft(overdue));

    await assertFails(updateDoc(draftRef(as('spectator')), record(auto())));
  });

  it('lets a seat end an overdue pause, which moves the deadline but not the turn', async () => {
    await seed('drafts/r', turnDraft(overdue));

    await assertSucceeds(updateDoc(draftRef(as('ub')), { ...later, state: 's2', updatedAt: 2 }));
  });

  it('refuses an overdue advance of more than one entry', async () => {
    await seed('drafts/r', turnDraft(overdue));

    await assertFails(updateDoc(draftRef(as('ub')), { history: [auto(), auto({ index: 1, team: 'B' })], turnIndex: 2, state: 's2', updatedAt: 2 }));
  });
});

describe('rules: drafts, confirmations', () => {
  const waiting = (over: object = {}) => turnDraft({ confirm: { A: false, B: false }, ...over });

  it('lets a seat set its own flag', async () => {
    await seed('drafts/r', waiting());

    await assertSucceeds(updateDoc(draftRef(as('ua')), { confirm: { A: true, B: false }, state: 's2', updatedAt: 2 }));
  });

  it("refuses a seat setting the other team's flag", async () => {
    await seed('drafts/r', waiting());

    await assertFails(updateDoc(draftRef(as('ua')), { confirm: { A: false, B: true }, state: 's2', updatedAt: 2 }));
  });

  it('lets the last confirmation clear the flags and start the timer', async () => {
    await seed('drafts/r', waiting({ confirm: { A: true, B: false } }));

    await assertSucceeds(updateDoc(draftRef(as('ub')), { confirm: null, ...later, state: 's2', updatedAt: 2 }));
  });

  it('refuses clearing the flags before the other team confirmed', async () => {
    await seed('drafts/r', waiting());

    await assertFails(updateDoc(draftRef(as('ua')), { confirm: null, state: 's2', updatedAt: 2 }));
  });

  it("refuses resetting the other team's flag without a new entry", async () => {
    await seed('drafts/r', waiting({ confirm: { A: true, B: false } }));

    await assertFails(updateDoc(draftRef(as('ub')), { confirm: { A: false, B: false }, state: 's2', updatedAt: 2 }));
  });

  it('lets the flags start unset when a new entry opens a confirmation', async () => {
    await seed('drafts/r', turnDraft());

    await assertSucceeds(updateDoc(draftRef(as('ua')), record(entry(), { confirm: { A: false, B: false } })));
  });
});

describe('rules: drafts, secret blind picks', () => {
  const salt = 'a'.repeat(32);
  const commit = createHash('sha256').update(`map-1:${salt}`).digest('hex');
  const secret = entry({ itemId: '', commit });
  const reveal = (over: object = {}) => ({ entry: 0, itemId: 'map-1', salt, at: 1, ...over });
  const committed = (over: object = {}) => afterFirst({ history: [secret], ...over });
  const publish = (uid: string, r: object[]) => updateDoc(draftRef(as(uid)), { reveals: r, updatedAt: 3 });

  it('lets the acting seat record a secret pick without its item', async () => {
    await seed('drafts/r', turnDraft());

    await assertSucceeds(updateDoc(draftRef(as('ua')), record(secret)));
  });

  it.each([
    ['names its item', entry({ commit })],
    ['has a malformed commit', entry({ itemId: '', commit: 'abc' })],
  ])('refuses a secret pick that %s', async (_, e) => {
    await seed('drafts/r', turnDraft());

    await assertFails(updateDoc(draftRef(as('ua')), record(e)));
  });

  it('lets the picker reveal its pick with the matching item and salt', async () => {
    await seed('drafts/r', committed());

    await assertSucceeds(publish('ua', [reveal()]));
  });

  it.each([
    ['names another item', 'ua', reveal({ itemId: 'map-2' })],
    ['uses another salt', 'ua', reveal({ salt: 'b'.repeat(32) })],
    ['is stamped with another turn', 'ua', reveal({ at: 0 })],
    ['is written by the opponent', 'ub', reveal()],
    ['points past the history', 'ua', reveal({ entry: 1 })],
  ])('refuses a reveal that %s', async (_, uid, r) => {
    await seed('drafts/r', committed());

    await assertFails(publish(uid, [r]));
  });

  it('refuses revealing an entry that has no commit', async () => {
    await seed('drafts/r', afterFirst());

    await assertFails(publish('ua', [reveal()]));
  });

  it('refuses rewriting a published reveal', async () => {
    await seed('drafts/r', committed({ reveals: [reveal()] }));

    await assertFails(publish('ua', [reveal({ itemId: 'map-2' })]));
  });

  it('refuses a reveal written together with a move', async () => {
    await seed('drafts/r', committed());

    await assertFails(updateDoc(draftRef(as('ua')), { reveals: [reveal()], history: [secret, entry({ index: 1, team: 'B' })], turnIndex: 2, updatedAt: 3 }));
  });

  it('refuses a reveal in the lobby', async () => {
    await seed('drafts/r', committed({ phase: 'lobby' }));

    await assertFails(publish('ua', [reveal()]));
  });
});

describe('rules: drafts, creation', () => {
  it('refuses creating a draft that already has reveals', async () => {
    await assertFails(setDoc(draftRef(as('u1')), { ...lobbyDraft(), reveals: [{ entry: 0, itemId: 'x', salt: 'a'.repeat(32), at: 0 }] }));
  });

  it('refuses creating a draft that already has history', async () => {
    await assertFails(setDoc(draftRef(as('u1')), { ...turnDraft(), phase: 'lobby', history: [entry()] }));
  });

  it('refuses creating a draft that is already drafting', async () => {
    await assertFails(setDoc(draftRef(as('u1')), turnDraft()));
  });

  it('refuses creating a draft with an oversized preset', async () => {
    await assertFails(setDoc(draftRef(as('u1')), { ...turnDraft(), phase: 'lobby', preset: 'x'.repeat(100_000) }));
  });

  it('refuses creating a draft without expireAt, which the TTL policy needs to delete it', async () => {
    const { expireAt: _, ...draft } = lobbyDraft();

    await assertFails(setDoc(draftRef(as('u1')), draft));
  });

  it('refuses an expireAt that is not a timestamp', async () => {
    await assertFails(setDoc(draftRef(as('u1')), { ...lobbyDraft(), expireAt: Date.now() + DRAFT_TTL_MS }));
  });

  it('refuses an expireAt more than 3 months away', async () => {
    await assertFails(setDoc(draftRef(as('u1')), { ...lobbyDraft(), expireAt: inDays(100) }));
  });

  it('refuses moving expireAt later', async () => {
    await seed('drafts/r', lobbyDraft());

    await assertFails(updateDoc(draftRef(as('u1')), { ownerA: 'u1', state: 's', updatedAt: 1, expireAt: inDays(93) }));
  });
});

describe('rules: presets, image links', () => {
  const stored = (image: string) => ({ preset: JSON.stringify({ pools: { a: { items: [{ id: 'x', name: 'X', image }] } } }), ownerUid: 'owner', createdAt: 1, updatedAt: 1 });
  const ref = (db: Db) => doc(db, 'presets/p2');

  it('accepts an https image link', async () => {
    await assertSucceeds(setDoc(ref(as('owner')), stored('https://example.com/a.png')));
  });

  it.each(['http://example.com/a.png', 'javascript:alert(1)', 'data:image/png;base64,AA', '', '//example.com/a.png'])('refuses the image link %j', async (image) => {
    await assertFails(setDoc(ref(as('owner')), stored(image)));
  });

  it('refuses an update that introduces a non-https image link', async () => {
    await seed('presets/p2', stored('https://example.com/a.png'));

    await assertFails(updateDoc(ref(as('owner')), { preset: stored('http://example.com/a.png').preset, updatedAt: 2 }));
  });
});

// Lobby with two joined captains (ua, ub) and no seats yet, unless `over` says otherwise
const captainsDraft = (over: object = {}) => lobbyDraft({ captains: ['ua', 'ub'], ...over });
const writeAs = (uid: string, data: object) => updateDoc(draftRef(as(uid)), { state: 's2', updatedAt: 2, ...data });

describe('rules: drafts, captains', () => {
  it('lets a user join as the first captain', async () => {
    await seed('drafts/r', lobbyDraft());

    await assertSucceeds(writeAs('ua', { captains: ['ua'] }));
  });

  it.each([
    ['as a third captain', captainsDraft(), 'uc', { captains: ['ua', 'ub', 'uc'] }],
    ['twice', lobbyDraft({ captains: ['ua'] }), 'ua', { captains: ['ua', 'ua'] }],
    ['in the name of another uid', lobbyDraft(), 'ua', { captains: ['ux'] }],
    ['and take a seat before sides are settled', lobbyDraft({ captains: ['ua'] }), 'ub', { captains: ['ua', 'ub'], ownerA: 'ub' }],
  ])('refuses joining %s', async (_, draft, uid, data) => {
    await seed('drafts/r', draft);

    await assertFails(writeAs(uid, data));
  });

  it('seats a captain who joins after the other captain left a settled lobby', async () => {
    await seed('drafts/r', lobbyDraft({ captains: ['ua'], ownerA: 'ua' }));

    await assertFails(writeAs('uc', { captains: ['ua', 'uc'] }));
    await assertSucceeds(writeAs('uc', { captains: ['ua', 'uc'], ownerB: 'uc' }));
  });

  it('lets a captain leave, freeing their seat', async () => {
    await seed('drafts/r', captainsDraft({ ownerA: 'ua', ownerB: 'ub' }));

    await assertSucceeds(writeAs('ub', { captains: ['ua'], ownerB: null }));
  });

  it('refuses removing another captain', async () => {
    await seed('drafts/r', captainsDraft());

    await assertFails(writeAs('ua', { captains: ['ua'] }));
  });

  it('lets a captain pick sides by hand, seating both captains', async () => {
    await seed('drafts/r', captainsDraft());

    await assertSucceeds(writeAs('ub', { ownerA: 'ub', ownerB: 'ua' }));
  });

  it.each([
    ['taking both seats', captainsDraft(), { ownerA: 'ub', ownerB: 'ub' }],
    ['seating a stranger', captainsDraft(), { ownerA: 'ub', ownerB: 'ux' }],
    ['with one captain', lobbyDraft({ captains: ['ub'] }), { ownerA: 'ub' }],
    ['once sides are settled', captainsDraft({ ownerA: 'ua', ownerB: 'ub' }), { ownerA: 'ub', ownerB: 'ua' }],
    ['during a coin flip', captainsDraft({ flip: { by: 'ua', commit: 'c'.repeat(64) } }), { ownerA: 'ub', ownerB: 'ua' }],
  ])('refuses a hand pick %s', async (_, draft, owners) => {
    await seed('drafts/r', draft);

    await assertFails(writeAs('ub', owners));
  });

  it('refuses the old seat claim on a draft with captains', async () => {
    await seed('drafts/r', captainsDraft());

    await assertFails(writeAs('ux', { ownerA: 'ux' }));
  });

  it('refuses the old seat claim on a new draft, so visitors join by name', async () => {
    await seed('drafts/r', lobbyDraft());

    await assertFails(writeAs('ua', { ownerA: 'ua' }));
  });

  it('still lets an older draft without captains claim seats', async () => {
    await seed('drafts/r', legacyLobby());

    await assertSucceeds(writeAs('ua', { ownerA: 'ua' }));
  });

  it('lets an unseated captain rename', async () => {
    await seed('drafts/r', captainsDraft());

    await assertSucceeds(writeAs('ua', {}));
  });

  it('refuses starting the draft before sides are settled', async () => {
    await seed('drafts/r', captainsDraft({ ownerA: 'ua' }));

    await assertFails(writeAs('ua', { phase: 'drafting' }));
  });

  it('refuses creating a draft that already lists captains', async () => {
    await assertFails(setDoc(draftRef(as('ua')), { ...lobbyDraft(), captains: ['ua'] }));
  });
});

describe('rules: drafts, coin flip', () => {
  const salt = 'a'.repeat(32);
  const commitOf = (bit: string) => createHash('sha256').update(`${bit}:${salt}`).digest('hex');
  const proposed = { by: 'ua', commit: commitOf('0') };
  const accepted = (ago = 0, bit = '0') => ({ ...proposed, accept: bit, acceptedAt: Date.now() - ago, acceptedBy: 'ub' });
  // Proposer bit 0, accepter bit 0: ua wins
  const revealed = (bit = '0') => ({ ...accepted(1000, bit), reveal: { bit: '0', salt } });
  const withFlip = (flip?: object, over: object = {}) => captainsDraft({ ...(flip ? { flip } : {}), ...over });

  it('lets a captain propose once two captains have joined', async () => {
    await seed('drafts/r', withFlip());

    await assertSucceeds(writeAs('ua', { flip: proposed }));
  });

  it('lets a captain propose after sides were picked by hand', async () => {
    await seed('drafts/r', withFlip(undefined, { ownerA: 'ua', ownerB: 'ub' }));

    await assertSucceeds(writeAs('ua', { flip: proposed }));
  });

  it.each([
    ['with one captain', lobbyDraft({ captains: ['ua'] }), 'ua', proposed],
    ['by a non-captain', withFlip(), 'ux', { by: 'ux', commit: commitOf('0') }],
    ['over an existing flip', withFlip(proposed), 'ub', { by: 'ub', commit: commitOf('1') }],
    ['in the name of the other captain', withFlip(), 'ua', { by: 'ub', commit: commitOf('0') }],
    ['with a malformed commit', withFlip(), 'ua', { by: 'ua', commit: 'abc' }],
    ['with the accept filled in', withFlip(), 'ua', { ...proposed, accept: '0', acceptedAt: Date.now(), acceptedBy: 'ua' }],
  ])('refuses a proposal %s', async (_, draft, uid, flip) => {
    await seed('drafts/r', draft);

    await assertFails(writeAs(uid, { flip }));
  });

  it('lets either captain decline or cancel before acceptance', async () => {
    await seed('drafts/r', withFlip(proposed));

    await assertSucceeds(writeAs('ub', { flip: deleteField() }));
  });

  it('refuses clearing an accepted flip', async () => {
    await seed('drafts/r', withFlip(accepted()));

    await assertFails(writeAs('ua', { flip: deleteField() }));
  });

  it('lets the other captain accept', async () => {
    await seed('drafts/r', withFlip(proposed));

    await assertSucceeds(writeAs('ub', { flip: accepted() }));
  });

  it.each([
    ['by the proposer', 'ua', { ...accepted(), acceptedBy: 'ua' }],
    ['by a non-captain', 'ux', { ...accepted(), acceptedBy: 'ux' }],
    ['naming someone else as the accepter', 'ub', { ...accepted(), acceptedBy: 'ux' }],
    ['with a made-up time', 'ub', accepted(60_000)],
    ['backdated to shorten the reveal window', 'ub', accepted(8_000)],
    ['with a bad bit', 'ub', { ...accepted(), accept: '2' }],
  ])('refuses an acceptance %s', async (_, uid, flip) => {
    await seed('drafts/r', withFlip(proposed));

    await assertFails(writeAs(uid, { flip }));
  });

  it('lets the proposer reveal the committed bit', async () => {
    const flip = accepted(1000);
    await seed('drafts/r', withFlip(flip));

    await assertSucceeds(writeAs('ua', { flip: { ...flip, reveal: { bit: '0', salt } } }));
  });

  it.each([
    ['with another bit', 'ua', { bit: '1', salt }],
    ['by the other captain', 'ub', { bit: '0', salt }],
  ])('refuses a reveal %s', async (_, uid, reveal) => {
    const flip = accepted(1000);
    await seed('drafts/r', withFlip(flip));

    await assertFails(writeAs(uid, { flip: { ...flip, reveal } }));
  });

  it('lets the accepter claim a forfeit 15 s after accepting', async () => {
    const flip = accepted(16_000);
    await seed('drafts/r', withFlip(flip));

    await assertSucceeds(writeAs('ub', { flip: { ...flip, forfeit: true } }));
  });

  it.each([
    ['too early', 'ub', 5_000, ['ua', 'ub']],
    ['by the proposer', 'ua', 16_000, ['ua', 'ub']],
    ['by a captain who joined after the accepter left', 'uc', 16_000, ['ua', 'uc']],
  ])('refuses a forfeit %s', async (_, uid, ago, captains) => {
    const flip = accepted(ago as number);
    await seed('drafts/r', withFlip(flip, { captains }));

    await assertFails(writeAs(uid as string, { flip: { ...flip, forfeit: true } }));
  });

  it('lets the winner choose a side, seating the other captain opposite', async () => {
    const flip = revealed();
    await seed('drafts/r', withFlip(flip));

    await assertSucceeds(writeAs('ua', { flip: { ...flip, side: 'B' }, ownerA: 'ub', ownerB: 'ua' }));
  });

  it('lets the winner override sides picked by hand', async () => {
    const flip = revealed();
    await seed('drafts/r', withFlip(flip, { ownerA: 'ub', ownerB: 'ua' }));

    await assertSucceeds(writeAs('ua', { flip: { ...flip, side: 'A' }, ownerA: 'ua', ownerB: 'ub' }));
  });

  it('lets the winner choose when the loser has left', async () => {
    const flip = revealed();
    await seed('drafts/r', withFlip(flip, { captains: ['ua'] }));

    await assertSucceeds(writeAs('ua', { flip: { ...flip, side: 'A' }, ownerA: 'ua' }));
  });

  it('lets the accepter choose after winning by forfeit', async () => {
    const flip = { ...accepted(16_000), forfeit: true };
    await seed('drafts/r', withFlip(flip));

    await assertSucceeds(writeAs('ub', { flip: { ...flip, side: 'B' }, ownerA: 'ua', ownerB: 'ub' }));
  });

  it.each([
    ['by the loser', 'ub', { side: 'A' }, { ownerA: 'ub', ownerB: 'ua' }],
    ['that seats a stranger', 'ua', { side: 'A' }, { ownerA: 'ua', ownerB: 'ux' }],
    ['that leaves the other captain out', 'ua', { side: 'A' }, { ownerA: 'ua' }],
    ['that puts the winner on the other side', 'ua', { side: 'A' }, { ownerA: 'ub', ownerB: 'ua' }],
  ])('refuses a side choice %s', async (_, uid, extra, owners) => {
    const flip = revealed();
    await seed('drafts/r', withFlip(flip));

    await assertFails(writeAs(uid, { flip: { ...flip, ...extra }, ...owners }));
  });

  it('refuses choosing a side twice', async () => {
    const flip = { ...revealed(), side: 'A' };
    await seed('drafts/r', withFlip(flip, { ownerA: 'ua', ownerB: 'ub' }));

    await assertFails(writeAs('ua', { flip: { ...flip, side: 'B' }, ownerA: 'ub', ownerB: 'ua' }));
  });

  it('clears an unaccepted flip when a captain leaves', async () => {
    await seed('drafts/r', withFlip(proposed));

    await assertSucceeds(writeAs('ub', { captains: ['ua'], flip: deleteField() }));
  });

  it('keeps an accepted flip when the loser leaves', async () => {
    await seed('drafts/r', withFlip(revealed()));

    await assertSucceeds(writeAs('ub', { captains: ['ua'] }));
    await seed('drafts/r', withFlip(revealed()));
    await assertFails(writeAs('ub', { captains: ['ua'], flip: deleteField() }));
  });

  it('refuses a leave that keeps an unaccepted flip for a newcomer to accept', async () => {
    await seed('drafts/r', withFlip(proposed));

    await assertFails(writeAs('ua', { captains: ['ub'] }));
  });

  it('refuses the accepter leaving while the coin is awaited', async () => {
    await seed('drafts/r', withFlip(accepted(1000)));

    await assertFails(writeAs('ub', { captains: ['ua'] }));
  });

  it('clears a settled flip when the last seated captain leaves, and only then', async () => {
    const settled = { ...revealed(), side: 'A' };
    await seed('drafts/r', withFlip(settled, { ownerA: 'ua', ownerB: 'ub' }));
    await assertFails(writeAs('ub', { captains: ['ua'], ownerB: null, flip: deleteField() }));
    await seed('drafts/r', withFlip(settled, { captains: ['ua'], ownerA: 'ua' }));

    await assertSucceeds(writeAs('ua', { captains: [], ownerA: null, flip: deleteField() }));
  });

  it('refuses the winner leaving before choosing a side', async () => {
    await seed('drafts/r', withFlip(revealed()));

    await assertFails(writeAs('ua', { captains: ['ub'] }));
  });

  it('refuses starting the draft while the flip is unsettled', async () => {
    await seed('drafts/r', withFlip(revealed(), { ownerA: 'ua', ownerB: 'ub' }));

    await assertFails(writeAs('ua', { phase: 'drafting' }));
  });

  it('lets the draft start once a side is chosen', async () => {
    await seed('drafts/r', withFlip({ ...revealed(), side: 'A' }, { ownerA: 'ua', ownerB: 'ub' }));

    await assertSucceeds(writeAs('ua', { phase: 'drafting' }));
  });

  it('refuses creating a draft that already carries a flip', async () => {
    await assertFails(setDoc(draftRef(as('ua')), { ...lobbyDraft(), flip: proposed }));
  });
});
