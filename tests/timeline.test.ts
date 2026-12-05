// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { applyCommit, applyPick, confirmNext } from '../src/draft';
import { timeline } from '../src/timeline';
import { items, makePreset, sideTagging, started, step } from './fixtures';

const chips = (el: HTMLElement) => [...el.querySelectorAll('li')];
const classes = (el: HTMLElement) => chips(el).map((c) => c.className);
const statuses = (el: HTMLElement) => classes(el).map((c) => c.split(' ').pop());
const between = { pauses: { between: true } };

describe('timeline preview (no draft state)', () => {
  it('shows one chip per turn, expanding step counts', () => {
    const preset = makePreset([step('A', 'ban', 'maps', { count: 2 }), step('B', 'pick', 'maps')]);

    expect(chips(timeline(preset))).toHaveLength(3);
  });

  it('labels each chip with team, action and target', () => {
    const el = timeline(makePreset([step('B', 'pick', 'maps')]));

    expect(el.querySelector('li')!.textContent).toContain('B');
    expect(el.querySelector('li')!.textContent).toContain('PICK');
    expect(el.querySelector('li')!.textContent).toContain('maps');
  });

  it('marks every turn as upcoming', () => {
    const el = timeline(makePreset([step('A', 'ban', 'maps'), step('B', 'ban', 'maps')]));

    expect(classes(el).every((c) => c.includes('upcoming'))).toBe(true);
  });

  it('shows timer and blind flags', () => {
    const el = timeline(makePreset([step('A', 'pick', 'maps', { timer: 30, blind: true })]));

    expect(el.querySelector('.tl-meta')!.textContent).toBe('30s \u00b7 blind');
  });

  it('puts a pause chip before the turn it precedes', () => {
    const el = timeline(makePreset([step('A', 'ban', 'maps', { pause: 20 })]));

    expect(chips(el).map((c) => c.textContent)).toEqual([expect.stringContaining('Pause 20s'), expect.stringContaining('BAN')]);
  });

  it('gives a pause chip a short label', () => {
    const el = timeline(makePreset([step('A', 'ban', 'maps', { pause: 'ready' }), step('B', 'ban', 'maps', { pause: 20 })]));

    expect([...el.querySelectorAll<HTMLElement>('.pause')].map((c) => c.dataset.short)).toEqual(['ready', '20s']);
  });

  it('describes a ready pause as waiting for captains', () => {
    const el = timeline(makePreset([step('A', 'ban', 'maps', { pause: 'ready' })]));

    expect(el.querySelector('.pause')!.textContent).toContain('Pause \u00b7 both confirm');
  });
});

describe('timeline during a draft', () => {
  const preset = () => makePreset([step('A', 'ban', 'maps'), step('B', 'ban', 'maps'), step('A', 'pick', 'maps')]);

  it('marks done, current and upcoming turns', () => {
    const s = started(preset());
    applyPick(s, 'A', 'map-1', 0, false);

    expect(classes(timeline(s.preset, s)).map((c) => c.split(' ').pop())).toEqual(['done', 'current', 'upcoming']);
  });

  it('shows who acted and what was banned', () => {
    const s = started(preset());
    s.teams.A.name = 'Ada';
    applyPick(s, 'A', 'map-1', 0, false);

    expect(chips(timeline(s.preset, s))[0].title).toBe('1. Ada ban maps: map-1');
  });

  it('flags the current turn with aria-current', () => {
    const s = started(preset());

    expect(chips(timeline(s.preset, s))[0].getAttribute('aria-current')).toBe('step');
  });

  it('marks everything done when the draft is finished', () => {
    const s = started(preset());
    applyPick(s, 'A', 'map-1', 0, false);
    applyPick(s, 'B', 'map-2', 0, false);
    applyPick(s, 'A', 'map-3', 0, false);

    expect(classes(timeline(s.preset, s)).every((c) => c.endsWith('done'))).toBe(true);
  });

  it('shows an icon for a chosen item that has an image', () => {
    const p = preset();
    p.pools.maps.items[0].image = 'https://x.test/m.png';
    const s = started(p);
    applyPick(s, 'A', 'map-1', 0, false);

    expect(timeline(s.preset, s).querySelector('img')!.getAttribute('src')).toBe('https://x.test/m.png');
  });
});

