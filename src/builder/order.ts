import { h } from '../dom';
import { isPause, type Preset, type Team, type Turn } from '../model';
import { turnsOf } from '../turns';

const TEAMS: Team[] = ['A', 'B'];

/**
 * The draft order as a horizontal timeline with one lane per team. Every turn is a chip in its team's lane;
 * the other lane gets a gap, so turns line up in time. A pause shows in both lanes before the turn it delays.
 * Clicking a chip reports the step it came from.
 */
export function orderLane(preset: Preset, onSelect: (step: number) => void, onHover: (step: number | null) => void = () => {}): HTMLElement {
  const turns = turnsOf(preset);
  const tail = preset.steps.at(-1);
  // A pause step with no turn after it never reaches a turn's pause, so it is drawn on its own at the end
  const trailing = tail && isPause(tail) ? tail : null;
  if (!turns.length && !trailing) return h('p', { className: 'hint', textContent: 'Add steps to see the order.' });
  const events = (step: number) => ({ onclick: () => onSelect(step), onmouseenter: () => onHover(step), onmouseleave: () => onHover(null), onfocus: () => onHover(step), onblur: () => onHover(null) });
  const pauseChip = (pause: NonNullable<Turn['pause']>, step: number, where: string, team: Team) => {
    const text = pause === 'ready' ? 'until ready' : `${pause}s`;
    const label = `Pause ${pause === 'ready' ? 'until both captains are ready' : text} ${where}, step ${step + 1}`;
    // The B lane repeats the pause only to keep the lanes aligned
    const copy = team === 'B' ? { ariaHidden: 'true', tabIndex: -1 } : {};
    return h('button', { type: 'button', className: 'chip pause', title: label, ariaLabel: label, ...copy, ...events(step) },
      h('i', { textContent: 'PAUSE' }),
      h('small', { className: 'chip-pool', textContent: text }));
  };
  const lane = (team: Team) =>
    h('div', { className: 'lane' },
      h('span', { className: 'lane-label', textContent: `Team ${team}` }),
      ...turns.flatMap((t, i) => [
        t.pause === undefined ? '' : pauseChip(t.pause, t.pauseStep ?? t.step, `before turn ${i + 1}`, team),
        t.team !== team
          ? h('span', { className: 'chip-gap' })
          : h('button', { type: 'button', className: `chip ${t.action}`, title: `${i + 1}. Team ${t.team} ${t.action} ${t.target}`, ariaLabel: `Turn ${i + 1}: Team ${t.team} ${t.action} ${t.target}, step ${t.step + 1}`, ...events(t.step) },
              h('b', { textContent: String(i + 1) }),
              h('i', { textContent: t.action.toUpperCase() }),
              h('small', { className: 'chip-pool', textContent: t.target })),
      ]),
      trailing ? pauseChip(trailing.timer ?? 'ready', preset.steps.length - 1, 'at the end', team) : '',
    );
  return h('div', { className: 'order', role: 'group', ariaLabel: 'Pick and ban order' }, ...TEAMS.map(lane));
}
