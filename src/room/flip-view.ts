import { btn, h } from '../dom';
import { FLIP_REVEAL_MS, flipNames, flipWinner } from '../flip';
import type { Team } from '../model';
import type { RoomPort } from './view';

/**
 * The lobby's coin flip panel. The coin sits in its own slot that is only rebuilt for a new result, because re-inserting it
 * on every live update would restart the spin.
 */
export function flipPanel(room: RoomPort, now: () => number) {
  const coinSlot = h('div', { className: 'coin-slot' });
  const body = h('div', { className: 'flip-body' });
  const el = h('div', { className: 'flip', hidden: true }, coinSlot, body);
  let coinKey: string | null = null;
  /** Commit of a flip this view saw before its result, so the result arriving here is worth a spin. */
  let watched: string | null = null;
  let counting = false;

  function sync() {
    const s = room.state;
    const f = s?.phase === 'lobby' ? s.flip : null;
    const viewer = room.role === 'spec' ? null : room.role;
    counting = false;
    if (!s || s.phase !== 'lobby' || (!f && (!viewer || !s.teams.A.owner || !s.teams.B.owner))) {
      el.hidden = true;
      return;
    }
    el.hidden = false;
    if (!f) {
      setCoin(null);
      body.replaceChildren(btn('Propose coin flip', () => void room.proposeFlip(), { className: 'secondary' }));
      return;
    }
    const names = flipNames(s);
    const winner = flipWinner(f);
    if (!winner) watched = f.commit;
    if (!f.accept) {
      setCoin(null);
      body.replaceChildren(...(viewer === f.by
        ? [line(`Waiting for ${names.accepter} to accept the coin flip`), btn('Cancel', () => void room.cancelFlip(), { className: 'secondary' })]
        : viewer
          ? [line(`${names.proposer} proposes a coin flip for sides`), btn('Accept', () => void room.acceptFlip()), btn('Decline', () => void room.cancelFlip(), { className: 'secondary' })]
          : [line(`${names.proposer} proposed a coin flip`)]));
      return;
    }
    if (!winner) {
      counting = true;
      setCoin(null);
      const left = Math.max(0, Math.ceil((f.acceptedAt! + FLIP_REVEAL_MS - now()) / 1000));
      body.replaceChildren(line(`Waiting for ${names.proposer}'s coin… ${left}s · if it doesn't arrive, ${names.accepter} wins the flip`));
      return;
    }
    if (f.forfeit) setCoin(null);
    else setCoin(f.commit, names.proposer, names.accepter, winner === f.by, watched === f.commit);
    const result = f.forfeit ? `${names.proposer}'s coin didn't arrive · ${names.accepter} wins the flip` : `\u{1FA99} ${names.winner} won the flip`;
    const choice = f.side
      ? []
      : viewer === winner
        ? (['A', 'B'] as Team[]).map((t) => btn(`Play as Team ${t}`, () => void room.chooseSide(t), { className: `team-${t}` }))
        : [line(`${names.winner} is choosing a side…`)];
    body.replaceChildren(line(`${result}${f.side ? ` · chose Team ${f.side}` : ''}`, 'flip-result'), ...choice);
  }

  function setCoin(key: string | null, front = '', back = '', landsFront = true, spin = false) {
    if (key === coinKey) return;
    coinKey = key;
    coinSlot.replaceChildren(...(key
      ? [h('div', { className: `coin ${landsFront ? 'land-front' : 'land-back'}${spin ? ' spin' : ''}`, ariaHidden: 'true' },
          h('span', { className: 'coin-face front', textContent: front }),
          h('span', { className: 'coin-face back', textContent: back }))]
      : []));
  }

  return { el, sync, counting: () => counting };
}

const line = (text: string, className = 'hint') => h('p', { className, role: 'status', textContent: text });