describe('timeline blind picks', () => {
  const blind = () => makePreset([step('A', 'pick', 'maps', { blind: true, reveal: 'end' }), step('B', 'pick', 'maps')]);

  it("hides the opponent's blind pick", () => {
    const s = started(blind());
    applyPick(s, 'A', 'map-1', 0, false);

    expect(chips(timeline(s.preset, s, 'B'))[0].textContent).toContain('hidden');
  });

  it('does not leak the hidden item name in the title', () => {
    const s = started(blind());
    applyPick(s, 'A', 'map-1', 0, false);

    expect(chips(timeline(s.preset, s, null))[0].title).not.toContain('map-1');
  });

  it('shows the picker their own blind pick', () => {
    const s = started(blind());
    applyPick(s, 'A', 'map-1', 0, false);

    expect(chips(timeline(s.preset, s, 'A'))[0].textContent).toContain('map-1');
  });

  it('reveals the blind pick once the draft is finished', () => {
    const s = started(blind());
    applyPick(s, 'A', 'map-1', 0, false);
    applyPick(s, 'B', 'map-2', 0, false);

    expect(chips(timeline(s.preset, s, null))[0].textContent).toContain('map-1');
  });

  it("shows the opponent's secret pick once its reveal is published", () => {
    const s = started(makePreset([step('A', 'pick', 'divisions'), step('B', 'pick', 'divisions', { blind: true, reveal: 'end' })]));
    applyPick(s, 'A', 'cav', 0, false);
    applyCommit(s, 'B', 'c1', 0, false);

    s.reveals = [{ entry: 1, itemId: 'gd', salt: 'salt', at: 2 }];

    expect(chips(timeline(s.preset, s, 'A'))[1].textContent).toContain('gd');
  });

  it('says a secret pick was not revealed when the draft ends without its reveal', () => {
    const s = started(makePreset([step('A', 'pick', 'divisions'), step('B', 'pick', 'divisions', { blind: true, reveal: 'end' })]));
    applyPick(s, 'A', 'cav', 0, false);

    applyCommit(s, 'B', 'c1', 0, false);

    expect(chips(timeline(s.preset, s, 'A'))[1].textContent).toContain('not revealed');
  });
});

describe('timeline pause state', () => {
  it('marks a timed pause as current while the draft is paused', () => {
    const s = started(makePreset([step('A', 'ban', 'maps', { pause: 20 })]));

    expect(timeline(s.preset, s).querySelector('.pause')!.className).toContain('current');
  });
});

describe('timeline icon size', () => {
  it("uses the item pool's icon size", () => {
    const p = makePreset([step('A', 'ban', 'maps')]);
    p.pools.maps.items[0].image = 'https://x.test/m.png';
    p.pools.maps.iconSize = 'large';
    const s = started(p);
    applyPick(s, 'A', 'map-1', 0, false);

    expect(timeline(s.preset, s).querySelector('img')!.classList.contains('icon-large')).toBe(true);
  });
});

describe('timeline tag choices', () => {
  it('shows the icon of a chosen tag value', () => {
    const p = makePreset([step('A', 'choose', 'side')], { tagging: { ...sideTagging(), images: { nato: 'https://x.test/n.png' } } });
    const s = started(p);
    applyPick(s, 'A', 'nato', 0, false);

    expect(timeline(s.preset, s).querySelector('img')!.getAttribute('src')).toBe('https://x.test/n.png');
  });
});

describe('timeline outcome chips', () => {
  const timed = () => makePreset([step('A', 'ban', 'maps', { timer: 30, restrict: undefined }), step('B', 'ban', 'maps', { timer: 30 })]);

  it('drops the timer from a finished chip', () => {
    const s = started(timed());
    applyPick(s, 'A', 'map-1', 0, false);

    expect(chips(timeline(s.preset, s))[0].querySelector('.tl-meta')).toBeNull();
  });

  it('keeps the timer on the current and upcoming chips', () => {
    const s = started(timed());
    applyPick(s, 'A', 'map-1', 0, false);

    expect(chips(timeline(s.preset, s))[1].querySelector('.tl-meta')!.textContent).toBe('30s');
  });

  it('drops the restriction text from a finished chip', () => {
    const preset = makePreset([step('A', 'choose', 'side'), step('A', 'pick', 'divisions', { restrict: 'tag' })], { tagging: sideTagging() });
    const s = started(preset);
    applyPick(s, 'A', 'nato', 0, false);
    applyPick(s, 'A', 'cav', 0, false);

    expect(chips(timeline(s.preset, s))[1].textContent).not.toContain('restricted');
  });

  it('still marks a hidden blind pick as blind', () => {
    const s = started(makePreset([step('A', 'pick', 'maps', { blind: true, timer: 30 }), step('B', 'ban', 'maps')]));
    applyPick(s, 'A', 'map-1', 0, false);

    expect(chips(timeline(s.preset, s, 'B'))[0].querySelector('.tl-meta')!.textContent).toBe('blind');
  });
});

