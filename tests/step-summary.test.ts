import { describe, expect, it } from 'vitest';
import { stepSummary } from '../src/builder/summary';
import { step } from './fixtures';

describe('step summary', () => {
  it('describes a pause step', () => {
    expect([stepSummary({ action: 'pause' }, 7), stepSummary({ action: 'pause', timer: 30 }, 7)]).toEqual(['#8 · pause · until both ready', '#8 · pause · 30s']);
  });

  it('shows a step\'s own pause setting', () => {
    expect([stepSummary(step('A', 'ban', 'maps', { pause: 'ready' }), 0), stepSummary(step('A', 'ban', 'maps', { pause: 30 }), 0)]).toEqual([
      '#1 · Team A · ban 1 from maps · ready check first',
      '#1 · Team A · ban 1 from maps · 30s pause first',
    ]);
  });
});
