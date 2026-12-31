import { describe, expect, it } from 'vitest';
import { applyPick, autoChoice, confirmNext, currentTurn, picksOf, resumeFromPause, verifyState, type DraftState } from '../src/draft';
import { isPause, type Preset, type Team } from '../src/model';
import { availableList, tagsOf, visibleHistory } from '../src/rules';
import { validatePreset } from '../src/schema';
import { expandSteps } from '../src/turns';
import presetsJson from '../src/warno/data/presets.json';
import { builtinPresets, warnoPreset } from '../src/warno/preset';
import { started } from './fixtures';

const preset = (id: string): Preset => builtinPresets.find((p) => p.id === id)!.preset;
const casual = builtinPresets.filter((p) => p.id !== 'wcw-2026');
const sideOf = (p: Preset, id: string) => p.pools.divisions.items.find((i) => i.id === id)!.tags!.side;
const options = (s: DraftState) => availableList(s, currentTurn(s)!);

/** Advances through pauses and ready gates. */
function startTurn(s: DraftState, now = 0) {
  if (s.pausing) resumeFromPause(s, now);
  if (s.confirm) {
    confirmNext(s, 'A', now);
    confirmNext(s, 'B', now);
  }
}

/** Plays the next `n` turns by taking the first available item each time. */
function play(s: DraftState, n: number, choose?: (opts: string[]) => string) {
  for (let i = 0; i < n; i++) {
    startTurn(s);
    const turn = currentTurn(s)!;
    const opts = availableList(s, turn);
    const err = applyPick(s, turn.team, choose ? choose(opts) : opts[0], 0, false);
    if (err) throw new Error(err);
  }
}

/** Plays to the end the way the timer would: auto picks. */
function playOut(s: DraftState) {
  while (s.phase === 'drafting') {
    startTurn(s);
    const turn = currentTurn(s)!;
    applyPick(s, turn.team, autoChoice(s)!, 0, turn.timer > 0);
  }
}

// 1v1 Duel: 6 map bans, A picks a map, A chooses a side, 2 division bans, 2 division picks.
const MAP_TURNS = 7;
const afterMaps = (id = '1v1', side = 'nato') => {
  const s = started(preset(id));
  play(s, MAP_TURNS);
  play(s, 1, () => side);
  return s;
};

describe('built-in presets', () => {
  it('lists the championship preset between 3v3 and the one 2v2 open pool preset', () => {
    expect(builtinPresets.map((p) => p.id)).toEqual(['1v1', '2v2', '3v3', 'wcw-2026', 'open-shared', '1v1-bo3', '2v2-bo2-3v3maps']);
  });

  it('offers no 4v4 or 5v5 preset', () => {
    expect(builtinPresets.some((p) => p.id === '4v4')).toBe(false);
    expect(builtinPresets.some((p) => p.id === '5v5')).toBe(false);
  });

  it.each(builtinPresets.map((p) => p.id))('%s passes preset validation', (id) => {
    expect(validatePreset(preset(id)).ok).toBe(true);
  });

  it.each(builtinPresets.map((p) => p.id))('%s keeps the same step order, timers and pauses as the WARNO source', (id) => {
    const source = presetsJson.presets.find((p) => p.id === id)!.steps;

    const turns = expandSteps(preset(id).steps).flatMap((t) => {
      const target = t.action === 'choose' ? 'side' : t.target === 'maps' ? 'map' : 'division';
      const verb = t.action === 'choose' ? 'pick' : t.action;
      const pause = t.pause === undefined ? [] : [`pause ${t.pause}`];
      return [...pause, `${t.team} ${verb} ${target} ${t.timer}${t.blind ? ' blind' : ''}`];
    });

    expect(turns).toEqual(source);
  });

  it('1v1 map pool holds only 1v1 maps', () => {
    expect(preset('1v1').pools.maps.items.every((m) => m.id.startsWith('1v1-'))).toBe(true);
  });

  it('all divisions are in the division pool with their side and an https icon', () => {
    const items = preset('1v1').pools.divisions.items;

    expect(items.every((d) => ['nato', 'pact'].includes(d.tags!.side) && d.image!.startsWith('https://'))).toBe(true);
  });
});