describe('random picks', () => {
  const draft = (finish: boolean) => {
    const s = started(makePreset([step('A', 'ban', 'maps', { random: true }), step('B', 'pick', 'maps')]));
    applyPick(s, 'A', 'map-1', 0, false, true);
    if (finish) applyPick(s, 'B', 'map-2', 0, false);
    return s;
  };

  it('names the drawn item as soon as it is confirmed', () => {
    const s = draft(false);

    expect(chips(timeline(s.preset, s, 'B'))[0].querySelector('.tl-body')!.textContent).toBe('map-1');
  });

  it('names the drawn item once the draft is finished', () => {
    const s = draft(true);

    expect(chips(timeline(s.preset, s, null))[0].querySelector('.tl-body')!.textContent).toBe('map-1');
  });
});

describe('timeline one current step', () => {
  it('marks only the pause chip as current while waiting for confirmation', () => {
    const s = started(makePreset([step('A', 'ban', 'maps', { pause: 'ready' })]));
    const el = timeline(s.preset, s);

    expect([statuses(el), chips(el)[1].hasAttribute('aria-current')]).toEqual([['current', 'upcoming'], false]);
  });

  it('marks only the pause chip as current during a timed pause', () => {
    const s = started(makePreset([step('A', 'ban', 'maps', { pause: 20 })]));

    expect(statuses(timeline(s.preset, s))).toEqual(['current', 'upcoming']);
  });

  it('makes the turn current once both captains confirmed', () => {
    const s = started(makePreset([step('A', 'ban', 'maps', { pause: 'ready' })]));
    confirmNext(s, 'A', 0);
    confirmNext(s, 'B', 0);

    expect(statuses(timeline(s.preset, s))).toEqual(['done', 'current']);
  });
});

describe('timeline pauses between steps', () => {
  const three = () => makePreset([step('A', 'ban', 'maps'), step('B', 'ban', 'maps'), step('A', 'pick', 'maps')], between);
  const isPause = (el: HTMLElement) => chips(el).map((c) => c.classList.contains('pause'));

  it('puts a ready pause before every turn but the first', () => {
    const el = timeline(three());

    expect([isPause(el), el.querySelector('.pause')!.textContent]).toEqual([[false, true, false, true, false], expect.stringContaining('Pause · both confirm')]);
  });

  it("shows a turn's own pause instead of a second one", () => {
    const el = timeline(makePreset([step('A', 'ban', 'maps'), step('B', 'ban', 'maps', { pause: 20 })], between));

    expect(chips(el).filter((c) => c.classList.contains('pause')).map((c) => c.textContent)).toEqual([expect.stringContaining('Pause 20s')]);
  });

  it('marks the ready check after a move as the one current step', () => {
    const s = started(three());
    applyPick(s, 'A', 'map-1', 0, false);

    expect(statuses(timeline(s.preset, s))).toEqual(['done', 'current', 'upcoming', 'upcoming', 'upcoming']);
  });

  it('marks every chip done when the draft is finished', () => {
    const s = started(three());
    for (const [team, id] of [['A', 'map-1'], ['B', 'map-2'], ['A', 'map-3']] as const) {
      applyPick(s, team, id, 0, false);
      if (s.confirm) {
        confirmNext(s, 'A', 0);
        confirmNext(s, 'B', 0);
      }
    }

    expect([s.phase, statuses(timeline(s.preset, s))]).toEqual(['done', ['done', 'done', 'done', 'done', 'done']]);
  });

  it('shows a pause that never ran as skipped when the draft opens on a skip', () => {
    const preset = makePreset([step('A', 'ban', 'divisions'), step('B', 'ban', 'maps'), step('A', 'pick', 'maps')], between);
    preset.pools.divisions.items = [];
    const s = started(preset);

    expect([s.turnIndex, s.confirm, statuses(timeline(s.preset, s))]).toEqual([1, null, ['skipped', 'skipped', 'current', 'upcoming', 'upcoming']]);
  });

  it('shows the pause before a skipped turn as skipped', () => {
    const preset = makePreset([step('A', 'ban', 'maps'), step('B', 'ban', 'maps'), step('A', 'pick', 'divisions')], between);
    preset.pools.maps.items = items('only');
    const s = started(preset);
    applyPick(s, 'A', 'only', 0, false);

    expect(statuses(timeline(s.preset, s))).toEqual(['done', 'skipped', 'skipped', 'current', 'upcoming']);
  });
});
