import { btn, h } from '../dom';
import { currentTurn, type DraftState } from '../draft';
import type { Entry, IconSize, Team, Turn } from '../model';
import { itemIcon } from '../icon';
import { finishedView } from '../results-view';
import { timeline } from '../timeline';
import { lobbySummary, stepLines } from '../preset-info';
import { availableList, choiceOf, isAvailable, isBanned, otherTeam, pickersOf, TEAMS, shownList, sideSections, visibleHistory } from '../rules';
import { filterIds, filterRows, SEARCH_FROM, type FilterRow, type OptionFilter } from './filter';
import { flipPanel } from './flip-view';
import { captainsOf, heldByFlip, nameOf as captainName } from '../captains';
import { flipPending } from '../flip';
import { glyph } from '../glyph';

/** What the view needs from a room; `Room` satisfies it. */
export interface RoomPort {
  readonly uid: string;
  state: DraftState | null;
  role: Team | 'spec';
  notice: string | null;
  integrity: string | null;
  /** The acting team's pending choice, which on a secret turn exists only in the picker's browser. */
  readonly selection: DraftState['selection'];
  subscribe(fn: () => void): () => void;
  act(itemId: string): Promise<void>;
  random(): Promise<void>;
  select(itemId: string | null): Promise<void>;
  /** True while this browser is one of the lobby's captains, seated or not. */
  readonly isCaptain: boolean;
  joinCaptain(name: string): Promise<void>;
  leave(): Promise<void>;
  pickSide(side: Team): Promise<void>;
  setReady(ready: boolean): Promise<void>;
  confirmNext(): Promise<void>;
  setName(name: string): Promise<void>;
  tick(): Promise<void>;
  proposeFlip(): Promise<void>;
  /** Cancels this captain's proposal, or declines the other captain's. */
  cancelFlip(): Promise<void>;
  acceptFlip(): Promise<void>;
  chooseSide(side: Team): Promise<void>;
}

/** With this many options or fewer, the buttons render as large tiles. */
export const FEW_OPTIONS = 4;

const nameOf = (s: DraftState, at: Pick<Turn, 'action' | 'target'>, id: string) => choiceOf(s.preset, at, id).item?.name ?? id;

const describeTurn = (t: Turn) => {
  const what = t.action === 'choose' ? `to choose ${t.target}` : `to ${t.action} ${t.target}`;
  return t.blind ? `${what} (blind)` : what;
};

const secondsLeft = (s: DraftState, now: number) => (s.deadline ? Math.max(0, Math.ceil((s.deadline - now) / 1000)) : null);

const icon = (s: DraftState, at: Pick<Turn, 'action' | 'target'>, id: string) => {
  const { item, size } = choiceOf(s.preset, at, id);
  return itemIcon(item, '', size);
};

/** Tile icons survive re-renders: reusing the same <img> avoids a reload and repaint (the blink) on every live update. */
const tileIcons = new Map<string, HTMLElement>();
const tileIcon = (item: Parameters<typeof itemIcon>[0], size: IconSize, key: string) => {
  const cached = tileIcons.get(key);
  const img = cached?.querySelector('img');
  if (cached && img && !(img.complete && img.naturalWidth === 0)) return cached;
  const fresh = itemIcon(item, '', size);
  if (fresh) tileIcons.set(key, fresh);
  return fresh;
};

/** Badge text for a team's pick, from the viewer's side: their own team, the opponent, or the team letter for spectators. */
const pickLabel = (team: Team, viewer: Team | null) => (viewer === null ? `${team} PICK` : team === viewer ? 'YOUR PICK' : 'OPPONENT PICK');

