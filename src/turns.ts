import { isPause, type Preset, type Step, type Turn } from './model';

/**
 * Expands preset steps into single-action turns (a step with count n becomes n turns). A pause step adds no turn:
 * its pause goes on the first turn of the next step, replacing that step's own pause.
 */
export function expandSteps(steps: Step[]): Turn[] {
  let pending: { pause: NonNullable<Turn['pause']>; pauseStep: number } | undefined;
  return steps
    .flatMap((s, step) => {
      if (isPause(s)) {
        pending = { pause: s.timer ?? 'ready', pauseStep: step };
        return [];
      }
      const target = s.action === 'choose' ? s.tag! : s.pool!;
      const first = pending ?? { pause: s.pause };
      pending = undefined;
      return Array.from({ length: s.count }, (_, n): Omit<Turn, 'index'> => ({ team: s.team, action: s.action, target, timer: s.timer ?? 0, ...(n === 0 ? first : { pause: s.pause }), restrict: s.restrict, blind: s.blind, reveal: s.reveal, random: s.random, step }));
    })
    .map((t, index) => ({ ...t, index }));
}

const cache = new WeakMap<Preset, Turn[]>();

export function turnsOf(preset: Preset): Turn[] {
  let t = cache.get(preset);
  if (!t) cache.set(preset, (t = expandSteps(preset.steps)));
  return t;
}
