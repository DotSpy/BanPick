// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { gravity, gravityControl, pickBlocks, type Block, type Rect, type StartWorld, type WorldOptions } from '../src/gravity';

const VIEW = { width: 1000, height: 800 };
const rect = (x: number, y: number, width: number, height: number): Rect => ({ x, y, width, height });
const flush = () => new Promise((r) => setTimeout(r, 0));

function fakeEngine() {
  const calls = { starts: [] as { blocks: Block[]; opts: WorldOptions }[], modes: [] as string[], stops: 0 };
  const start: StartWorld = (blocks, opts) => {
    calls.starts.push({ blocks, opts });
    for (const b of blocks) b.el.style.transform = 'translate(5px, 5px)';
    return { setMode: (m) => void calls.modes.push(m), stop: () => { calls.stops++; } };
  };
  return { calls, load: async () => start };
}

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

/** An app with two buttons that the default rect lookup reports as ordinary on-screen blocks. */
function appWith(...kids: HTMLElement[]) {
  const app = document.createElement('div');
  app.append(...kids);
  document.body.replaceChildren(app);
  return app;
}
const button = (text = 'x') => Object.assign(document.createElement('button'), { textContent: text });
const sized = (el: Element) => (el.getBoundingClientRect = () => ({ x: 10, y: 10, width: 100, height: 40, top: 10, left: 10, right: 110, bottom: 50, toJSON() {} }) as DOMRect);

describe('pickBlocks', () => {
  it('skips blocks inside a kept block', () => {
    const seat = document.createElement('div');
    seat.className = 'seat';
    seat.append(button());
    const app = appWith(seat);

    expect(pickBlocks(app, VIEW, () => rect(0, 0, 200, 100)).map((b) => b.el)).toEqual([seat]);
  });

  it('skips tiny, huge and off-screen elements', () => {
    const els = [button('tiny'), button('wide'), button('tall'), button('away'), button('ok')];
    const rects: Record<string, Rect> = { tiny: rect(0, 0, 10, 10), wide: rect(0, 0, 950, 100), tall: rect(0, 0, 100, 600), away: rect(2000, 0, 100, 40), ok: rect(0, 0, 100, 40) };
    const app = appWith(...els);

    expect(pickBlocks(app, VIEW, (el) => rects[el.textContent!]).map((b) => b.el.textContent)).toEqual(['ok']);
  });

  it('skips a block whose centre is off screen, so it never starts inside a wall', () => {
    const els = [button('below'), button('above'), button('ok')];
    const rects: Record<string, Rect> = { below: rect(0, 760, 100, 300), above: rect(0, -250, 100, 300), ok: rect(0, 700, 100, 150) };
    const app = appWith(...els);

    expect(pickBlocks(app, VIEW, (el) => rects[el.textContent!]).map((b) => b.el.textContent)).toEqual(['ok']);
  });

  it('stops at 150 blocks', () => {
    const app = appWith(...Array.from({ length: 200 }, () => button()));

    expect(pickBlocks(app, VIEW, () => rect(0, 0, 100, 40))).toHaveLength(150);
  });
});

