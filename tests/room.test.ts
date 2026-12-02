import { describe, expect, it } from 'vitest';
import { currentTurn, type DraftState } from '../src/draft';
import type { Team } from '../src/model';
import { draftResults } from '../src/results';
import { visibleHistory } from '../src/rules';
import { freeSeat } from '../src/room/claim';
import { Room } from '../src/room/room';
import { memoryDraftStore } from './memory-store';
import { lobby, makePreset, step, seatRooms } from './fixtures';

describe('freeing a seat', () => {
  it('clears the seat and resets its name to the default', () => {
    const s = lobby(makePreset([step('A', 'ban', 'maps')]));
    Object.assign(s.teams.A, { owner: 'u1', name: 'Ann', captain: 'Ann' });

    freeSeat(s, 'A');

    expect(s.teams.A).toMatchObject({ owner: null, connected: false, ready: false, captain: null, name: 'Team A' });
  });
});

describe('room', () => {
  const setup = (steps = [step('A', 'ban', 'maps', { timer: 30 }), step('B', 'pick', 'maps')], over = {}) => {
    const { store, docs } = memoryDraftStore();
    const clock = { t: 1000 };
    const preset = makePreset(steps, over);
    const room = (uid: string, secrets?: Pick<Storage, 'getItem' | 'setItem'>) => new Room({ store, roomId: 'r', preset, uid, now: () => clock.t, secrets });
    return { docs, clock, room };
  };
  const watching = async (r: Room) => {
    await r.open();
    return r;
  };
  const captains = async (s: ReturnType<typeof setup>, a = s.room('ua'), b = s.room('ub')) => {
    await seatRooms(a, b);
    return { a, b };
  };
  const startDraft = async (s: ReturnType<typeof setup>) => {
    const { a, b } = await captains(s);
    await a.setReady(true);
    await b.setReady(true);
    return { a, b };
  };

  it('seats two captains and a spectator', async () => {
    const s = setup();

    const { a, b } = await captains(s);
    const spec = await watching(s.room('us'));

    expect([a.role, b.role, spec.role]).toEqual(['A', 'B', 'spec']);
  });

  it('restores the seat when the same browser reopens the room', async () => {
    const s = setup();
    await captains(s);

    const again = await watching(s.room('ub'));

    expect(again.role).toBe('B');
  });

  it('starts the draft when both captains are ready', async () => {
    const s = setup();

    const { a } = await startDraft(s);

    expect(a.state?.phase).toBe('drafting');
  });

  it('does not start with only one captain ready', async () => {
    const s = setup();
    const { a } = await captains(s);

    await a.setReady(true);

    expect(a.state?.phase).toBe('lobby');
  });

  it('refuses a pick out of turn and leaves the history untouched', async () => {
    const s = setup();
    const { b } = await startDraft(s);

    await b.act('map-1');

    expect(b.notice).toBe('Not your turn');
    expect(b.state?.history).toEqual([]);
  });

  it('applies the acting captain\'s pick and shows it to the other captain', async () => {
    const s = setup();
    const { a, b } = await startDraft(s);

    await a.act('map-1');

    expect(b.state?.history.map((e) => e.itemId)).toEqual(['map-1']);
  });

  it('records which seat owner made a pick', async () => {
    const s = setup();
    const { a } = await startDraft(s);

    await a.act('map-1');

    expect(a.state?.history[0].by).toBe('ua');
  });

  it('refuses actions from a spectator', async () => {
    const s = setup();
    await startDraft(s);
    const spec = await watching(s.room('us'));

    await spec.act('map-1');

    expect(spec.notice).toBe('You do not hold a seat');
  });

  it('refuses leaving once the draft has started', async () => {
    const s = setup();
    const { a } = await startDraft(s);

    await a.leave();

    expect([a.notice, a.role]).toEqual([expect.stringMatching(/cannot leave/), 'A']);
  });

  it('does nothing on tick before the deadline', async () => {
    const s = setup();
    const { a } = await startDraft(s);
    s.clock.t += 29_000;

    await a.tick();

    expect(a.state?.history).toEqual([]);
  });

  it('auto-picks the selected item once the timer has run out', async () => {
    const s = setup();
    const { a, b } = await startDraft(s);
    await a.select('map-2');
    s.clock.t += 31_000;

    await b.tick();

    expect(b.state?.history).toMatchObject([{ itemId: 'map-2', auto: true }]);
  });

  it('marks a timer pick drawn at random with the dice flag', async () => {
    const s = setup();
    const { b } = await startDraft(s);
    s.clock.t += 31_000;

    await b.tick();

    expect(b.state?.history).toMatchObject([{ auto: true, random: true }]);
  });

  it('does not mark the selected item confirmed by the timer as random', async () => {
    const s = setup();
    const { a, b } = await startDraft(s);
    await a.select('map-2');
    s.clock.t += 31_000;

    await b.tick();

    expect(b.state?.history[0].random).toBeFalsy();
  });

  it('keeps a draft with a random timer pick valid for the next move', async () => {
    const s = setup();
    const { a, b } = await startDraft(s);
    s.clock.t += 31_000;
    await b.tick();

    await b.act(b.state!.history[0].itemId === 'map-1' ? 'map-2' : 'map-1');

    expect([a.notice, b.notice, b.state?.history.length]).toEqual([null, null, 2]);
  });

  it('advances only once when two browsers tick the same overdue timer', async () => {
    const s = setup();
    const { a, b } = await startDraft(s);
    s.clock.t += 31_000;

    await Promise.all([a.tick(), b.tick()]);

    expect(a.state?.history).toHaveLength(1);
  });

  it('ends a timed pause on tick, then allows the pick', async () => {
    const s = setup([step('A', 'ban', 'maps', { timer: 30, pause: 10 })]);
    const { a } = await startDraft(s);
    const pausedPick = (await a.act('map-1'), a.notice);
    s.clock.t += 11_000;

    await a.tick();
    await a.act('map-1');

    expect(pausedPick).toBe('Paused before this step');
    expect(a.state?.history).toHaveLength(1);
  });

  it('holds the turn until both captains confirm a ready gate', async () => {
    const s = setup([step('A', 'ban', 'maps', { pause: 'ready' })]);
    const { a, b } = await startDraft(s);
    await a.confirmNext();
    const afterOne = (await a.act('map-1'), a.notice);

    await b.confirmNext();
    await a.act('map-1');

    expect(afterOne).toMatch(/must confirm/);
    expect(a.state?.history).toHaveLength(1);
  });

  describe('secret blind picks', () => {
    const blindSteps = (over = {}) => [step('A', 'pick', 'divisions', { blind: true, reveal: 'end', ...over }), step('B', 'pick', 'divisions')];
    const settle = () => new Promise((r) => setTimeout(r, 0));
    const stored = (s: ReturnType<typeof setup>) => JSON.stringify({ ...s.docs.get('r')!, preset: '' });

    it('keeps a blind pick hidden from the opponent and shows it to the picker', async () => {
      const s = setup(blindSteps());
      const { a, b } = await startDraft(s);
      await a.act('cav');

      expect([visibleHistory(b.state!, currentTurn(b.state!), 'B')[0].itemId, visibleHistory(a.state!, currentTurn(a.state!), 'A')[0].itemId]).toEqual(['', 'cav']);
    });

    it('stores only a commitment in the shared draft', async () => {
      const s = setup(blindSteps());
      const { a } = await startDraft(s);
      await a.act('cav');

      expect([stored(s).includes('cav'), s.docs.get('r')!.history[0].commit]).toEqual([false, expect.stringMatching(/^[0-9a-f]{64}$/)]);
    });

    it('keeps the pending choice in the picker\'s browser', async () => {
      const s = setup(blindSteps());
      const { a } = await startDraft(s);

      await a.select('cav');

      expect([a.selection?.itemId, stored(s).includes('cav')]).toEqual(['cav', false]);
    });

    it('refuses repeating one of its own secret picks', async () => {
      const s = setup([step('A', 'pick', 'divisions', { blind: true, count: 2 }), step('B', 'pick', 'divisions')]);
      const { a } = await startDraft(s);
      await a.act('cav');

      await a.act('cav');

      expect([a.notice, a.state!.history]).toEqual(['Item not available', [expect.objectContaining({ itemId: 'cav' })]]);
    });

    it('reveals the pick to everyone once the draft is done', async () => {
      const s = setup(blindSteps());
      const { a, b } = await startDraft(s);
      await a.act('cav');
      await b.act('gd');
      await settle();

      expect([visibleHistory(b.state!, null, 'B').map((e) => e.itemId), b.integrity]).toEqual([['cav', 'gd'], null]);
    });

    it('leaves a pick unrevealed when the picker\'s browser lost its secret', async () => {
      const s = setup(blindSteps());
      const secrets = new Map<string, string>();
      const { a, b } = await captains(s, s.room('ua', { getItem: (k) => secrets.get(k) ?? null, setItem: (k, v) => void secrets.set(k, v) }));
      await a.setReady(true);
      await b.setReady(true);
      await a.act('cav');
      secrets.clear();
      await b.act('gd');
      await settle();

      expect(draftResults(b.state!, 'B').steps.map((x) => x.label)).toEqual(['Not revealed', 'gd']);
    });

    it('lets only the picker\'s browser resolve a secret turn that ran out of time', async () => {
      const s = setup(blindSteps({ timer: 30 }));
      const { a, b } = await startDraft(s);
      s.clock.t += 31_000;

      await b.tick();
      const afterB = s.docs.get('r')!.history.length;
      await a.tick();

      expect([afterB, s.docs.get('r')!.history[0]]).toEqual([0, expect.objectContaining({ auto: true, itemId: '', commit: expect.any(String) })]);
    });
  });

  it('flags a stored draft whose history is illegal', async () => {
    const s = setup();
    const { a } = await startDraft(s);
    const doc = s.docs.get('r')!;
    s.docs.set('r', { ...doc, history: [...doc.history, { index: 0, team: 'B', action: 'ban', target: 'maps', itemId: 'map-1', auto: false }] });

    await a.act('map-2');

    expect(a.notice).toBeTruthy();
    expect(s.docs.get('r')!.history).toHaveLength(1);
  });
});
