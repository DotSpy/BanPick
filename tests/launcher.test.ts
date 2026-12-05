// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { mountLauncher } from '../src/launcher';
import type { RecentDraft } from '../src/recent';
import { makePreset, step } from './fixtures';

const click = (root: HTMLElement, label: string) => [...root.querySelectorAll('button')].find((b) => b.textContent === label)!.click();

const pickCard = (root: HTMLElement, id: string) => {
  const input = root.querySelector(`input[type=radio][value=${id}]`) as HTMLInputElement;
  input.checked = true;
  input.dispatchEvent(new Event('change'));
};

const memory = (seed: Record<string, string> = {}) => {
  const data = { ...seed };
  return { getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => void (data[k] = v) };
};

describe('launcher', () => {
  const presets = [
    { id: 'one', preset: makePreset([step('A', 'ban', 'maps')]), tag: 'Generic' },
    { id: 'two', preset: { ...makePreset([step('B', 'ban', 'maps')]), name: 'Second - with details (more)' }, tag: 'WARNO' },
  ];
  const groups = [
    { label: 'Built-in presets', presets: presets.slice(0, 1) },
    { label: 'WARNO presets', presets: presets.slice(1) },
  ];
  const mount = (onEditCopy = (_p: unknown) => {}, storage = memory(), open = (_url: string) => {}) => {
    const root = document.createElement('div');
    mountLauncher(root, { groups, base: 'http://h/', newId: () => 'room1', onEditCopy, builder: document.createElement('div'), storage, open });
    return root;
  };
  const radio = (root: HTMLElement, id: string) => root.querySelector(`input[type=radio][value=${id}]`) as HTMLInputElement;
  const tab = (root: HTMLElement, name: string) => [...root.querySelectorAll('[role=tab]')].find((t) => t.textContent === name) as HTMLElement;

  it('shows one radio card per preset with its name and tag', () => {
    const cards = [...mount().querySelectorAll('.preset-card')].map((c) => [c.querySelector('strong')!.textContent, c.querySelector('.tag')!.textContent]);

    expect(cards).toEqual([['Test', 'Generic'], ['Second', 'WARNO']]);
  });

  it('shows the name details on a muted second line with the pick and ban counts', () => {
    const meta = mount().querySelectorAll('.card-meta')[1].textContent;

    expect(meta).toBe('with details \u00b7 more \u00b7 1 ban \u00b7 0 picks');
  });

  it('selects the first card by default and previews it', () => {
    const root = mount();

    expect([radio(root, 'one').checked, root.querySelector('.preset-preview h3')!.textContent]).toEqual([true, 'Test']);
  });

  it('previews the card the user selects', () => {
    const root = mount();

    pickCard(root, 'two');

    expect([root.querySelector('.preset-preview h3')!.textContent, root.querySelector('.preset-preview .timeline li')!.getAttribute('title')]).toEqual(['Second', '1. Team B ban maps']);
  });

  it('puts each preset card under its labelled group', () => {
    const root = mount();

    const shown = [...root.querySelectorAll('fieldset')].map((g) => [g.querySelector('legend')!.textContent, [...g.querySelectorAll('input')].map((i) => i.value)]);

    expect(shown).toEqual([['Built-in presets', ['one']], ['WARNO presets', ['two']]]);
  });

  it('uses no native select', () => {
    expect(mount().querySelector('select')).toBeNull();
  });

  it('explains the three steps under the title', () => {
    expect(mount().querySelector('.onboarding')!.textContent).toBe('Pick a preset, create a room, share the link with the other team.');
  });

  it('lists the preset builder as its own tab between the presets and Build with AI', () => {
    expect([...mount().querySelectorAll('[role=tab]')].map((t) => t.textContent)).toEqual(['Quick Start', 'Preset builder', 'Build with AI']);
  });

  it('opens on the Preset builder tab when asked', () => {
    const root = document.createElement('div');
    mountLauncher(root, { groups: [{ label: 'All', presets }], base: 'http://h/', newId: () => 'r', onEditCopy: () => {}, builder: document.createElement('div'), storage: memory(), startInBuilder: true });

    expect([tab(root, 'Preset builder').getAttribute('aria-selected'), tab(root, 'Quick Start').getAttribute('aria-selected')]).toEqual(['true', 'false']);
  });

  it('puts a sparkle icon on the Build with AI tab', () => {
    expect(tab(mount(), 'Build with AI').querySelector('svg.glyph')).not.toBeNull();
  });

  it('shows the Build with AI tab only after it is selected', () => {
    const root = mount();
    const ai = tab(root, 'Build with AI');

    const before = (root.querySelectorAll('[role=tabpanel]')[2] as HTMLElement).hidden;
    ai.click();

    expect([before, (root.querySelectorAll('[role=tabpanel]')[2] as HTMLElement).hidden, ai.getAttribute('aria-selected')]).toEqual([true, false, 'true']);
  });

  it('opens the new room for the selected card instead of listing its link', () => {
    const opened: string[] = [];
    const root = mount(undefined, undefined, (url) => opened.push(url));
    pickCard(root, 'two');

    click(root, 'Start draft');

    expect([opened, root.querySelector('.links')]).toEqual([['http://h/#room/room1/builtin-two'], null]);
  });

  it('puts the actions in the preview, with Start draft last and filled', () => {
    const actions = [...mount().querySelectorAll('.launcher-actions button')];

    expect([actions.map((b) => b.textContent), actions[0].classList.contains('ghost'), actions[0].querySelector('svg')!== null, actions[1].querySelector('svg') !== null]).toEqual([['Edit copy', 'Start draft'], true, true, true]);
  });

  it('hands a copy of the selected preset to the builder and opens its tab', () => {
    const edited: unknown[] = [];
    const root = mount((p) => edited.push(p));

    click(root, 'Edit copy');

    expect([edited[0], edited[0] === presets[0].preset, tab(root, 'Preset builder').getAttribute('aria-selected')]).toEqual([presets[0].preset, false, 'true']);
  });

  it('does not load a preset into the builder just because the selection changes', () => {
    const edited: unknown[] = [];
    const root = mount((p) => edited.push(p));

    pickCard(root, 'two');

    expect(edited).toEqual([]);
  });
});

