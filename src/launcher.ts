import { aiPanel } from './ai-panel';
import { btn, h } from './dom';
import { glyph } from './glyph';
import type { Preset } from './model';
import { splitName, stepLines, summary, timerSummary, totals } from './preset-info';
import { loadDrafts, type RecentDraft } from './recent';
import { roomLink } from './route';

export interface PresetEntry {
  id: string;
  preset: Preset;
  /** Short label on the card, e.g. the game the preset is for. */
  tag: string;
}

export interface PresetGroup {
  label: string;
  presets: PresetEntry[];
}

export interface LauncherDeps {
  groups: PresetGroup[];
  base: string;
  newId: () => string;
  onEditCopy: (p: Preset) => void;
  /** The builder, shown in its own tab; copying a preset into it switches to that tab. */
  builder: HTMLElement;
  storage?: Pick<Storage, 'getItem' | 'setItem'>;
  now?: () => number;
  /** Opens a room link; defaults to navigating this tab to it. */
  open?: (url: string) => void;
  linked?: { preset: Preset; ref: string | null };
  /** Opens on the Preset builder tab, as for a preset's own address. */
  startInBuilder?: boolean;
  saveLinked?: (p: Preset) => Promise<string>;
}

/** Lets a user start a room from a built-in preset, or load a copy of it into the builder. */
export function mountLauncher(root: HTMLElement, d: LauncherDeps) {
  const entries = d.groups.flatMap((g) => g.presets);
  const linked = d.linked;
  const linkedEntry = linked ? { id: 'linked-preset', preset: linked.preset, tag: 'Shared' } : undefined;
  if (linkedEntry) entries.unshift(linkedEntry);
  const now = d.now ?? Date.now;
  const drafts = loadDrafts(d.storage, now());
  let selected = linkedEntry ?? entries.find((e) => `builtin-${e.id}` === drafts[0]?.presetRef) ?? entries[0];
  let creating = false;
  // Cache references by content, not just by card: an edited copy must never reuse the original ID.
  const linkedRefs = new Map<string, string>();
  if (linked?.ref) linkedRefs.set(JSON.stringify(linked.preset), linked.ref);
  let editingLinked = !!linkedEntry;
  const status = h('p', { role: 'status', className: 'launch-status' });
  const inputs = new Map<string, HTMLInputElement>();
  const preview = h('aside', { className: 'preset-preview', ariaLive: 'polite' });
  const recent = h('div', { className: 'recent' });

  const renderPreview = () => {
    const { title, meta } = splitName(selected.preset.name);
    const t = totals(selected.preset);
    preview.replaceChildren(
      h('h3', { textContent: title }),
      h('p', { className: 'hint', textContent: [meta, selected.tag].filter(Boolean).join(' \u00b7 ') }),
      h('p', { className: 'preview-totals', textContent: `Team A: ${t.A.ban} bans, ${t.A.pick} picks \u00b7 Team B: ${t.B.ban} bans, ${t.B.pick} picks \u00b7 ${timerSummary(selected.preset)}` }),
      h('div', { className: 'launcher-actions' },
        h('button', { type: 'button', className: 'ghost', onclick: editCopy }, glyph('copy'), 'Edit copy'),
        h('button', { type: 'button', className: 'primary-action', disabled: creating, onclick: () => void createRoom() }, glyph('play'), 'Start draft')),
      status,
      h('details', { className: 'draft-details' }, h('summary', { textContent: `Draft order · ${selected.preset.steps.length} steps` }),
        h('ol', { className: 'preview-steps' }, ...stepLines(selected.preset).map((l, i) => h('li', { className: l.team ? `team-${l.team} action-${selected.preset.steps[i].action}` : 'pause', textContent: l.text })))),
    );
  };
  const choose = (id: string, reveal = false) => {
    if (!creating) status.textContent = '';
    selected = entries.find((e) => e.id === id) ?? selected;
    inputs.get(selected.id)!.checked = true;
    renderPreview();
    if (reveal && window.matchMedia?.('(max-width: 52rem)').matches) {
      preview.scrollIntoView?.({ block: 'start' });
    }
  };
  const when = (at: number) => {
    const day = (t: number) => new Date(t).setHours(0, 0, 0, 0);
    const days = Math.round((day(now()) - day(at)) / 86_400_000);
    if (days === 0) return `Today ${new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
    return days === 1 ? 'Yesterday' : new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  };
  // One row per preset: the latest room it was used in, and how many rooms used it
  const byPreset = new Map<string, RecentDraft[]>();
  for (const r of drafts) byPreset.set(r.presetRef, [...(byPreset.get(r.presetRef) ?? []), r]);
  const used = [...byPreset.values()];
  const presetRow = ([latest, ...older]: RecentDraft[]) => {
    const { title } = splitName(latest.name);
    const date = when(latest.at);
    const meta = [older.length && `${older.length + 1} drafts`, latest.side && `Team ${latest.side}`, older.length ? `last ${date.toLowerCase()}` : date].filter(Boolean).join(' · ');
    return h('li', { className: 'recent-row' },
      h('a', { className: 'recent-open', href: roomLink(d.base, latest.roomId, latest.presetRef).url, title: `Open the latest room of ${latest.name}`, textContent: title }),
      h('span', { className: 'recent-meta', textContent: meta }),
      h('button', { type: 'button', className: 'ghost recent-start', ariaLabel: `Start a new draft with ${latest.name}`, textContent: 'Start', onclick: () => open(roomLink(d.base, d.newId(), latest.presetRef).url) }));
  };
  const SHOWN = 3;
  const rows = used.map(presetRow);
  const rest = rows.slice(SHOWN);
  const showRest = (show: boolean) => rest.forEach((r) => { r.hidden = !show; });
  showRest(false);
  const more = rest.length
    ? btn(`Show all (${used.length})`, () => {
      const show = rest[0].hidden !== false;
      showRest(show);
      more!.textContent = show ? 'Show less' : `Show all (${used.length})`;
    }, { className: 'ghost recent-more' })
    : null;
  recent.hidden = used.length === 0;
  recent.replaceChildren(h('h3', { textContent: 'Recently used' }), h('ul', { className: 'recent-list' }, ...rows), ...(more ? [more] : []));

  const cardBody = (e: PresetEntry) => {
    const { title, meta } = splitName(e.preset.name);
    return h('span', { className: 'card-body' },
      h('span', { className: 'card-head' }, h('strong', { textContent: title }), h('span', { className: 'tag', textContent: e.tag })),
      h('span', { className: 'card-meta', textContent: [meta, summary(e.preset)].filter(Boolean).join(' \u00b7 ') }));
  };
  const card = (e: PresetEntry) => {
    const input = h('input', { type: 'radio', name: 'preset', value: e.id, className: 'card-input' }) as HTMLInputElement;
    inputs.set(e.id, input);
    input.addEventListener('change', () => choose(e.id, true));
    return h('label', { className: 'preset-card' }, input, cardBody(e));
  };
  const group = (g: PresetGroup) => h('fieldset', { className: 'preset-group' }, h('legend', { textContent: g.label }), h('div', { className: 'preset-cards' }, ...g.presets.map(card)));

  let showBuilder = () => {};
  const edit = (p: Preset) => {
    editingLinked = false;
    d.onEditCopy(p);
    showBuilder();
  };
  const open = d.open ?? ((u: string) => location.assign(u));
  const setBusy = (busy: boolean) => {
    creating = busy;
    const start = preview.querySelector<HTMLButtonElement>('.primary-action');
    if (start) start.disabled = busy;
  };
  // The shared copy is saved once per distinct content; later starts reuse its ref.
  const linkedRef = async (preset: Preset): Promise<string> => {
    const key = JSON.stringify(preset);
    const known = linkedRefs.get(key);
    if (known) return known;
    if (!d.saveLinked) throw new Error('Firebase is not configured');
    const ref = await d.saveLinked(preset);
    linkedRefs.set(key, ref);
    return ref;
  };
  const createRoom = async () => {
    if (creating) return;
    const entry = selected;
    setBusy(true);
    status.textContent = 'Creating room…';
    try {
      const ref = entry === linkedEntry ? await linkedRef(entry.preset) : `builtin-${entry.id}`;
      open(roomLink(d.base, d.newId(), ref).url);
      status.textContent = '';
    } catch (error) {
      status.textContent = `Could not start draft: ${error instanceof Error ? error.message : String(error)}`;
    } finally {
      setBusy(false);
    }
  };
  const editCopy = () => {
    if (selected === linkedEntry) {
      if (!editingLinked) {
        editingLinked = true;
        d.onEditCopy(structuredClone(selected.preset));
      }
      showBuilder();
    } else {
      edit(structuredClone(selected.preset));
    }
  };

  const presets = h('div', { role: 'tabpanel', className: 'launcher-grid' },
    h('div', { className: 'launcher-list' },
      recent,
      ...(linkedEntry ? [group({ label: 'Shared preset', presets: [linkedEntry] })] : []),
      ...d.groups.map(group)),
    preview);
  const ai = h('div', { role: 'tabpanel' }, aiPanel(edit));

  d.builder.setAttribute('role', 'tabpanel');
  const t = tabs([['Quick Start', presets], ['Preset builder', d.builder], ['Build with AI', ai, glyph('sparkle')]]);
  showBuilder = () => t.select(1);
  if (d.startInBuilder) showBuilder();
  root.replaceChildren(
    h('h2', { textContent: 'Start a draft' }),
    h('p', { className: 'hint onboarding', textContent: 'Pick a preset, create a room, share the link with the other team.' }),
    t.el,
  );
  choose(selected.id);
  return {
    // Only edits to the shared copy update its card; built-in and AI copies stay independent.
    builderChanged(preset: Preset) {
      if (!editingLinked || !linkedEntry) return;
      linkedEntry.preset = preset;
      inputs.get(linkedEntry.id)?.nextElementSibling?.replaceWith(cardBody(linkedEntry));
      if (selected === linkedEntry) renderPreview();
    },
    builderSaved(preset: Preset, ref: string) {
      if (editingLinked && linkedEntry) linkedRefs.set(JSON.stringify(preset), ref);
    },
  };
}

/** Tab buttons that show one panel at a time; the first tab is selected. */
function tabs(items: [string, HTMLElement, SVGElement?][]): { el: HTMLElement; select: (at: number) => void } {
  const buttons = items.map(([label, , icon]) => h('button', { type: 'button', role: 'tab', className: 'tab' }, ...(icon ? [icon] : []), label));
  const select = (at: number) =>
    items.forEach(([, panel], i) => {
      panel.hidden = i !== at;
      buttons[i].setAttribute('aria-selected', String(i === at));
    });
  buttons.forEach((b, i) => b.addEventListener('click', () => select(i)));
  select(0);
  const el = h('div', { className: 'tabs' }, h('div', { role: 'tablist', className: 'tablist' }, ...buttons), ...items.map(([, panel]) => panel));
  return { el, select };
}