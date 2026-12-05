import { h } from './dom';
import { itemIcon } from './icon';
import type { Entry, Preset, Reveal, Team } from './model';
import { choiceOf, visibleHistory } from './rules';
import { turnsOf } from './turns';

/** What the timeline needs to know about a running draft. */
export interface TimelineState {
  phase: 'lobby' | 'drafting' | 'done';
  turnIndex: number;
  history: Entry[];
  reveals?: Reveal[];
  teams: Record<Team, { name: string }>;
  pausing?: boolean;
  confirm?: Record<Team, boolean> | null;
}

const LABEL = { ban: 'BAN', pick: 'PICK', choose: 'CHOOSE' } as const;

/**
 * Every turn of the preset in order. With a state, turns are marked done, skipped, current or upcoming and show
 * who acted and what was chosen; hidden blind picks show as "hidden". Without a state it is a plain preview.
 */
export function timeline(preset: Preset, state?: TimelineState, viewer: Team | null = null): HTMLElement {
  const turns = turnsOf(preset);
  const current = !state ? -1 : state.phase === 'drafting' ? state.turnIndex : state.phase === 'done' ? turns.length : -1;
  const turn = state && state.phase === 'drafting' ? turns[state.turnIndex] ?? null : null;
  const entries = state ? visibleHistory({ preset, history: state.history, reveals: state.reveals }, turn, viewer) : [];
  const chips = turns.flatMap((t, i) => {
    const entry = entries.find((e) => e.index === i);
    const status = i === current ? 'current' : i < current ? (entry ? 'done' : 'skipped') : 'upcoming';
    // Mirrors goto in draft.ts: with pauses between steps, a move is followed by a ready check unless the next turn has its own pause
    const pause = t.pause ?? (preset.pauses.between && i > 0 ? 'ready' : undefined);
    const ready = pause === 'ready';
    const active = !!state && status === 'current' && (ready ? !!state.confirm : !!state.pausing);
    // While its pause runs the turn has not started, so the pause is the one current step
    const chipStatus = active ? 'upcoming' : status;
    const who = state ? state.teams[t.team].name : `Team ${t.team}`;
    const { item, size } = entry?.itemId ? choiceOf(preset, t, entry.itemId) : { item: undefined, size: 'medium' as const };
    const result = !entry ? t.target : entry.itemId ? item?.name ?? entry.itemId : entry.random ? 'Random pick confirmed' : state?.phase === 'done' ? 'not revealed' : 'hidden';
    const label = `${i + 1}. ${who} ${t.action} ${t.target}${entry ? `: ${result}` : status === 'skipped' ? ' (skipped: nothing available)' : ''}${t.timer ? ` · ${t.timer}s` : ''}`;
    // A finished turn shows only its outcome; rules and timers belong to current and upcoming chips.
    const meta = entry ? (entry.random ? '\u{1F3B2}' : !entry.itemId ? 'blind' : '') : [t.timer ? `${t.timer}s` : '', t.blind ? 'blind' : '', t.restrict ? `restricted by ${preset.tagging.tag}` : ''].filter(Boolean).join(' \u00b7 ');
    const head = h('span', { className: 'tl-head' }, h('b', { textContent: t.team }), h('i', { textContent: LABEL[t.action] }));
    head.dataset.step = String(i + 1);
    const chip = h('li', { className: `tl team-${t.team} ${t.action} ${chipStatus}`, title: label, ...(chipStatus === 'current' ? { ariaCurrent: 'step' } : {}) },
      head,
      entry?.itemId ? itemIcon(item, '', size) : entry?.random ? h('span', { className: 'dice', ariaHidden: 'true', textContent: '\u{1F3B2}' }) : '',
      h('span', { className: 'tl-body', textContent: entry?.random && !entry.itemId ? 'Random' : result }),
      meta ? h('span', { className: 'tl-meta', textContent: meta }) : '',
    );
    if (pause === undefined) return [chip];
    // A pause between steps runs only after a move, so one reached before any move never happened
    const neverRan = t.pause === undefined && i <= current && !state?.history.some((e) => e.index < i);
    const pauseStatus = status === 'skipped' || neverRan ? 'skipped' : active ? 'current' : i <= current ? 'done' : 'upcoming';
    const text = ready ? 'Pause \u00b7 both confirm' : `Pause ${pause}s`;
    const pauseChip = h('li', { className: `tl pause ${pauseStatus}`, title: `${text} before turn ${i + 1}`, ...(active ? { ariaCurrent: 'step' } : {}) },
      h('span', { className: 'tl-head' }, h('i', { textContent: 'PAUSE' })),
      h('span', { className: 'tl-body', textContent: text }));
    pauseChip.dataset.short = ready ? 'ready' : `${pause}s`;
    return [pauseChip, chip];
  });
  return h('ol', { className: 'timeline', ariaLabel: 'Pick and ban order' }, ...chips);
}
