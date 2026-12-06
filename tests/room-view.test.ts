// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { Room } from '../src/room/room';
import { mountRoom } from '../src/room/view';
import { parseRoute, presetHash, roomHash, roomLink } from '../src/route';
import { memoryDraftStore } from './memory-store';
import { makePreset, sideTagging, step, seatRooms } from './fixtures';

describe('route parsing', () => {
  it('parses a room link without a seat', () => {
    expect(parseRoute('#room/r1/builtin-x')).toEqual({ kind: 'room', roomId: 'r1', presetRef: 'builtin-x' });
  });

  it('treats anything else as a builder share code', () => {
    expect(parseRoute('#abc123')).toEqual({ kind: 'builder', code: 'abc123' });
  });

  it('parses a short preset link', () => {
    expect([parseRoute(presetHash('p1')), parseRoute('#preset/')]).toEqual([{ kind: 'preset', presetId: 'p1' }, { kind: 'invalid', reason: 'This preset link is incomplete.' }]);
  });

  it('rejects an incomplete room link', () => {
    expect(parseRoute('#room/r1').kind).toBe('invalid');
  });

  it('builds one shared link for the room', () => {
    expect(roomLink('http://h/', 'r', 'p')).toEqual({ label: 'Room link', url: 'http://h/#room/r/p' });
  });

  it('round-trips a room hash', () => {
    expect(parseRoute(roomHash('r', 'p'))).toMatchObject({ kind: 'room', roomId: 'r', presetRef: 'p' });
  });
});

describe('room view', () => {
  const setup = async () => {
    const { store } = memoryDraftStore();
    const preset = makePreset([step('A', 'pick', 'divisions', { blind: true, reveal: 'end' }), step('B', 'pick', 'divisions')]);
    const room = (uid: string) => new Room({ store, roomId: 'r', preset, uid, now: () => 1000 });
    const a = room('ua');
    const b = room('ub');
    await seatRooms(a, b);
    return { a, b };
  };
  const mount = (r: Room) => {
    const root = document.createElement('div');
    const dispose = mountRoom(root, r);
    return { root, dispose };
  };
  const click = (root: HTMLElement, label: string) =>
    [...root.querySelectorAll('button')].find((x) => x.textContent === label)!.click();
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it('lets a captain mark ready from the lobby', async () => {
    const { a } = await setup();
    const { root, dispose } = mount(a);

    click(root, 'Ready');
    await flush();

    expect(a.state?.teams.A.ready).toBe(true);
    dispose();
  });

  it('disables the item buttons when it is not your turn', async () => {
    const { a, b } = await setup();
    await a.setReady(true);
    await b.setReady(true);
    const { root, dispose } = mount(b);

    const disabled = [...root.querySelectorAll('.items button')].every((x) => (x as HTMLButtonElement).disabled);

    expect(disabled).toBe(true);
    dispose();
  });

  it('picks in two clicks: select, then confirm', async () => {
    const { a, b } = await setup();
    await a.setReady(true);
    await b.setReady(true);
    const { root, dispose } = mount(a);

    click(root, 'cav');
    await flush();
    click(root, 'Confirm cav');

    await vi.waitFor(() => expect(a.state?.history).toHaveLength(1));
    dispose();
  });

  it("hides the opponent's blind pick in the history", async () => {
    const { a, b } = await setup();
    await a.setReady(true);
    await b.setReady(true);
    await a.act('cav');
    const { root, dispose } = mount(b);

    expect(root.querySelector('.history')!.textContent).toContain('(hidden)');
    dispose();
  });

  it('shows the picker their own blind pick', async () => {
    const { a, b } = await setup();
    await a.setReady(true);
    await b.setReady(true);
    await a.act('cav');
    const { root, dispose } = mount(a);

    expect(root.querySelector('.history')!.textContent).toContain('cav');
    dispose();
  });

  it('shows an integrity warning for a broken draft', async () => {
    const { a } = await setup();
    a.integrity = 'Entry 1 is illegal';
    const { root, dispose } = mount(a);

    expect(root.querySelector('.integrity')?.textContent).toBe('Entry 1 is illegal');
    dispose();
  });
});

