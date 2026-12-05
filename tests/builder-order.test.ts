// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { orderLane } from '../src/builder/order';
import { newPreset } from '../src/builder/edit';
import type { Preset } from '../src/model';
import { step } from './fixtures';

const withSteps = (steps: Preset['steps']): Preset => ({ ...newPreset(), steps });
const laneClasses = (el: HTMLElement) => [...el.querySelectorAll('.lane')].map((l) => [...l.children].slice(1).map((c) => c.className));
const pauseButton = (el: HTMLElement) => el.querySelector('button.chip.pause') as HTMLButtonElement;

describe('draft order lane', () => {
  it('shows a pause step before the turn it delays, in both lanes', () => {
    const lane = orderLane(withSteps([step('A', 'ban', 'items'), { action: 'pause', timer: 10 }, step('B', 'ban', 'items')]), () => {});

    expect(laneClasses(lane)).toEqual([
      ['chip ban', 'chip pause', 'chip-gap'],
      ['chip-gap', 'chip pause', 'chip ban'],
    ]);
    expect(pauseButton(lane).textContent).toContain('10s');
    expect([...lane.querySelectorAll('.chip.pause')].map((c) => [c.getAttribute('aria-hidden'), (c as HTMLElement).tabIndex])).toEqual([[null, 0], ['true', -1]]);
  });

  it("shows a step's own pause and selects that step", () => {
    const onSelect = vi.fn();
    const lane = orderLane(withSteps([step('A', 'ban', 'items'), step('B', 'ban', 'items', { pause: 'ready' })]), onSelect);

    pauseButton(lane).click();

    expect(pauseButton(lane).textContent).toContain('ready');
    expect(onSelect).toHaveBeenCalledWith(1);
  });

  it('shows a pause step that has no turn after it', () => {
    const onSelect = vi.fn();
    const lane = orderLane(withSteps([step('A', 'ban', 'items'), { action: 'pause', timer: 5 }]), onSelect);

    pauseButton(lane).click();

    expect(laneClasses(lane)).toEqual([['chip ban', 'chip pause'], ['chip-gap', 'chip pause']]);
    expect(onSelect).toHaveBeenCalledWith(1);
  });

  it('shows a preset made only of a pause step', () => {
    const lane = orderLane(withSteps([{ action: 'pause' }]), () => {});

    expect(lane.querySelectorAll('.chip.pause')).toHaveLength(2);
    expect(pauseButton(lane).textContent).toContain('until ready');
  });

  it('selects the pause step itself when the pause came from one', () => {
    const onSelect = vi.fn();
    const lane = orderLane(withSteps([step('A', 'ban', 'items'), { action: 'pause' }, step('B', 'ban', 'items')]), onSelect);

    pauseButton(lane).click();

    expect(onSelect).toHaveBeenCalledWith(1);
  });
});