describe('launcher, recently used', () => {
  const entries = [
    { id: 'one', preset: makePreset([step('A', 'ban', 'maps')]), tag: 'Generic' },
    { id: 'two', preset: { ...makePreset([step('B', 'ban', 'maps')]), name: 'Second' }, tag: 'WARNO' },
  ];
  const NOW = new Date(2026, 11, 4, 18, 0).getTime();
  const at = (...d: [number, number, number, number?, number?]) => new Date(...d).getTime();
  const drafts = (...list: Omit<RecentDraft, 'since'>[]) => memory({ 'banpick-recent-drafts': JSON.stringify(list.map((d) => ({ ...d, since: d.at }))) });
  const mount = (storage = memory(), opened: string[] = []) => {
    const root = document.createElement('div');
    mountLauncher(root, { groups: [{ label: 'All', presets: entries }], base: 'http://h/', newId: () => 'fresh', onEditCopy: () => {}, builder: document.createElement('div'), storage, open: (u) => opened.push(u), now: () => NOW });
    return root;
  };
  const rows = (root: HTMLElement) => [...root.querySelectorAll('.recent .recent-row')];

  it('hides the section while there is no history', () => {
    expect((mount().querySelector('.recent') as HTMLElement).hidden).toBe(true);
  });

  const meta = (root: HTMLElement) => rows(root).filter((r) => !r.closest('[hidden]')).map((r) => [r.querySelector('.recent-open')!.textContent, r.querySelector('.recent-meta')!.textContent]);

  it('shows one row per preset, newest use first, with how many drafts, your side and when', () => {
    const root = mount(drafts(
      { roomId: 'r1', presetRef: 'builtin-two', name: 'Second', side: 'A', at: at(2026, 11, 4, 14, 2) },
      { roomId: 'r2', presetRef: 'p9', name: 'Mine - 5v5', side: null, at: at(2026, 11, 3, 9, 0) },
      { roomId: 'r3', presetRef: 'builtin-two', name: 'Second', side: 'B', at: at(2026, 10, 28, 12, 0) },
      { roomId: 'r4', presetRef: 'builtin-one', name: 'Test', side: 'B', at: at(2026, 10, 28, 12, 0) },
    ));

    expect(meta(root)).toEqual([
      ['Second', '2 drafts · Team A · last today 14:02'],
      ['Mine', 'Yesterday'],
      ['Test', 'Team B · Nov 28'],
    ]);
  });

  it('opens the latest room of a preset from its name', () => {
    const root = mount(drafts(
      { roomId: 'new', presetRef: 'builtin-two', name: 'Second', side: null, at: NOW },
      { roomId: 'old', presetRef: 'builtin-two', name: 'Second', side: null, at: NOW - 1000 },
    ));

    expect((root.querySelector('.recent-open') as HTMLAnchorElement).getAttribute('href')).toBe('http://h/#room/new/builtin-two');
  });

  it('starts a new room with that preset from Start', () => {
    const opened: string[] = [];
    const root = mount(drafts({ roomId: 'r1', presetRef: 'p9', name: 'Mine - 5v5', side: null, at: NOW }), opened);
    const start = root.querySelector('.recent-start') as HTMLButtonElement;

    start.click();

    expect([start.textContent, start.getAttribute('aria-label'), opened]).toEqual(['Start', 'Start a new draft with Mine - 5v5', ['http://h/#room/fresh/p9']]);
  });

  it('shows three presets until Show all is pressed', () => {
    const root = mount(drafts(...['a', 'b', 'c', 'd', 'e'].map((p, i) => ({ roomId: `r${i}`, presetRef: p, name: p.toUpperCase(), side: null, at: NOW - i }))));
    const before = meta(root).map(([n]) => n);

    click(root, 'Show all (5)');
    const all = meta(root).map(([n]) => n);
    click(root, 'Show less');

    expect([before, all, meta(root).length]).toEqual([['A', 'B', 'C'], ['A', 'B', 'C', 'D', 'E'], 3]);
  });

  it('has no Show all button for three presets or fewer', () => {
    const root = mount(drafts({ roomId: 'r1', presetRef: 'p9', name: 'Mine', side: null, at: NOW }));

    expect(root.querySelector('.recent-more')).toBeNull();
  });

  it('selects the preset of the newest draft by default', () => {
    const root = mount(drafts({ roomId: 'r1', presetRef: 'builtin-two', name: 'Second', side: null, at: NOW }));

    expect((root.querySelector('input[value=two]') as HTMLInputElement).checked).toBe(true);
  });

  it('selects the first card when the newest draft used a saved preset', () => {
    const root = mount(drafts({ roomId: 'r1', presetRef: 'p9', name: 'Mine', side: null, at: NOW }));

    expect((root.querySelector('input[value=one]') as HTMLInputElement).checked).toBe(true);
  });

  it('no longer writes the old preset list', () => {
    const storage = memory();
    const root = mount(storage);
    pickCard(root, 'two');

    click(root, 'Start draft');
    click(root, 'Edit copy');

    expect(storage.getItem('banpick-recent')).toBeNull();
  });
});