describe('WARNO: maps are global', () => {
  it('a map banned by A is not available to B', () => {
    const s = started(preset('1v1'));
    const banned = options(s)[0];

    play(s, 1, () => banned);

    expect(options(s)).not.toContain(banned);
  });

  it('the map picked by A is gone for the rest of the draft', () => {
    const s = started(preset('1v1'));
    play(s, 6);

    play(s, 1);

    expect(picksOf(s, 'A', 'maps')).toHaveLength(1);
  });
});

describe('WARNO: side choice', () => {
  it('the chosen side belongs to the chooser and the other side to the opponent', () => {
    const s = afterMaps('1v1', 'pact');

    expect(tagsOf(s)).toEqual({ A: 'pact', B: 'nato' });
  });

  it('offers both sides to the chooser', () => {
    const s = started(preset('1v1'));
    play(s, MAP_TURNS);

    expect(options(s)).toEqual(['nato', 'pact']);
  });

  it('the opponent is never asked to choose a side', () => {
    const s = afterMaps();

    expect(currentTurn(s)!.action).not.toBe('choose');
  });
});

describe('WARNO: divisions are tied to sides', () => {
  it('a division ban offers only divisions of the opponent side', () => {
    const p = preset('1v1');
    const s = afterMaps('1v1', 'nato'); // A nato, B pact; first division ban is A's

    expect(options(s).every((id) => sideOf(p, id) === 'pact')).toBe(true);
  });

  it("the opponent's ban offers only divisions of the first team's side", () => {
    const p = preset('1v1');
    const s = afterMaps('1v1', 'nato');
    play(s, 1);

    expect(options(s).every((id) => sideOf(p, id) === 'nato')).toBe(true);
  });

  it('a division pick offers only divisions of the own side', () => {
    const p = preset('1v1');
    const s = afterMaps('1v1', 'nato');
    play(s, 2);

    expect(options(s).every((id) => sideOf(p, id) === 'nato')).toBe(true);
  });

  it('refuses a division of the other side', () => {
    const p = preset('1v1');
    const s = afterMaps('1v1', 'nato');
    play(s, 2);
    const foreign = p.pools.divisions.items.find((d) => d.tags!.side === 'pact')!.id;
    startTurn(s);

    expect(applyPick(s, 'A', foreign, 0, false)).toBe('Item not available');
  });

  it('a banned division cannot be picked by the team it was banned against', () => {
    const s = afterMaps('1v1', 'nato');
    let banned = '';
    play(s, 1, (opts) => (banned = opts[0])); // A bans a pact division against B
    play(s, 1); // B bans a nato division against A
    play(s, 1); // A picks

    expect(options(s)).not.toContain(banned);
  });
});

describe('WARNO: shared division pool', () => {
  const open = () => started(preset('open-shared'));

  it('a division picked by A stays available to B', () => {
    const s = open();
    play(s, 5); // maps
    let first = '';
    play(s, 1, (opts) => (first = opts[0]));
    play(s, 1);

    expect(options(s)).toContain(first);
  });

  it('hides division picks from the other team until the draft ends', () => {
    const s = open();
    play(s, 7); // 5 map turns, A's 2 division picks
    const seenByB = visibleHistory(s, currentTurn(s), 'B').filter((e) => e.target === 'divisions');

    expect(seenByB.map((e) => e.itemId)).toEqual(['', '']);
  });

  it('the same team cannot pick a division twice', () => {
    const s = open();
    play(s, 5);
    let first = '';
    play(s, 1, (opts) => (first = opts[0]));

    expect(options(s)).not.toContain(first);
  });
});

describe('WARNO: exclusive division pool', () => {
  it('1v1 Best of 3 does not let the other team pick the same division', () => {
    const s = started(preset('1v1-bo3'));
    play(s, 9); // 7 map turns, 2 division bans
    let first = '';
    play(s, 1, (opts) => (first = opts[0]));

    expect(options(s)).not.toContain(first);
  });
});