/** `history` is the viewer's view of it, so a hidden blind pick gets no badge. */
/** `offSide`: a tile of the side this step does not act on, shown for the whole picture and never clickable. */
function itemButton(s: DraftState, turn: Turn, id: string, disabled: boolean, selected: boolean, onClick: () => void, history: Entry[], viewer: Team | null, offSide = false) {
  const { item, size } = choiceOf(s.preset, turn, id);
  const available = !offSide && isAvailable(s, turn, id);
  const banned = !available && isBanned(s, turn, id, history);
  const pickers = pickersOf(turn, id, history);
  const picked = !available && !banned && (!offSide || pickers.length > 0);
  const state = banned ? 'banned ' : picked ? 'picked ' : offSide ? 'off-side ' : '';
  const badges = pickers.map((t) => h('span', { className: `pick-badge team-${t}`, textContent: pickLabel(t, viewer) }));
  return h('button', { type: 'button', disabled: disabled || !available, className: `${selected ? 'selected ' : ''}${state}tile-${size}`.trim(), ariaPressed: String(selected), title: item?.name ?? id, onclick: onClick },
    ...(badges.length ? [h('span', { className: 'pick-badges' }, ...badges)] : []),
    tileIcon(item, size, `${turn.action}:${turn.target}:${id}:${size}`), h('span', { className: 'tile-name', textContent: item?.name ?? id }));
}

/** Last tile of a random-enabled step: resolves the turn with a random available item. */
const randomTile = (selected: boolean, disabled: boolean, onClick: () => void) =>
  h('button', { type: 'button', disabled, ariaPressed: String(selected), className: `random-tile tile-medium${selected ? ' selected' : ''}`, onclick: onClick }, h('span', { className: 'random-icon', ariaHidden: 'true', textContent: '\u{1F3B2}' }), 'Random');

/** Per-captain confirmation state: a filled check once confirmed, a pulsing dot while waiting. */
function confirmStatus(s: DraftState, viewer: Team) {
  const one = (t: Team) => {
    const done = !!s.confirm?.[t];
    return h('li', { className: `confirm-row team-${t} ${done ? 'done' : 'waiting'}` },
      h('span', { className: 'confirm-name', textContent: `${s.teams[t].name}${t === viewer ? ' (you)' : ''}` }),
      h('span', { className: 'confirm-badge', ariaHidden: 'true', textContent: done ? '\u2713' : '' }),
      h('span', { className: 'confirm-label', textContent: done ? 'Confirmed' : 'Waiting' }));
  };
  return h('ul', { className: 'confirm-status', ariaLabel: 'Confirmations' }, one('A'), one('B'));
}

const leaveButton = (s: DraftState, room: RoomPort) => (heldByFlip(s, room.uid) ? [] : [btn('Leave', () => void room.leave(), { className: 'secondary' })]);

/** A captain who joined before sides are settled: their name and that they have no side yet, plus Leave for themselves. */
function captainCard(s: DraftState, uid: string, room: RoomPort) {
  const mine = uid === room.uid;
  return h('div', { className: 'seat captain-card joined' },
    h('div', { className: 'seat-top' },
      h('h3', { textContent: `${captainName(s, uid)}${mine ? ' (you)' : ''}` }),
      h('span', { className: 'seat-badge', textContent: 'No side yet' })),
    h('div', { className: 'actions' }, ...(mine ? leaveButton(s, room) : [])));
}

/** One seat in the lobby once sides are settled: its status, plus Ready and Leave for its owner. */
function seatCard(s: DraftState, t: Team, room: RoomPort) {
  const seat = s.teams[t];
  const mine = room.role === t;
  const kind = seat.ready ? 'ready' : seat.owner ? 'joined' : 'open';
  const actions: Node[] = mine
    ? [btn(seat.ready ? 'Not ready' : 'Ready', () => void room.setReady(!seat.ready), { className: `team-${t}`, disabled: !seat.ready && flipPending(s) }), ...leaveButton(s, room)]
    : [];
  return h('div', { className: `seat seat-card team-${t} ${kind}` },
    h('div', { className: 'seat-top' },
      h('h3', { textContent: `Team ${t}` }),
      ...(seat.owner ? [h('span', { className: seat.ready ? 'seat-badge ready-badge' : 'seat-badge' }, ...(seat.ready ? [glyph('check')] : []), seat.ready ? 'Ready' : 'Not ready')] : [])),
    h('p', { className: 'seat-status', title: seat.owner ? seat.name : 'open', textContent: seat.owner ? seat.name : 'open' }),
    h('div', { className: 'actions' }, ...actions));
}