describe('room view guidance', () => {
  const room = async (uid: string, want: 'A' | 'B' | null, preset = makePreset([step('A', 'pick', 'divisions', { blind: true }), step('B', 'ban', 'maps')])) => {
    const { store } = memoryDraftStore();
    const mk = (u: string) => new Room({ store, roomId: 'r', preset, uid: u, now: () => 1000 });
    const r = mk(uid);
    if (!want) {
      await r.open();
      return r;
    }
    const other = mk(`${uid}-other`);
    await (want === 'A' ? seatRooms(r, other) : seatRooms(other, r));
    return r;
  };
  const view = (r: Room, now?: () => number) => {
    const root = document.createElement('div');
    const dispose = mountRoom(root, r, now);
    return { root, dispose };
  };
  const started = async (preset = makePreset([step('A', 'pick', 'divisions', { blind: true }), step('B', 'ban', 'maps', { timer: 30 })])) => {
    const { store } = memoryDraftStore();
    const mk = (uid: string) => new Room({ store, roomId: 'r', preset, uid, now: () => 1000 });
    const [a, b, spec] = [mk('ua'), mk('ub'), mk('us')];
    await seatRooms(a, b);
    await spec.open();
    await a.setReady(true);
    await b.setReady(true);
    return { a, b, spec };
  };

  it('tells a captain which team they are', async () => {
    const { root } = view(await room('ua', 'A'));

    expect(root.querySelector('.role')!.textContent).toBe('You are Captain A');
  });

  it('tells a spectator they are watching', async () => {
    const { root } = view(await room('us', null));

    expect(root.querySelector('.role')!.textContent).toBe('You are watching');
  });

  it('explains how the lobby ends', async () => {
    const { root } = view(await room('ua', 'A'));

    expect(root.querySelector('.hint')!.textContent).toMatch(/both captains are ready/);
  });

  it('describes the turn in words, including blind', async () => {
    const { a } = await started();
    const { root } = view(a);

    expect(root.querySelector('.turn')!.textContent).toBe('Team A to pick divisions (blind)');
  });

  it('tells the waiting captain whose turn it is', async () => {
    const { b } = await started();
    const { root } = view(b);

    expect(root.querySelector('.hint')!.textContent).toBe('Waiting for Team A\u2026');
  });

  it('shows no waiting hint on your own turn', async () => {
    const { a } = await started();
    const { root } = view(a);

    expect(root.querySelector('.hint')).toBeNull();
  });

  it('shows the timeline of all turns with the current one marked', async () => {
    const { a } = await started();
    const { root } = view(a);

    expect([root.querySelectorAll('.timeline li').length, root.querySelectorAll('.timeline li.current').length]).toEqual([2, 1]);
  });

  it('marks the turn as mine for the captain on the clock', async () => {
    const { a } = await started();
    const { root } = view(a);

    expect(root.querySelector('.turn')!.classList.contains('mine')).toBe(true);
  });

  it('marks the turn as waiting for the other captain', async () => {
    const { b } = await started();
    const { root } = view(b);

    expect(root.querySelector('.turn')!.classList.contains('waiting')).toBe(true);
  });

  it('marks an open seat in the lobby', async () => {
    const r = await room('ua', 'A');
    await r.leave();
    const { root } = view(r);

    expect(root.querySelector('.seat.open')).not.toBeNull();
  });

  it('marks a ready seat in the lobby', async () => {
    const r = await room('ua', 'A');
    await r.setReady(true);
    const { root } = view(r);

    expect(root.querySelectorAll('.seat.ready')).toHaveLength(1);
  });

  it("shows Ready or Not ready on each seated captain's card", async () => {
    const r = await room('ua', 'A');
    await r.setReady(true);
    const { root } = view(r);
    const badge = (t: string) => root.querySelector(`.seat-card.team-${t} .seat-top .seat-badge`);

    expect([badge('A')?.textContent, badge('B')?.textContent, !!badge('A')?.querySelector('svg.glyph'), !!badge('B')?.querySelector('svg')])
      .toEqual(['Ready', 'Not ready', true, false]);
  });

  it('shows only the name on a ready seat', async () => {
    const r = await room('ua', 'A');
    await r.setReady(true);
    const { root } = view(r);

    expect([...root.querySelectorAll('.seat-status')].map((p) => p.textContent)).toEqual(['Team A', 'Team B']);
  });

  it('shows no badge on an open seat', async () => {
    const r = await room('ua', 'A');
    await r.leave();
    const { root } = view(r);

    expect([!!root.querySelector('.seat.open'), root.querySelector('.seat.open .seat-badge')]).toEqual([true, null]);
  });

  it('flags the selected item as pressed', async () => {
    const { a } = await started();
    const { root, dispose } = view(a);

    (root.querySelector('.items button') as HTMLButtonElement).click();
    await new Promise((r) => setTimeout(r, 0));

    expect(root.querySelector('.items button.selected')!.getAttribute('aria-pressed')).toBe('true');
    dispose();
  });

  it('classifies history entries by action and team', async () => {
    const { a, b } = await started(makePreset([step('A', 'pick', 'maps'), step('B', 'ban', 'maps')]));
    await a.act('map-1');
    const { root } = view(b);

    expect(root.querySelector('.history li')!.className).toBe('pick team-A');
  });

  it('announces turn changes politely and keeps the countdown outside the live region', async () => {
    const { a, b } = await started();
    await a.act('cav');
    const { root } = view(b);

    const live = root.querySelector('.turn [role=status]')!;

    expect([live.textContent, live.textContent!.includes('30')]).toEqual(['Team B to ban maps', false]);
  });

  it('updates the countdown every second without rebuilding the turn element', async () => {
    const { a, b } = await started();
    await a.act('cav');
    let t = 1000;
    const { root, dispose } = view(b, () => t);
    const turnEl = root.querySelector('.turn')!;
    const before = root.querySelector('.timer')!.textContent;

    t += 5000;
    await new Promise((r) => setTimeout(r, 1100));

    expect([root.querySelector('.turn') === turnEl, root.querySelector('.timer')!.textContent === before]).toEqual([true, false]);
    dispose();
  });

  it('shows an image on items that have one', async () => {
    const preset = makePreset([step('A', 'ban', 'maps')]);
    preset.pools.maps.items[0].image = 'https://x.test/m.png';
    const { a } = await started(preset);
    const { root } = view(a);

    expect(root.querySelector('.items img')?.getAttribute('src')).toBe('https://x.test/m.png');
  });

  it('shows a placeholder when an item image fails to load', async () => {
    const preset = makePreset([step('A', 'ban', 'maps')]);
    preset.pools.maps.items[0].image = 'https://x.test/m.png';
    const { a } = await started(preset);
    const { root } = view(a);

    root.querySelector('.items img')!.dispatchEvent(new Event('error'));

    expect(root.querySelector('.items .icon-fallback')).not.toBeNull();
  });

  it('shows the icon of a banned item in the history', async () => {
    const preset = makePreset([step('A', 'ban', 'maps'), step('B', 'ban', 'maps')]);
    preset.pools.maps.items[0].image = 'https://x.test/m.png';
    const { a, b } = await started(preset);
    await a.act(preset.pools.maps.items[0].id);
    const { root } = view(b);

    expect(root.querySelector('.history img')?.getAttribute('src')).toBe('https://x.test/m.png');
  });

  const withSize = async (size?: 'small' | 'large') => {
    const preset = makePreset([step('A', 'ban', 'maps'), step('B', 'ban', 'maps')]);
    preset.pools.maps.items[0].image = 'https://x.test/m.png';
    if (size) preset.pools.maps.iconSize = size;
    const { a } = await started(preset);
    return { a, preset };
  };

  it('renders pool buttons with the large tile and icon classes', async () => {
    const { a } = await withSize('large');
    const { root } = view(a);

    expect([root.querySelector('.items button')!.classList.contains('tile-large'), root.querySelector('.items img')!.classList.contains('icon-large')]).toEqual([true, true]);
  });

  it('renders medium when the pool sets no size', async () => {
    const { a } = await withSize();
    const { root } = view(a);

    expect(root.querySelector('.items img')!.classList.contains('icon-medium')).toBe(true);
  });

  it('renders the large icon in the history too', async () => {
    const { a, preset } = await withSize('large');
    await a.act(preset.pools.maps.items[0].id);
    const { root } = view(a);

    expect(root.querySelector('.history img')!.classList.contains('icon-large')).toBe(true);
  });

  it('shows the side images on the choose buttons', async () => {
    const preset = makePreset([step('A', 'choose', 'side'), step('B', 'ban', 'maps')], { tagging: { ...sideTagging(), images: { nato: 'https://x.test/n.png', pact: 'https://x.test/p.png' } } });
    const { a } = await started(preset);
    const { root } = view(a);

    expect([...root.querySelectorAll('.items img')].map((i) => i.getAttribute('src'))).toEqual(['https://x.test/n.png', 'https://x.test/p.png']);
  });

  it('lets a long label stay in the button text', async () => {
    const preset = makePreset([step('A', 'ban', 'maps')]);
    preset.pools.maps.items[0].name = 'Territorialkommando S\u00fcd';
    const { a } = await started(preset);
    const { root } = view(a);

    expect(root.querySelector('.items button')!.textContent).toBe('Territorialkommando S\u00fcd');
  });
});