describe('launcher preview strip', () => {
  const preview = (preset: ReturnType<typeof makePreset>) => {
    const root = document.createElement('div');
    mountLauncher(root, { groups: [{ label: 'All', presets: [{ id: 'p', tag: 'Generic', preset }] }], base: 'http://h/', newId: () => 'r', onEditCopy: () => {}, builder: document.createElement('div'), storage: localStorage, open: () => {} });
    return root.querySelector<HTMLElement>('.preset-preview')!;
  };
  const chips = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('.timeline li')];

  it('shows the pause as a pause chip', () => {
    const el = preview(makePreset([step('A', 'ban', 'maps'), { action: 'pause' }, step('B', 'ban', 'maps')]));

    expect([chips(el).map((c) => c.className.split(' ').slice(0, 2).join(' ')), chips(el)[1].dataset.short]).toEqual([['tl team-A', 'tl pause', 'tl team-B'], 'ready']);
  });

  it('shows the whole order as chips under a Draft order label, with no fold', () => {
    const el = preview(makePreset([step('A', 'ban', 'maps', { count: 2 }), step('B', 'pick', 'maps')]));

    expect([el.querySelector('.draft-order-label')?.textContent, chips(el).length, !!el.querySelector('details'), !!el.querySelector('.preview-steps')]).toEqual(['Draft order', 3, false, false]);
  });

  it('announces the picked preset, not its whole draft order', () => {
    const root = document.createElement('div');
    const presets = [{ id: 'p', tag: 'Generic', preset: makePreset([step('A', 'ban', 'maps')]) }, { id: 'q', tag: 'Generic', preset: { ...makePreset([step('B', 'pick', 'maps')]), name: 'Other' } }];
    mountLauncher(root, { groups: [{ label: 'All', presets }], base: 'http://h/', newId: () => 'r', onEditCopy: () => {}, builder: document.createElement('div'), storage: localStorage, open: () => {} });
    const live = root.querySelector('[aria-live=polite]')!;

    pickCard(root, 'q');

    expect([root.querySelector('[aria-live=polite]') === live, live.querySelector('h3')?.textContent, !!live.querySelector('.timeline'), !!root.querySelector('.preset-preview .timeline')]).toEqual([true, 'Other', false, true]);
  });

  it('shows pauses between steps in the strip', () => {
    const el = preview(makePreset([step('A', 'ban', 'maps'), step('B', 'ban', 'maps')], { pauses: { between: true } }));

    expect(el.querySelectorAll('.timeline li.pause')).toHaveLength(1);
  });
});


