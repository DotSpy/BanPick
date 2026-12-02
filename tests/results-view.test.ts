// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { applyPick, currentTurn } from '../src/draft';
import { drawPickOrder, finishedView } from '../src/results-view';
import { items, makePreset, started, step } from './fixtures';

/** A finished one-map team game with division picks in 1-2-2-1 order. */
function teamGame() {
  const preset = makePreset([step('A', 'pick', 'maps'), step('A', 'pick', 'divisions'), step('B', 'pick', 'divisions', { count: 2 }), step('A', 'pick', 'divisions', { count: 2 }), step('B', 'pick', 'divisions')]);
  preset.pools.divisions = { scope: 'shared', items: items('d1', 'd2', 'd3', 'd4', 'd5', 'd6') };
  const s = started(preset);
  for (const id of ['map-1', 'd1', 'd2', 'd3', 'd4', 'd5', 'd6']) expect(applyPick(s, currentTurn(s)!.team, id, 0, false)).toBeNull();
  const root = document.createElement('div');
  root.append(...finishedView(s, 'A'));
  return root;
}

const labels = (root: HTMLElement, team: 'A' | 'B') => [...root.querySelectorAll(`.match-side.team-${team} li`)].map((li) => li.querySelector('.pick-order')?.textContent);

describe('match pick order labels', () => {
  it('labels every division of a team game with how it was picked', () => {
    const root = teamGame();

    expect([labels(root, 'A'), labels(root, 'B')]).toEqual([['Pick', 'Counterpick', 'Counterpick'], ['Counterpick', 'Counterpick', 'Counterpick']]);
  });
});

describe('random marks in the results', () => {
  it('shows the dice next to a division drawn at random', () => {
    const s = started(makePreset([step('A', 'pick', 'maps'), step('A', 'pick', 'divisions'), step('B', 'pick', 'divisions')]));
    applyPick(s, 'A', 'map-1', 0, false);
    applyPick(s, 'A', 'cav', 0, true, true);
    applyPick(s, 'B', 'gd', 0, false);
    const root = document.createElement('div');
    root.append(...finishedView(s, 'A'));
    const dice = (team: string) => root.querySelectorAll(`.match-side.team-${team} .dice`).length;

    expect([dice('A'), dice('B')]).toEqual([1, 0]);
  });
});

describe('pick order label in the result image', () => {
  /** Records the canvas calls the label makes; text is 6px per character. */
  const fakeCtx = () => {
    const calls: { op: string; args: unknown[]; stroke?: unknown; fill?: unknown }[] = [];
    const ctx = {
      font: '', fillStyle: '', strokeStyle: '', lineWidth: 1, textAlign: 'left', textBaseline: 'middle',
      measureText: (t: string) => ({ width: t.length * 6 }),
      beginPath: () => calls.push({ op: 'beginPath', args: [] }),
      roundRect: (...args: unknown[]) => calls.push({ op: 'roundRect', args }),
      stroke: () => calls.push({ op: 'stroke', args: [], stroke: ctx.strokeStyle }),
      fillText: (...args: unknown[]) => calls.push({ op: 'fillText', args, fill: ctx.fillStyle }),
    };
    return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
  };

  it('outlines the label in its colour around the text, like the page', () => {
    const { ctx, calls } = fakeCtx();

    drawPickOrder(ctx, 'counter', 100, 50, false);

    const box = calls.find((c) => c.op === 'roundRect')!.args;
    const text = calls.find((c) => c.op === 'fillText')!;
    expect([box.slice(0, 4), calls.find((c) => c.op === 'stroke')!.stroke, text.args[0], text.fill]).toEqual([[100, 42, 66 + 8, 16], '#e8b04b', 'COUNTERPICK', '#e8b04b']);
  });

  it('ends the outline at x for Team A, whose text is right-aligned', () => {
    const { ctx, calls } = fakeCtx();

    drawPickOrder(ctx, 'first', 100, 50, true);

    const [x, , w] = calls.find((c) => c.op === 'roundRect')!.args as number[];
    expect(x + w).toBe(100);
  });
});
