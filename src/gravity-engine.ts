import { Bodies, Body, Composite, Engine } from 'matter-js';
import type { Block, World, WorldOptions } from './gravity';

const WALL = 200;
const MAX_STEP_MS = 1000 / 30;

/** One body per block inside the viewport's walls; each frame moves every block to its body with a CSS transform. */
export function startWorld(
  blocks: Block[],
  { mode, reducedMotion, viewport }: WorldOptions,
  frame: (cb: (t: number) => void) => number = requestAnimationFrame,
  cancel: (id: number) => void = cancelAnimationFrame,
): World {
  const engine = Engine.create();
  const { width, height } = viewport;
  const walls = [
    Bodies.rectangle(width / 2, height + WALL / 2, width + 2 * WALL, WALL, { isStatic: true }),
    Bodies.rectangle(width / 2, -WALL / 2, width + 2 * WALL, WALL, { isStatic: true }),
    Bodies.rectangle(-WALL / 2, height / 2, WALL, height + 2 * WALL, { isStatic: true }),
    Bodies.rectangle(width + WALL / 2, height / 2, WALL, height + 2 * WALL, { isStatic: true }),
  ];
  const bodies = blocks.map(({ rect }) =>
    Bodies.rectangle(rect.x + rect.width / 2, rect.y + rect.height / 2, rect.width, rect.height, { restitution: reducedMotion ? 0 : 0.4, friction: 0.3 }));
  Composite.add(engine.world, [...walls, ...bodies]);

  const push = reducedMotion ? 0.5 : 3;
  const setMode = (next: WorldOptions['mode']) => {
    engine.gravity.y = next === 'gravity' ? 1 : 0;
    if (next === 'zero') {
      for (const b of bodies) {
        Body.setVelocity(b, { x: (Math.random() - 0.5) * 2 * push, y: (Math.random() - 0.5) * 2 * push });
        Body.setAngularVelocity(b, (Math.random() - 0.5) * 0.04);
      }
    }
  };
  setMode(mode);

  let last: number | null = null;
  let pending = 0;
  let running = true;
  const step = (t: number) => {
    if (!running) return;
    Engine.update(engine, last === null ? 1000 / 60 : Math.min(t - last, MAX_STEP_MS));
    last = t;
    blocks.forEach(({ el, rect }, i) => {
      const { position, angle } = bodies[i];
      el.style.transform = `translate(${position.x - rect.x - rect.width / 2}px, ${position.y - rect.y - rect.height / 2}px) rotate(${angle}rad)`;
    });
    pending = frame(step);
  };
  pending = frame(step);

  return {
    setMode,
    stop() {
      running = false;
      cancel(pending);
      Composite.clear(engine.world, false);
      Engine.clear(engine);
    },
  };
}