describe('gravity mode', () => {
  let app: HTMLElement;
  beforeEach(() => {
    app = appWith(button('a'), button('b'));
    app.querySelectorAll('button').forEach(sized);
    document.documentElement.style.overflow = 'auto';
  });
  const setup = (extra: Partial<Parameters<typeof gravity>[0]> = {}) => {
    const engine = fakeEngine();
    const g = gravity({ app, load: engine.load, reducedMotion: () => false, viewport: () => VIEW, ...extra });
    return { g, calls: engine.calls };
  };

  it('starts a world with the chosen mode', async () => {
    const { g, calls } = setup();

    await g.set('gravity');

    expect([calls.starts.length, calls.starts[0].opts.mode, calls.starts[0].opts.viewport, app.hasAttribute('inert'), document.documentElement.style.overflow, g.mode])
      .toEqual([1, 'gravity', VIEW, true, 'hidden', 'gravity']);
  });

  it('switches between Gravity and Zero-G without restarting', async () => {
    const { g, calls } = setup();

    await g.set('gravity');
    await g.set('zero');

    expect([calls.starts.length, calls.modes, g.mode]).toEqual([1, ['zero'], 'zero']);
  });

  it('Normal stops the world and restores the page', async () => {
    const { g, calls } = setup();

    await g.set('gravity');
    await g.set('normal');

    expect([calls.stops, app.hasAttribute('inert'), document.documentElement.style.overflow, [...app.querySelectorAll('button')].map((b) => b.style.transform)])
      .toEqual([1, false, 'auto', ['', '']]);
  });

  it("restores a block's own inline transform", async () => {
    const own = app.querySelector('button')!;
    own.style.transform = 'scale(2)';
    const { g } = setup();

    await g.set('gravity');
    await g.set('normal');

    expect(own.style.transform).toBe('scale(2)');
  });

  it('a later choice wins over a pending load', async () => {
    const engine = fakeEngine();
    const pending = deferred<StartWorld>();
    const { g } = setup({ load: () => pending.promise });

    const first = g.set('gravity');
    await g.set('normal');
    pending.resolve(await engine.load());
    await first;

    expect([engine.calls.starts.length, app.hasAttribute('inert'), g.mode]).toEqual([0, false, 'normal']);
  });

  it('starts only the latest mode when Zero-G is picked while Gravity is loading', async () => {
    const engine = fakeEngine();
    const pending = deferred<StartWorld>();
    const { g } = setup({ load: () => pending.promise });

    const first = g.set('gravity');
    const second = g.set('zero');
    pending.resolve(await engine.load());
    await Promise.all([first, second]);

    expect([engine.calls.starts.map((s) => s.opts.mode), app.hasAttribute('inert'), g.mode]).toEqual([['zero'], true, 'zero']);
  });

  it('falls back to Normal when the engine fails to load', async () => {
    const { g } = setup({ load: () => Promise.reject(new Error('offline')) });

    await g.set('gravity');

    expect([g.mode, app.hasAttribute('inert'), document.documentElement.style.overflow]).toEqual(['normal', false, 'auto']);
  });

  it('passes reduced motion to the world', async () => {
    const { g, calls } = setup({ reducedMotion: () => true });

    await g.set('zero');

    expect(calls.starts[0].opts.reducedMotion).toBe(true);
  });

  it('survives the app content being replaced', async () => {
    const { g } = setup();

    await g.set('gravity');
    app.replaceChildren(button('new'));
    await g.set('normal');

    expect(app.hasAttribute('inert')).toBe(false);
  });
});

describe('gravityControl', () => {
  const pressed = (el: HTMLElement) => [...el.querySelectorAll('button')].map((b) => b.getAttribute('aria-pressed'));

  it('shows anchor, apple and rocket buttons named Normal, Gravity and Zero-G', () => {
    const el = gravityControl(gravity({ app: appWith(), load: fakeEngine().load }));
    const buttons = [...el.querySelectorAll('button')];

    expect([
      el.getAttribute('role'),
      el.getAttribute('aria-label'),
      buttons.map((b) => b.getAttribute('aria-label')),
      buttons.every((b) => b.title === b.getAttribute('aria-label')),
      buttons.map((b) => b.querySelectorAll('svg.glyph').length),
      buttons.map((b) => b.textContent),
      pressed(el),
    ]).toEqual(['group', 'Page physics', ['Normal', 'Gravity', 'Zero-G'], true, [1, 1, 1], ['', '', ''], ['true', 'false', 'false']]);
  });

  it('presses the mode the controller ends in', async () => {
    const el = gravityControl(gravity({ app: appWith(), load: () => Promise.reject(new Error('offline')), reducedMotion: () => false, viewport: () => VIEW }));

    el.querySelectorAll('button')[1].click();
    await flush();

    expect(pressed(el)).toEqual(['true', 'false', 'false']);
  });
});