/** Link to share, with a copy button. It lives outside the re-rendered content so the "Copied" feedback survives live updates. */
function shareRow(link: string) {
  const input = h('input', { type: 'text', readOnly: true, value: link, ariaLabel: 'Room link', onfocus: () => input.select() }) as HTMLInputElement;
  const copy = btn('Copy link', async () => {
    try {
      await navigator.clipboard.writeText(link);
      copy.textContent = 'Copied \u2713';
      setTimeout(() => (copy.textContent = 'Copy link'), 2000);
    } catch {
      input.select();
    }
  });
  return h('div', { className: 'share', hidden: true }, h('label', {}, 'Share this link with the other team', input), copy);
}

/**
 * Name form: a visitor types a name to join as captain; a captain renames here (saved on change). It lives outside the
 * re-rendered content, and only the slot after the field is rebuilt, so typing and focus survive live updates.
 */
function nameForm(room: RoomPort) {
  const input = h('input', { type: 'text', maxLength: 30, placeholder: 'Captain name', ariaLabel: 'Your name' }) as HTMLInputElement;
  const label = h('label', {}, 'Your name', input);
  const join = btn('Join as captain', () => void room.joinCaptain(input.value), { className: 'join' }) as HTMLButtonElement;
  const full = h('span', { className: 'hint-inline', textContent: '2 captains joined \u00b7' });
  const slot = h('span', { className: 'join-slot' });
  const el = h('form', { className: 'name', hidden: true }, label, slot);
  el.onsubmit = (e) => e.preventDefault();
  input.addEventListener('input', () => (join.disabled = !input.value.trim()));
  input.addEventListener('change', () => {
    if (room.isCaptain && input.value.trim()) void room.setName(input.value);
  });
  let filled = false;
  return {
    el,
    sync(visible: boolean, choosing: boolean, captainsFull: boolean) {
      el.hidden = !visible;
      label.hidden = choosing && captainsFull;
      join.disabled = !input.value.trim();
      slot.replaceChildren(...(!choosing ? [] : captainsFull ? [full] : [join]));
      if (room.isCaptain && room.state && !filled) {
        if (!input.value.trim()) input.value = captainName(room.state, room.uid);
        filled = true;
      }
    },
  };
}

/** Renders the draft room and keeps it live. Returns a dispose function. */
/** Where the room's preset lives: `edit` opens it, `again` is a new room with it. */
export interface PresetLinks {
  name: string;
  edit: string;
  again: string;
}

