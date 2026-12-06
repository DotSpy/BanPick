import { h } from './dom';
import { glyph, type GlyphName } from './glyph';

export type GravityMode = 'normal' | 'gravity' | 'zero';
export interface Rect { x: number; y: number; width: number; height: number }
export interface Size { width: number; height: number }
export interface Block { el: HTMLElement; rect: Rect }
export interface World { setMode(mode: 'gravity' | 'zero'): void; stop(): void }
export interface WorldOptions { mode: 'gravity' | 'zero'; reducedMotion: boolean; viewport: Size }
export type StartWorld = (blocks: Block[], opts: WorldOptions) => World;

const CANDIDATES = 'h1, h2, h3, p, a, button, input, select, textarea, label, li, img, .seat';
const MAX_BLOCKS = 150;

/** The on-screen pieces of `app` that come loose: outermost first, so no moved block sits inside another one. */
export function pickBlocks(app: HTMLElement, viewport: Size, rectOf: (el: Element) => Rect = (el) => el.getBoundingClientRect()): Block[] {
  const blocks: Block[] = [];
  for (const el of app.querySelectorAll<HTMLElement>(CANDIDATES)) {
    if (blocks.length >= MAX_BLOCKS) break;
    if (blocks.some((b) => b.el.contains(el))) continue;
    const r = rectOf(el);
    const fits = r.width >= 16 && r.height >= 12 && r.width <= viewport.width * 0.9 && r.height <= viewport.height * 0.6;
    // By its centre: a body that starts past a wall's middle is pushed out of the viewport for good
    const cx = r.x + r.width / 2;
    const cy = r.y + r.height / 2;
    const onScreen = cx >= 0 && cx <= viewport.width && cy >= 0 && cy <= viewport.height;
    if (fits && onScreen) blocks.push({ el, rect: { x: r.x, y: r.y, width: r.width, height: r.height } });
  }
  return blocks;
}

export interface GravityOptions { app: HTMLElement; load?: () => Promise<StartWorld>; reducedMotion?: () => boolean; viewport?: () => Size }
export interface Gravity { readonly mode: GravityMode; set(mode: GravityMode): Promise<void> }

/** Turns the page into a physics toy and back. Only `app` moves and goes inert, so the header and Settings stay usable. */
export function gravity({
  app,
  load = () => import('./gravity-engine').then((m) => m.startWorld),
  reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches,
  viewport = () => ({ width: innerWidth, height: innerHeight }),
}: GravityOptions): Gravity {
  const page = document.documentElement;
  let mode: GravityMode = 'normal';
  let world: World | null = null;
  let saved: { el: HTMLElement; transform: string }[] = [];
  let overflow = '';
  // A load that finishes after a newer choice is dropped
  let request = 0;

  const lock = () => {
    overflow = page.style.overflow;
    page.style.overflow = 'hidden';
    app.setAttribute('inert', '');
  };
  const unlock = () => {
    world?.stop();
    world = null;
    for (const s of saved) s.el.style.transform = s.transform;
    saved = [];
    page.style.overflow = overflow;
    app.removeAttribute('inert');
  };

  return {
    get mode() {
      return mode;
    },
    async set(next) {
      const id = ++request;
      const from = mode;
      mode = next;
      if (next === 'normal') {
        if (from !== 'normal') unlock();
        return;
      }
      if (world) return world.setMode(next);
      if (from === 'normal') lock();
      let start: StartWorld;
      try {
        start = await load();
      } catch {
        if (id === request) {
          mode = 'normal';
          unlock();
        }
        return;
      }
      if (id !== request || world) return;
      const blocks = pickBlocks(app, viewport());
      saved = blocks.map((b) => ({ el: b.el, transform: b.el.style.transform }));
      world = start(blocks, { mode: next, reducedMotion: reducedMotion(), viewport: viewport() });
    },
  };
}

const BUTTONS: [GravityMode, string, GlyphName][] = [['normal', 'Normal', 'anchor'], ['gravity', 'Gravity', 'apple'], ['zero', 'Zero-G', 'rocket']];

/** The Settings buttons: anchor (Normal), apple (Gravity), rocket (Zero-G). Not saved, so every page load starts in Normal. */
export function gravityControl(g: Gravity): HTMLElement {
  const render = () => buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(BUTTONS[i][0] === g.mode)));
  const buttons = BUTTONS.map(([m, label, icon]) => h('button', { type: 'button', ariaLabel: label, title: label, onclick: async () => {
    const pending = g.set(m);
    render();
    await pending;
    render();
  } }, glyph(icon)));
  render();
  return h('div', { className: 'gravity-control', role: 'group', ariaLabel: 'Page physics' }, ...buttons);
}