describe('WARNO: timers and pauses', () => {
  it('a map step runs a 30 second timer and no pause', () => {
    const s = started(preset('1v1'));

    expect([s.deadline, s.pausing]).toEqual([30_000, false]);
  });

  it('the first division step waits for both captains to confirm, with no timer running', () => {
    const s = afterMaps();

    expect([s.pausing, s.confirm, s.deadline]).toEqual([false, { A: false, B: false }, null]);
  });

  it('picks are refused while the captains have not confirmed', () => {
    const s = afterMaps();

    expect(applyPick(s, 'A', options(s)[0], 0, false)).toMatch(/confirm/i);
  });

  it('the division timer starts when both captains confirmed', () => {
    const s = afterMaps();
    confirmNext(s, 'A', 20_000);
    confirmNext(s, 'B', 20_000);

    expect(s.deadline).toBe(20_000 + 30_000);
  });

  it('later division steps run without any pause', () => {
    const s = afterMaps();
    play(s, 1);

    expect([s.pausing, s.confirm]).toEqual([false, null]);
  });

  it.each(casual.map((p) => p.id))('%s has no timed pause and at most one ready gate', (id) => {
    const pauses = preset(id).steps.filter(isPause);

    expect(pauses.every((p) => p.timer === undefined) && pauses.length <= 1).toBe(true);
  });

  it('a "pause N" line becomes a timed pause step', () => {
    const p = warnoPreset({ id: 'x', name: 'x', random: true, steps: ['A ban map 30', 'pause 20', 'B ban map 30'] });

    expect(p.steps[1]).toEqual({ action: 'pause', timer: 20 });
  });

  it('a "pause ready" line becomes a pause step that waits for both captains', () => {
    const p = warnoPreset({ id: 'x', name: 'x', random: true, steps: ['A ban map 30', 'pause ready', 'B ban map 30'] });

    expect(p.steps[1]).toEqual({ action: 'pause' });
  });

  it.each(presetsJson.presets.map((p) => p.id))('%s source has no trailing pause flag on a step line', (id) => {
    const steps = presetsJson.presets.find((p) => p.id === id)!.steps.filter((l) => !l.startsWith('pause '));

    expect(steps.filter((l) => l.split(/\s+/).slice(4).some((f) => f !== 'blind'))).toEqual([]);
  });

  it('the preset can gate every step on both captains when pauseBetweenSteps is set', () => {
    const p = preset('1v1');
    p.pauses.between = true;
    const s = started(p);

    applyPick(s, 'A', options(s)[0], 0, false);

    expect(s.confirm).toEqual({ A: false, B: false });
  });
});

describe('WARNO: automatic picks on timeout', () => {
  it('commit a legal item at every step, so the whole draft replays cleanly', () => {
    const s = started(preset('2v2'));

    playOut(s);

    expect(verifyState(s)).toBeNull();
  });

  it('finish the draft with every step used', () => {
    const s = started(preset('2v2'));

    playOut(s);

    expect(s.history).toHaveLength(expandSteps(preset('2v2').steps).length);
  });

  it('give each team its own side divisions only', () => {
    const p = preset('3v3');
    const s = started(p);
    playOut(s);
    const tags = tagsOf(s);

    const teams: Team[] = ['A', 'B'];
    expect(teams.every((t) => picksOf(s, t, 'divisions').every((id) => sideOf(p, id) === tags[t]))).toBe(true);
  });
});

describe('WARNO: history replay', () => {
  it('accepts a finished draft', () => {
    const s = started(preset('1v1'));
    playOut(s);

    expect(verifyState(s)).toBeNull();
  });

  it('flags a division of the wrong side slipped into the history', () => {
    const p = preset('1v1');
    const s = started(p);
    playOut(s);
    const last = s.history[s.history.length - 1];
    last.itemId = p.pools.divisions.items.find((d) => d.tags!.side !== sideOf(p, last.itemId))!.id;

    expect(verifyState(s)).toMatch(/illegal/);
  });

  it('flags a map taken twice', () => {
    const s = started(preset('1v1'));
    playOut(s);
    s.history[1].itemId = s.history[0].itemId;

    expect(verifyState(s)).toMatch(/illegal/);
  });
});

