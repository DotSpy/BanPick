// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startWorld } from '../src/gravity-engine';
import type { Block, WorldOptions } from '../src/gravity';

const VIEW = { width: 1000, height: 800 };

function clock() {
  let next: ((t: number) => void) | null = null;
  let id = 0;
  let t = 0;
  const cancelled: number[] = [];
  return {
    frame: (cb: (t: number) => void) => {
      next = cb;
      return ++id;
    },
    cancel: (n: number) => {
      cancelled.push(n);
      if (n === id) next = null;
    },
    tick(n: number) {
      for (let i = 0; i < n && next; i++) {
        const cb = next;
        next = null;
        cb((t += 16));
      }
    },
    get lastId() {
      return id;
    },
    get scheduled() {
      return next !== null;
    },
    cancelled,
  };
}

const block = (x: number, y: number, width: number, height: number): Block => ({ el: document.createElement('div'), rect: { x, y, width, height } });
const offset = (b: Block) => {
  const m = /translate\(([-\d.e]+)px, ([-\d.e]+)px\)/.exec(b.el.style.transform);
  return m ? { x: Number(m[1]), y: Number(m[2]) } : { x: 0, y: 0 };
};
const opts = (mode: WorldOptions['mode']): WorldOptions => ({ mode, reducedMotion: false, viewport: VIEW });

afterEach(() => vi.restoreAllMocks());

describe('gravity engine', () => {
  it('pulls a block down in Gravity', () => {
    const c = clock();
    const b = block(100, 100, 100, 40);
    startWorld([b], opts('gravity'), c.frame, c.cancel);

    c.tick(30);

    expect(offset(b).y).toBeGreaterThan(0);
  });

  it('keeps a falling block inside the viewport', () => {
    const c = clock();
    const b = block(100, 0, 200, 12);
    startWorld([b], opts('gravity'), c.frame, c.cancel);

    c.tick(600);

    const top = b.rect.y + offset(b).y;
    expect([top >= 0, top + 12 <= VIEW.height + 1]).toEqual([true, true]);
  });

  it('Zero-G does not pull a block down', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const c = clock();
    const b = block(100, 100, 100, 40);
    startWorld([b], opts('zero'), c.frame, c.cancel);

    c.tick(60);

    expect(Math.abs(offset(b).y)).toBeLessThanOrEqual(0.5);
  });

  it('stop ends the frame loop', () => {
    const c = clock();
    const world = startWorld([block(100, 100, 100, 40)], opts('gravity'), c.frame, c.cancel);
    c.tick(3);

    world.stop();

    expect([c.cancelled, c.scheduled]).toEqual([[c.lastId], false]);
  });
});