export function mountRoom(root: HTMLElement, room: RoomPort, now: () => number = Date.now, link: string = location.href, presetLinks?: PresetLinks): () => void {
  // The order strip stays the same element across updates, so on phones its sideways scroll survives them; only its chips are replaced.
  const order = h('ol', { className: 'timeline', ariaLabel: 'Pick and ban order', hidden: true });
  const rest = h('div');
  const content = h('div', {}, order, rest);
  const nameBox = nameForm(room);
  const share = shareRow(link);
  const head = h('div', { className: 'room-head' });
  const seats = h('div', { className: 'seats' });
  const flip = flipPanel(room, now);
  const presetLine = presetLinks
    ? h('p', { className: 'preset-links' }, `Preset: ${presetLinks.name} · `,
      h('a', { href: presetLinks.edit, textContent: 'Edit preset' }), ' · ',
      h('a', { href: presetLinks.again, textContent: 'New room with this preset' }))
    : '';
  const lobby = h('div', { className: 'lobby' }, head, presetLine, share, nameBox.el, seats, flip.el);
  root.replaceChildren(lobby, content);

  let watching = false;
  const watchButton = btn('Watch', () => { watching = true; render(); }, { className: 'secondary' });
  nameBox.el.append(watchButton);
  let timerEl: HTMLElement | null = null;
  let filter: OptionFilter = { query: '', tags: {} };
  let lastStep = -1;
  let afterRender = () => {};
  let restoreRows = () => {};
  // The tiles on screen after the last render: a filter change fades in only the ones it brings back.
  let onScreen = new Set<string>();
  let activeChip = -1;
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  // The search box, filter rows and log are created once so typing, focus and the log's open state survive live updates.
  const search = h('input', { type: 'search', placeholder: 'Filter items\u2026', ariaLabel: 'Filter items', oninput: () => { filter = { ...filter, query: search.value }; render(true); } }) as HTMLInputElement;
  const rowsEl = h('div', { className: 'filter-rows' });
  const filterEl = h('div', { className: 'filter' }, search, rowsEl);
  // The main tag's row (the preset's tag, else the first tag on the pool's items; WARNO: side) is a joined switch, the others pills, so the rows read differently.
  const filterBar = (rows: FilterRow[], main: string | undefined) => {
    // A choice narrows the rows below it, so changing it drops their choices instead of leaving them to come back later.
    const pick = (key: string, value: string | null) => {
      const above = rows.slice(0, rows.findIndex((r) => r.key === key)).filter((r) => r.active !== null);
      filter = { ...filter, tags: { ...Object.fromEntries(above.map((r) => [r.key, r.active!])), ...(value === null ? {} : { [key]: value }) } };
      render(true);
    };
    // The rows are rebuilt on every update: carry each row's sideways scroll and the focused button over, as the strip and search box keep theirs.
    const groups = () => [...rowsEl.querySelectorAll<HTMLElement>('.faction-tabs')];
    const scrolls = new Map(groups().map((g) => [g.dataset.key, g.scrollLeft]));
    const focused = rowsEl.contains(document.activeElement) ? document.activeElement as HTMLElement : null;
    const focusAt = focused && { key: focused.parentElement!.dataset.key, label: focused.textContent };
    rowsEl.replaceChildren(...rows.map((r) => {
      const group = h('div', { className: `faction-tabs ${r.key === main ? 'switch' : 'pills'}`, role: 'group', ariaLabel: `Filter by ${r.key}` },
        ...[null, ...r.values].map((v) => btn(v ?? 'All', () => pick(r.key, v), { className: 'tab', ariaPressed: String(v === r.active), disabled: v !== null && !r.open.includes(v) })));
      group.dataset.key = r.key;
      return h('div', { className: 'filter-row' }, h('span', { className: 'filter-key', textContent: r.key.charAt(0).toUpperCase() + r.key.slice(1) }), group);
    }));
    restoreRows = () => {
      for (const g of groups()) g.scrollLeft = scrolls.get(g.dataset.key) ?? 0;
      const row = focusAt && groups().find((g) => g.dataset.key === focusAt.key);
      const buttons = [...(row?.querySelectorAll('button') ?? [])];
      const same = buttons.find((b) => b.textContent === focusAt!.label);
      // A value that came back greyed cannot hold focus; its row's All keeps the keyboard user in place.
      (same && !same.disabled ? same : buttons[0])?.focus({ preventScroll: true });
    };
    return filterEl;
  };
  const logList = h('ol', { className: 'history' });
  const logSummary = h('summary');
  const log = h('details', { className: 'log' }, logSummary, logList);
  const showTimer = () => {
    const left = room.state ? secondsLeft(room.state, now()) : null;
    if (timerEl) timerEl.textContent = left === null ? '' : `${left}s`;
  };

  /** Draws the room; `fade` is set only by the filter controls, so live updates do not replay the tiles' fade-in. */
  function render(fade = false) {
    const shownNow = new Set<string>();
    afterRender = () => {};
    const s = room.state;
    if (!s) {
      nameBox.sync(false, false, false);
      share.hidden = true;
      head.replaceChildren();
      seats.replaceChildren();
      order.hidden = true;
      rest.replaceChildren(h('p', { textContent: room.integrity ?? 'Connecting…' }));
      return;
    }
    const viewer = room.role === 'spec' ? null : room.role;
    const inLobby = s.phase === 'lobby';
    const choosing = !room.isCaptain && !watching && inLobby;
    const turn = currentTurn(s);
    const myTurn = !!turn && turn.team === viewer && !s.pausing && !s.confirm;

    nameBox.sync(inLobby && (choosing || room.isCaptain), choosing, captainsOf(s).length >= 2);
    watchButton.hidden = !choosing;
    share.hidden = !inLobby;
    // Hidden while picking: on phones the tiles need the room, and the header already names the preset
    if (presetLine) presetLine.hidden = !inLobby && !!turn;
    const ready = TEAMS.filter((t) => s.teams[t].ready).length;
    const steps = stepLines(s.preset).map((l, i) => `${i + 1}. ${l.text}`).join('\n');
    if (inLobby) {
      head.replaceChildren(
        h('h2', { textContent: s.preset.name, title: steps }),
        h('p', { className: 'preset-summary', textContent: lobbySummary(s.preset) }),
        h('p', { className: 'role', textContent: viewer ? `You are Captain ${viewer}` : room.isCaptain ? 'You are a captain' : 'You are watching' }),
        h('p', { className: 'room-state', textContent: `Waiting for captains \u00b7 ${ready}/2 ready` }),
        h('p', { className: 'hint', textContent: 'The draft starts when both captains are ready.' }),
        ...(!room.isCaptain && watching ? [btn('Join instead', () => { watching = false; render(); }, { className: 'secondary' })] : []),
      );
    } else {
      const seatName = (t: Team) => `${t === viewer ? 'You' : `Captain ${t}`} (${s.teams[t].name})`;
      const who = viewer ? `You are Captain ${viewer} (${s.teams[viewer].name})` : 'You are watching';
      const versus = viewer ? ` \u00b7 vs Captain ${otherTeam(viewer)} (${s.teams[otherTeam(viewer)].name})` : ` \u00b7 ${seatName('A')} vs ${seatName('B')}`;
      head.replaceChildren(h('h2', { className: 'room-line', title: steps }, `${s.preset.name} \u00b7 `, h('span', { className: 'role', textContent: who }), versus));
    }
    // Seats exist once sides are settled (one may be free again if its captain left); until then captains have no side
    const seated = !!(s.teams.A.owner || s.teams.B.owner);
    seats.replaceChildren(...(!inLobby ? [] : seated ? TEAMS.map((t) => seatCard(s, t, room)) : captainsOf(s).map((uid) => captainCard(s, uid, room))));
    flip.sync();

    order.hidden = false;
    order.replaceChildren(...timeline(s.preset, s, viewer).childNodes);
    const body: Node[] = [];
    if (room.integrity) body.push(h('p', { className: 'integrity', textContent: room.integrity }));
    if (room.notice) body.push(h('p', { className: 'notice', textContent: room.notice }));

    if (s.phase === 'drafting' && turn) {
      const paused = s.pausing || !!s.confirm;
      const status = s.pausing ? 'Pause · next turn in'
        : s.confirm ? `Pause · both captains confirm to ${s.history.length ? 'continue' : 'start'}`
        : `${s.teams[turn.team].name} ${describeTurn(turn)}`;
      timerEl = h('span', { className: 'timer' });
      showTimer();
      const mode = s.pausing ? 'paused' : s.confirm ? 'confirming' : myTurn ? 'mine' : 'waiting';
      const turnEl = h('p', { className: `turn ${mode} ${turn.action}` }, h('span', { role: 'status', textContent: status }), secondsLeft(s, now()) === null ? '' : ' ', timerEl);
      if (!paused) turnEl.dataset.step = String(s.turnIndex + 1);
      body.push(turnEl);
      if (viewer && !myTurn && !s.confirm && !s.pausing) body.push(h('p', { className: 'hint', textContent: `Waiting for ${s.teams[turn.team].name}…` }));
      if (s.confirm && viewer) {
        body.push(confirmStatus(s, viewer));
        if (!s.confirm[viewer]) body.push(btn('Confirm', () => void room.confirmNext()));
      }
      const seen = visibleHistory(s, turn, viewer);
      const shown = shownList(s, turn, seen);
      if (turn.step !== lastStep) {
        filter = { query: '', tags: {} };
        search.value = '';
        lastStep = turn.step;
      }
      const sections = sideSections(s, turn, seen);
      const listed = sections ? sections.flatMap((x) => x.ids) : shown;
      const rows = filterRows(s.preset, turn, listed, filter.tags);
      const refocus = document.activeElement === search;
      restoreRows = () => {};
      const main = s.preset.tagging.tag ?? Object.keys(s.preset.pools[turn.target]?.items.find((i) => i.tags && Object.keys(i.tags).length)?.tags ?? {})[0];
      if (rows.length || listed.length > SEARCH_FROM) body.push(filterBar(rows, main));
      const sel = room.selection;
      const grid = (ids: string[], size: number, offSide: boolean) => {
        const tiles = ids.map((id) => {
          const tile = itemButton(s, turn, id, !myTurn, sel?.team === viewer && sel?.itemId === id && !sel.random, () => void room.select(id), seen, viewer, offSide);
          if (fade && !onScreen.has(id)) tile.classList.add('fade-in');
          shownNow.add(id);
          return tile;
        });
        if (turn.random && !offSide) tiles.push(randomTile(!!(sel?.team === viewer && sel?.random), !myTurn || availableList(s, turn).length === 0, () => void room.random()));
        return h('div', { className: `items${size <= FEW_OPTIONS ? ' few' : ''}${paused ? ' paused' : ''}` }, ...tiles);
      };
      let matched = 0;
      if (sections) {
        const narrowed = rows.some((r) => r.active !== null);
        for (const sec of sections) {
          const ids = filterIds(s.preset, turn, sec.ids, filter, rows);
          if (narrowed && !ids.length) continue;
          matched += ids.length;
          body.push(h('h3', { className: `items-heading${sec.current ? ' current' : ''}`, textContent: `${sec.tag.toUpperCase()} · ${sec.current ? 'this step' : 'not this step'}` }), grid(ids, sec.ids.length, !sec.current));
        }
      } else {
        const options = filterIds(s.preset, turn, shown, filter, rows);
        matched = options.length;
        body.push(grid(options, shown.length, false));
      }
      if (!matched) body.push(h('p', { className: 'hint', textContent: 'No items match the filter.' }));
      if (myTurn && sel) body.push(btn(sel.random ? 'Confirm random pick' : `Confirm ${nameOf(s, turn, sel.itemId)}`, () => void room.act(sel.itemId), { className: `commit ${turn.action}` }));
      afterRender = () => {
        restoreRows();
        if (refocus) search.focus();
      };
    } else if (!inLobby) {
      body.push(...finishedView(s, viewer));
    }

    logList.replaceChildren(...visibleHistory(s, turn, viewer).map((e) => {
      const li = h('li', { className: `${e.action} team-${e.team}` },
        `${s.teams[e.team].name}: ${e.action} `,
        e.itemId ? icon(s, e, e.itemId) : e.random ? '\u{1F3B2} ' : '',
        `${e.itemId ? nameOf(s, e, e.itemId) : e.random ? 'Random pick confirmed' : s.phase === 'done' ? '(not revealed)' : '(hidden)'}${e.random && e.itemId ? ' \u{1F3B2}' : ''}${e.auto ? ' (auto)' : ''}`);
      li.dataset.step = String(e.index + 1);
      return li;
    }));
    logSummary.textContent = `Log (${s.history.length})`;
    if (s.history.length) body.push(log);
    rest.replaceChildren(...body);
    onScreen = shownNow;
    followTurn();
    afterRender();
  }

  const fade = () => {
    const start = order.scrollLeft > 1;
    const end = order.scrollLeft + order.clientWidth < order.scrollWidth - 1;
    if (start || end) order.dataset.fade = start && end ? 'both' : start ? 'start' : 'end';
    else delete order.dataset.fade;
  };
  order.addEventListener('scroll', fade, { passive: true });

  /** Centres the active chip when it changes, or at once when `jump`; a swipe in between is left alone. */
  function followTurn(jump = false) {
    const chips = [...order.children] as HTMLElement[];
    const active = chips.findIndex((c) => c.hasAttribute('aria-current'));
    if (active !== -1 && (jump || active !== activeChip)) {
      const chip = chips[active];
      const smooth = !jump && activeChip !== -1 && !reducedMotion?.matches;
      order.scrollTo?.({ left: chip.offsetLeft - order.offsetLeft - (order.clientWidth - chip.offsetWidth) / 2, behavior: smooth ? 'smooth' : 'auto' });
    }
    activeChip = active;
    fade();
  }
  // Turning a phone or narrowing the window can make the strip scroll where it did not before: centre again, without a slide.
  let stripWidth = 0;
  const resized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
    if (order.clientWidth === stripWidth) return;
    stripWidth = order.clientWidth;
    followTurn(true);
  });
  resized?.observe(order);

  const unsubscribe = room.subscribe(() => render());
  const clock = setInterval(() => {
    void room.tick();
    showTimer();
    if (flip.counting()) flip.sync();
  }, 1000);
  render();
  return () => {
    resized?.disconnect();
    clearInterval(clock);
    unsubscribe();
  };
}