describe('shared preset quick start', () => {
  const preset = makePreset([step('A', 'ban', 'maps')]);
  const settle = () => new Promise((r) => setTimeout(r, 0));
  const setup = (ref: string | null, saveLinked?: (p: typeof preset) => Promise<string>) => {
    const root = document.createElement('div');
    const opened: string[] = [];
    const launcher = mountLauncher(root, { groups: [], base: 'http://h/', newId: () => 'r', onEditCopy: () => {}, builder: document.createElement('div'), storage: memory(), open: (url) => opened.push(url), linked: { preset, ref }, saveLinked });
    return { root, opened, launcher };
  };
  it('starts a saved shared preset without opening the builder', async () => {
    const { root, opened } = setup('saved');
    expect(root.querySelector('[role=tab]')?.getAttribute('aria-selected')).toBe('true');
    click(root, 'Start draft');
    await settle();
    expect(opened).toEqual(['http://h/#room/r/saved']);
  });
  it('saves a compressed shared preset before opening its room', async () => {
    const { root, opened } = setup(null, async () => 'new');
    click(root, 'Start draft');
    await settle();
    expect(opened).toEqual(['http://h/#room/r/new']);
  });
  it('shows an error instead of opening a room when saving fails', async () => {
    const { root, opened } = setup(null, async () => { throw new Error('offline'); });
    click(root, 'Start draft');
    await settle();
    expect(opened).toEqual([]);
    expect(root.querySelector('.launch-status')?.textContent).toBe('Could not start draft: offline');
  });
  it('reuses a saved reference for repeated starts of the same shared content', async () => {
    const saved: unknown[] = [];
    const { root, opened } = setup(null, async (p) => { saved.push(p); return 'new'; });
    click(root, 'Start draft');
    await settle();
    click(root, 'Start draft');
    await settle();
    expect(saved).toEqual([preset]);
    expect(opened).toEqual(['http://h/#room/r/new', 'http://h/#room/r/new']);
  });
  it('updates the shared preview and saves edited content separately from the original', async () => {
    const saved: unknown[] = [];
    const { root, opened, launcher } = setup('original', async (p) => { saved.push(p); return 'copy'; });
    click(root, 'Edit copy');
    const edited = { ...preset, name: 'Edited shared preset' };
    launcher.builderChanged(edited);
    click(root, 'Quick Start');
    expect(root.querySelector('.preset-preview h3')?.textContent).toBe(edited.name);
    expect(root.querySelector('.card-head strong')?.textContent).toBe(edited.name);
    click(root, 'Start draft');
    await settle();
    expect(saved).toEqual([edited]);
    expect(opened).toEqual(['http://h/#room/r/copy']);
    launcher.builderChanged(preset);
    click(root, 'Start draft');
    await settle();
    expect(opened[1]).toBe('http://h/#room/r/original');
  });
  it('reuses the reference when the shared copy was saved in the builder', async () => {
    const { root, opened, launcher } = setup('original');
    const edited = { ...preset, name: 'Saved copy' };
    launcher.builderChanged(edited);
    launcher.builderSaved(edited, 'copy');
    click(root, 'Start draft');
    await settle();
    expect(opened).toEqual(['http://h/#room/r/copy']);
  });

});