describe('joining the lobby', () => {
  const setup = async (captains: string[] = []) => {
    const { store } = memoryDraftStore();
    const preset = makePreset([step('A', 'ban', 'maps'), step('B', 'ban', 'maps')]);
    const mk = (uid: string) => new Room({ store, roomId: 'r', preset, uid, now: () => 1000 });
    for (const name of captains) {
      const r = mk(`u-${name}`);
      await r.open();
      await r.joinCaptain(name);
    }
    const visitor = mk('visitor');
    await visitor.open();
    const root = document.createElement('div');
    mountRoom(root, visitor);
    return { root, visitor, mk };
  };
  const flush = () => new Promise((r) => setTimeout(r, 0));
  const button = (root: HTMLElement, label: string) => [...root.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement | undefined;
  const typeName = (root: HTMLElement, name: string) => {
    const input = root.querySelector<HTMLInputElement>('form.name input')!;
    input.value = name;
    input.dispatchEvent(new Event('input'));
  };

  it('enables Join as captain only once a name is typed', async () => {
    const { root } = await setup();
    expect(button(root, 'Join as captain')!.disabled).toBe(true);

    typeName(root, 'Ada');

    expect(button(root, 'Join as captain')!.disabled).toBe(false);
  });

  it('joins as a captain with the typed name, without a side', async () => {
    const { root, visitor } = await setup();
    typeName(root, 'Ada');

    button(root, 'Join as captain')!.click();
    await flush();

    expect([visitor.isCaptain, visitor.role, root.querySelector('.captain-card')!.textContent]).toEqual([true, 'spec', expect.stringContaining('Ada (you)')]);
  });

  it("shows No side yet on each captain's card until sides are settled", async () => {
    const { root } = await setup(['Alice', 'Bob']);

    expect([...root.querySelectorAll('.captain-card .seat-top .seat-badge')].map((b) => b.textContent)).toEqual(['No side yet', 'No side yet']);
  });

  it('offers only Watch once two captains have joined', async () => {
    const { root } = await setup(['Alice', 'Bob']);

    expect([button(root, 'Join as captain'), !!button(root, 'Watch'), root.textContent]).toEqual([undefined, true, expect.stringContaining('2 captains joined')]);
  });

  it('keeps a watcher a spectator and hides the name field', async () => {
    const { root, visitor } = await setup();

    button(root, 'Watch')!.click();

    expect([root.querySelector<HTMLElement>('form.name')!.hidden, visitor.role, visitor.isCaptain]).toEqual([true, 'spec', false]);
  });

  it('lets a watcher go back to joining in the lobby', async () => {
    const { root } = await setup();
    button(root, 'Watch')!.click();

    button(root, 'Join instead')!.click();

    expect(button(root, 'Join as captain')).toBeDefined();
  });

  it('lets a captain leave before sides are settled', async () => {
    const { root, visitor } = await setup(['Alice']);
    await visitor.joinCaptain('Ada');

    button(root, 'Leave')!.click();
    await flush();

    expect(visitor.isCaptain).toBe(false);
  });
});

describe('captain name form', () => {
  const joined = async () => {
    const { store } = memoryDraftStore();
    const room = new Room({ store, roomId: 'r', preset: makePreset([step('A', 'ban', 'maps')]), uid: 'ua', now: () => 1000 });
    await room.open();
    const root = document.createElement('div');
    mountRoom(root, room);
    await room.joinCaptain('Alice');
    return { room, root, form: root.querySelector('form')!, input: root.querySelector('form.name input')! as HTMLInputElement };
  };

  it('is shown empty to a visitor', async () => {
    const { store } = memoryDraftStore();
    const room = new Room({ store, roomId: 'r', preset: makePreset([step('A', 'ban', 'maps')]), uid: 'ua', now: () => 1000 });
    await room.open();
    const root = document.createElement('div');
    mountRoom(root, room);

    expect([root.querySelector<HTMLElement>('form')!.hidden, root.querySelector<HTMLInputElement>('form.name input')!.value]).toEqual([false, '']);
  });

  it('is shown to a captain with their name', async () => {
    const { form, input } = await joined();

    expect([form.hidden, input.value]).toEqual([false, 'Alice']);
  });

  it('has no Set name button', async () => {
    const { root } = await joined();

    expect([...root.querySelectorAll('button')].some((b) => b.textContent === 'Set name')).toBe(false);
  });

  it('renames the captain when the field changes', async () => {
    const { room, input } = await joined();
    input.value = 'Ada';

    input.dispatchEvent(new Event('change'));
    await new Promise((r) => setTimeout(r, 0));

    expect(room.state!.captainNames!.ua).toBe('Ada');
  });

  it('keeps what the captain is typing across live updates', async () => {
    const { room, input } = await joined();
    input.value = 'Ad';

    await room.setName('Alice B');

    expect(input.value).toBe('Ad');
  });
});

describe('lobby card', () => {
  const lobby = async (link = 'http://h/#room/r/p') => {
    const { store } = memoryDraftStore();
    const preset = makePreset([step('A', 'ban', 'maps', { timer: 60 }), step('B', 'pick', 'maps', { timer: 60 })]);
    const room = new Room({ store, roomId: 'r', preset, uid: 'ua', now: () => 1000 });
    const other = new Room({ store, roomId: 'r', preset, uid: 'ub', now: () => 1000 });
    await seatRooms(room, other);
    const root = document.createElement('div');
    mountRoom(root, room, () => 1000, link);
    return { room, other, root };
  };

  it('shows the room state with the ready count', async () => {
    const { room, root } = await lobby();
    await room.setReady(true);

    expect(root.querySelector('.room-state')!.textContent).toBe('Waiting for captains \u00b7 1/2 ready');
  });

  it('keeps the start rule in the status area', async () => {
    const { root } = await lobby();

    expect(root.querySelector('.room-head .hint')!.textContent).toMatch(/both captains are ready/);
  });

  it('shows the share link', async () => {
    const { root } = await lobby('http://h/#room/r/p');

    expect(root.querySelector<HTMLInputElement>('.share input')!.value).toBe('http://h/#room/r/p');
  });

  it('describes the preset under its title', async () => {
    const { root } = await lobby();

    expect(root.querySelector('.preset-summary')!.textContent).toBe('2 steps \u00b7 1 ban \u00b7 1 pick \u00b7 maps \u00b7 ~2 min');
  });

  it('hides the share link once the draft has started', async () => {
    const { room, other, root } = await lobby();
    await room.setReady(true);
    await other.setReady(true);

    expect(root.querySelector<HTMLElement>('.share')!.hidden).toBe(true);
  });
});
describe('sides panel', () => {
  const setup = async () => {
    const { store } = memoryDraftStore();
    const preset = makePreset([step('A', 'ban', 'maps')]);
    const clock = { now: 1000 };
    const room = (uid: string) => new Room({ store, roomId: 'r', preset, uid, now: () => clock.now });
    const a = room('ua');
    const b = room('ub');
    await a.open();
    await b.open();
    await a.joinCaptain('Alice');
    await b.joinCaptain('Bob');
    return { a, b, room, clock };
  };
  const mount = (r: Room, now: () => number = () => 1000) => {
    const root = document.createElement('div');
    mountRoom(root, r, now);
    return root;
  };
  const buttons = (root: HTMLElement) => [...root.querySelectorAll('button')].map((x) => x.textContent);
  const button = (root: HTMLElement, label: string) => [...root.querySelectorAll('button')].find((x) => x.textContent === label) as HTMLButtonElement | undefined;
  const settle = () => new Promise((r) => setTimeout(r, 20));

  it('offers both captains a side or a coin flip', async () => {
    const { a } = await setup();

    expect(buttons(mount(a))).toEqual(expect.arrayContaining(["I'll play Team A", "I'll play Team B", '\u{1FA99} Flip a coin']));
  });

  it('tells spectators the captains are settling sides', async () => {
    const { room } = await setup();
    const spec = room('us');
    await spec.open();

    expect(mount(spec).textContent).toContain('Captains are settling sides');
  });

  it('seats both captains on a hand pick and still offers a coin flip', async () => {
    const { a, b } = await setup();
    const root = mount(b);

    button(root, "I'll play Team A")!.click();
    await settle();

    expect([b.role, root.textContent, buttons(root)]).toEqual(['A', expect.stringContaining('Sides picked: Bob is Team A, Alice is Team B'), expect.arrayContaining(['\u{1FA99} Ask for a coin flip', 'Ready'])]);
    expect(a.role).toBe('B');
  });

  it('asks the other captain to accept or decline', async () => {
    const { a, b } = await setup();
    await a.proposeFlip();

    expect(buttons(mount(b))).toEqual(expect.arrayContaining(['Accept', 'Decline']));
  });

  it('blocks Ready while a flip asked for after a hand pick is pending', async () => {
    const { a, b } = await setup();
    await a.pickSide('A');
    await a.proposeFlip();

    expect(button(mount(b), 'Ready')!.disabled).toBe(true);
  });

  it('shows a countdown while waiting for the reveal', async () => {
    const { a, b } = await setup();
    await a.proposeFlip();
    a.dispose();
    await b.acceptFlip();

    expect(mount(b, () => 4000).textContent).toContain("Waiting for Alice's coin\u2026 12s \u00b7 if it doesn't arrive, Bob wins the flip");
  });

  it('says when the proposer\u2019s coin did not arrive', async () => {
    const { a, b, clock } = await setup();
    await a.proposeFlip();
    a.dispose();
    await b.acceptFlip();
    clock.now += 15_000;
    await b.tick();

    const root = mount(b);

    expect(root.textContent).toContain("Alice's coin didn't arrive \u00b7 Bob wins the flip");
    expect(root.querySelector('.coin.spin')).toBeNull();
    expect(buttons(root)).toEqual(expect.arrayContaining(['Play as Team A', 'Play as Team B']));
  });

  it('spins the coin for a captain who watched, lets only the winner choose, and keeps the winner from leaving', async () => {
    const { a, b } = await setup();
    const rootA = mount(a);
    const rootB = mount(b);
    await a.proposeFlip();
    await b.acceptFlip();
    await settle();

    const aWon = a.state!.flip!.reveal!.bit === a.state!.flip!.accept;
    const [winRoot, loseRoot] = aWon ? [rootA, rootB] : [rootB, rootA];
    expect(rootA.querySelector('.coin.spin')).not.toBeNull();
    expect([buttons(winRoot).includes('Play as Team A'), buttons(winRoot).includes('Leave')]).toEqual([true, false]);
    expect([buttons(loseRoot).includes('Play as Team A'), loseRoot.textContent]).toEqual([false, expect.stringContaining(`Waiting for ${aWon ? 'Alice' : 'Bob'} to choose a side`)]);
  });

  it('keeps the accepter from leaving while the coin is awaited', async () => {
    const { a, b } = await setup();
    await a.proposeFlip();
    a.dispose();
    await b.acceptFlip();

    expect(buttons(mount(b))).not.toContain('Leave');
  });

  it('shows a decided flip without spinning to someone who arrives later', async () => {
    const { a, b, room } = await setup();
    await a.proposeFlip();
    await b.acceptFlip();
    await settle();
    const spectator = room('uc');
    await spectator.open();

    const root = mount(spectator);

    expect(root.querySelector('.coin')).not.toBeNull();
    expect(root.querySelector('.coin.spin')).toBeNull();
  });
});

describe('preset links', () => {
  const open = async (presetLinks?: Parameters<typeof mountRoom>[4]) => {
    const { store } = memoryDraftStore();
    const preset = makePreset([step('A', 'ban', 'maps'), step('B', 'pick', 'maps')]);
    const room = new Room({ store, roomId: 'r', preset, uid: 'ua', now: () => 1000 });
    const other = new Room({ store, roomId: 'r', preset, uid: 'ub', now: () => 1000 });
    await seatRooms(room, other);
    const root = document.createElement('div');
    mountRoom(root, room, () => 1000, 'http://h/#room/r/p1', presetLinks);
    return { room, other, root };
  };
  const line = (root: HTMLElement) => ({
    text: root.querySelector('.preset-links')?.textContent ?? null,
    links: [...root.querySelectorAll('.preset-links a')].map((a) => [a.textContent, a.getAttribute('href')]),
  });
  const links = { name: 'My 2v2', edit: 'http://h/#preset/p1', again: 'http://h/#room/n/p1' };

  it('links back to the preset the room was made from, and to a new room with it', async () => {
    const { root } = await open(links);

    expect(line(root)).toEqual({
      text: 'Preset: My 2v2 · Edit preset · New room with this preset',
      links: [['Edit preset', 'http://h/#preset/p1'], ['New room with this preset', 'http://h/#room/n/p1']],
    });
  });

  it('hides the line while picking, so phones keep their room for the tiles, and shows it again when the draft is over', async () => {
    const { room, other, root } = await open(links);
    await room.setReady(true);
    await other.setReady(true);
    const drafting = [root.querySelector('.room-line') !== null, (root.querySelector('.preset-links') as HTMLElement).hidden];

    const [a, b] = room.role === 'A' ? [room, other] : [other, room];
    await a.act('map-1');
    await b.act('map-2');

    expect([drafting, (root.querySelector('.preset-links') as HTMLElement).hidden]).toEqual([[true, true], false]);
  });

  it('shows no line without preset links', async () => {
    const { root } = await open();

    expect(root.querySelector('.preset-links')).toBeNull();
  });
});