describe('built-in map icon size', () => {
  it('shows maps large and leaves divisions at the default', () => {
    const p = builtinPresets[0].preset;

    expect([p.pools.maps.iconSize, p.pools.divisions.iconSize]).toEqual(['large', undefined]);
  });
});

describe('built-in side images', () => {
  it('gives both sides an https icon from the icons repo', () => {
    const p = builtinPresets.find((b) => b.preset.tagging.assignment === 'chosen')!.preset;

    expect(p.tagging.images).toEqual({
      nato: 'https://raw.githubusercontent.com/DotSpy/warno-icons/master/sides/nato.png',
      pact: 'https://raw.githubusercontent.com/DotSpy/warno-icons/master/sides/pact.png',
    });
  });
});

describe('WARNO random steps', () => {
  it('enables random on every pick and ban step of every casual preset', () => {
    const steps = casual.flatMap((p) => p.preset.steps).filter((s) => s.action !== 'choose' && !isPause(s));

    expect(steps.length).toBeGreaterThan(0);
    expect(steps.every((s) => s.random === true)).toBe(true);
  });

  it('keeps side choices non-random', () => {
    const steps = builtinPresets.flatMap((p) => p.preset.steps).filter((s) => s.action === 'choose');

    expect(steps.some((s) => s.random)).toBe(false);
  });
});

describe('World Championship of Warno 2026', () => {
  const wcw = () => preset('wcw-2026');

  it('follows the tournament ban and pick order with a ready pause between blocks', () => {
    const order = wcw().steps.map((s) => (isPause(s) ? 'pause' : `${s.team} ${s.action} ${s.count} ${s.pool}${s.blind ? ' blind' : ''}`));

    expect(order).toEqual([
      'A ban 3 maps', 'pause', 'B ban 5 maps', 'pause', 'A ban 3 maps', 'pause',
      'B ban 2 divisions', 'pause', 'A ban 2 divisions', 'pause',
      'A pick 1 maps', 'A pick 1 divisions', 'pause', 'B pick 1 divisions', 'pause',
      'A ban 5 divisions', 'pause', 'B ban 5 divisions', 'pause',
      'B pick 1 maps', 'B pick 1 divisions', 'pause', 'A pick 1 divisions', 'pause',
      'A ban 5 divisions', 'pause', 'B ban 2 divisions', 'pause',
      'A pick 1 maps', 'pause', 'A pick 1 divisions blind', 'B pick 1 divisions blind',
    ]);
  });

  it('drafts from the 15 tournament maps', () => {
    expect(wcw().pools.maps.items.map((m) => m.name)).toEqual([
      'Black Forest', 'Death Row', 'Del Sur', 'Isura', 'Kreide', 'Mount River', 'Ohmen', 'Represa', 'Schondra', 'Stoneware', 'Surrounded', 'Taler',
      'Urban Frontline', 'Vertigo', 'Eiche',
    ]);
  });

  it('shows an image for every map', () => {
    expect(wcw().pools.maps.items.filter((m) => !m.image).map((m) => m.name)).toEqual([]);
  });

  it('lists the divisions of one nation next to each other', () => {
    const nations = wcw().pools.divisions.items.map((d) => d.tags!.nation);
    const groups = nations.filter((n, i) => n !== nations[i - 1]);

    expect(groups).toEqual([...new Set(nations)]);
  });

  it('has no sides, exclusive divisions, 30 second turns and no random', () => {
    const p = wcw();
    const turns = p.steps.filter((s) => !isPause(s));

    expect([p.tagging, p.pools.divisions.scope]).toEqual([{ assignment: 'none' }, 'exclusive']);
    expect(turns.every((s) => s.timer === 30 && !s.random && !s.restrict)).toBe(true);
  });

  it('plays to the end without running out of maps or divisions', () => {
    const s = started(wcw());

    playOut(s);

    expect([s.phase, s.history.length, verifyState(s)]).toEqual(['done', 41, null]);
  });
});
