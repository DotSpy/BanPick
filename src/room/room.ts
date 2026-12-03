import { commitOf, newSalt } from '../blind';
import {
  applyCommit, applyPick, autoChoice, confirmNext, createState, currentTurn, resumeFromPause, selectRandom, setReady, setSelection,
  type DraftState,
} from '../draft';
import type { Preset, Team, Turn } from '../model';
import { availableList, isAvailable, isRevealed } from '../rules';
import { draftFromDoc, draftToDoc, type DraftDoc } from '../persist/docs';
import { sleep as realSleep, backoffDelay, withRetry } from './backoff';
import { isCaptain, joinCaptain, leaveCaptain, pickSide, renameCaptain, seatOf, SIDES_SETTLED } from '../captains';
import { acceptFlip, awaitingReveal, cancelFlip, chooseSide, FLIP_REVEAL_MS, flipCommit, forfeitFlip, proposeFlip, revealFlip, type Bit, type Flip } from '../flip';

const WRITE_ATTEMPTS = 3;

/** User-facing text for a failed write. Permission errors are not a connection problem, so they say so and keep the error code. */
export function saveFailure(e: unknown): string {
  const code = (e as { code?: string } | null)?.code;
  if (code === 'permission-denied') return 'Could not save your change: the server refused it (permission-denied). Reload the page; if it persists, the database rules may be out of date.';
  const base = 'Could not save your change. Check your connection and try again.';
  return code ? `${base} (${code})` : base;
}

/** Transport port. The Firestore adapter implements it; tests use an in-memory one. */
export interface DraftStore {
  /** Writes `doc` only if the draft does not exist yet. */
  create(id: string, doc: DraftDoc): Promise<void>;
  subscribe(id: string, onDoc: (doc: DraftDoc | null) => void, onError: (e: unknown) => void): () => void;
  /** Reads, applies `change` and writes atomically. Returning null from `change` skips the write. */
  transact(id: string, change: (current: DraftDoc | null) => DraftDoc | null): Promise<void>;
}

export type Role = Team | 'spec';

export interface RoomDeps {
  store: DraftStore;
  roomId: string;
  preset: Preset;
  uid: string;
  now(): number;
  /** Waits between retries; defaults to a real timer. */
  sleep?(ms: number): Promise<void>;
  /** Keeps this browser's secret blind picks until they are revealed; defaults to localStorage. */
  secrets?: Pick<Storage, 'getItem' | 'setItem'>;
}

type Secret = { itemId: string; salt: string };
type FlipSecret = NonNullable<Flip['reveal']> & { commit: string };
type Pending = NonNullable<DraftState['selection']>;

export const memoryStorage = (): Pick<Storage, 'getItem' | 'setItem'> => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
};

const isSecretTurn = (turn: Turn | null | undefined): turn is Turn => !!turn?.blind && turn.action === 'pick';
const pickRandom = (ids: string[]) => ids[Math.floor(Math.random() * ids.length)];
const randomBit = (): Bit => (crypto.getRandomValues(new Uint8Array(1))[0] & 1 ? '1' : '0');
const OUT_OF_DATE = 'The draft moved on; try again';

/** One browser's view of one draft: claims a seat, applies this user's actions and advances overdue timers. */
export class Room {
  state: DraftState | null = null;
  role: Role = 'spec';
  notice: string | null = null;
  /** Set when the stored draft is not a legal outcome of its preset. */
  integrity: string | null = null;
  private listeners = new Set<() => void>();
  private unsubscribe: (() => void) | null = null;
  private ticking = false;
  private disposed = false;
  private retries = 0;
  /** On a secret turn the pending choice stays in this browser; the shared draft would leak it. */
  private secretSelection: (Pending & { turnIndex: number }) | null = null;
  private revealing = new Set<number>();
  private revealingFlip = false;
  private readonly secrets: Pick<Storage, 'getItem' | 'setItem'>;

  constructor(private d: RoomDeps) {
    this.secrets = d.secrets ?? (typeof localStorage === 'undefined' ? memoryStorage() : localStorage);
  }

  /** The acting team's pending choice: from the shared draft, or kept in this browser on a secret turn. */
  get selection(): Pending | null {
    const s = this.state;
    if (!s) return null;
    if (!isSecretTurn(currentTurn(s))) return s.selection ?? null;
    const sel = this.secretSelection;
    return sel && sel.turnIndex === s.turnIndex ? { team: sel.team, itemId: sel.itemId, ...(sel.random ? { random: true } : {}) } : null;
  }

  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Creates the draft if needed, then follows the stored state. */
  async open() {
    const { store, roomId, preset, now } = this.d;
    await store.create(roomId, draftToDoc(createState(roomId, preset, { A: 'Team A', B: 'Team B' }, now()), now()));
    this.follow();
    this.emit();
  }

  dispose() {
    this.disposed = true;
    this.unsubscribe?.();
    this.listeners.clear();
  }

  get uid() {
    return this.d.uid;
  }

  /** True while this browser is one of the lobby's captains, seated or not. */
  get isCaptain() {
    return isCaptain(this.state, this.d.uid);
  }

  joinCaptain(name: string) {
    return this.mutateAndEmit((s) => joinCaptain(s, this.d.uid, name));
  }
  leave() {
    return this.mutateAndEmit((s) => leaveCaptain(s, this.d.uid));
  }
  async pickSide(side: Team) {
    // When both captains click at once the rules refuse the later write; a fresh read finds the first click won, which is no error
    let raced = false;
    const notice = await this.mutate((s) => pickSide(s, this.d.uid, side), () => (raced = true));
    this.notice = raced && notice === SIDES_SETTLED ? null : notice;
    this.emit();
  }
  async act(itemId: string) {
    const record = await this.recorder(itemId, false);
    return this.commit((st, team, now) => record(st, team, now));
  }
  random() {
    const s = this.state;
    const turn = s && currentTurn(s);
    if (s && isSecretTurn(turn) && this.role === turn.team) {
      if (!turn.random) return this.say('Random is not enabled for this step');
      const options = availableList(s, turn);
      return options.length ? this.selectSecret(s, turn, pickRandom(options), true) : this.say('Nothing available');
    }
    return this.seated((st, team) => (isSecretTurn(currentTurn(st)) ? OUT_OF_DATE : selectRandom(st, team)));
  }
  private commit(apply: (s: DraftState, team: Team, now: number) => string | null) {
    return this.seated((s, team, now) => {
      const err = apply(s, team, now);
      if (!err) s.history[s.history.length - 1].by = this.d.uid;
      return err;
    });
  }
  select(itemId: string | null) {
    const s = this.state;
    const turn = s && currentTurn(s);
    if (s && isSecretTurn(turn) && this.role === turn.team) return this.selectSecret(s, turn, itemId, false);
    return this.seated((st, team) => (isSecretTurn(currentTurn(st)) ? OUT_OF_DATE : setSelection(st, team, itemId)));
  }

  private selectSecret(s: DraftState, turn: Turn, itemId: string | null, random: boolean) {
    if (itemId !== null && !isAvailable(s, turn, itemId)) return this.say('Item not available');
    this.secretSelection = itemId === null ? null : { team: turn.team, itemId, turnIndex: s.turnIndex, ...(random ? { random } : {}) };
    return this.say(null);
  }

  /**
   * Builds the change that records `itemId`. The commitment is hashed up front, because the change runs synchronously inside the
   * transaction; it decides there, on the stored state, whether the turn is secret, so a stale local view cannot publish a blind pick.
   * A secret pick is checked against this team's own secret picks, and its item and salt are stored in this browser before the write.
   */
  private async recorder(itemId: string, auto: boolean) {
    const salt = newSalt();
    const commit = await commitOf(itemId, salt);
    return (st: DraftState, team: Team, now: number): string | null => {
      const turn = currentTurn(st);
      if (!isSecretTurn(turn)) return applyPick(st, team, itemId, now, auto, st.selection?.itemId === itemId && !!st.selection.random);
      if (turn.team === team && !isAvailable(this.withSecrets(st, team), turn, itemId)) return 'Item not available';
      this.secrets.setItem(this.secretKey(st.turnIndex), JSON.stringify({ itemId, salt } satisfies Secret));
      const err = applyCommit(st, team, commit, now, auto);
      if (!err) this.secretSelection = null;
      return err;
    };
  }

  private secretKey = (turnIndex: number) => `banpick-blind:${this.d.roomId}:${turnIndex}`;

  private secretFor = (turnIndex: number) => this.readSecret<Secret>(this.secretKey(turnIndex));

  private readSecret<T>(key: string): T | null {
    try {
      return JSON.parse(this.secrets.getItem(key) ?? 'null');
    } catch {
      return null;
    }
  }

  /** Fills in this team's own secret picks, for this browser only: it shows them and keeps the team from repeating one. */
  private withSecrets(s: DraftState, role: Role): DraftState {
    if (role === 'spec') return s;
    return { ...s, history: s.history.map((e) => (e.commit && !e.itemId && e.team === role ? { ...e, itemId: this.secretFor(e.index)?.itemId ?? '' } : e)) };
  }

  /** Publishes this team's secret picks whose reveal point has passed. */
  private publishReveals(s: DraftState, role: Role) {
    if (role === 'spec') return;
    const current = currentTurn(s);
    s.history.forEach((e, position) => {
      if (!e.commit || e.team !== role || this.revealing.has(position) || s.reveals?.some((r) => r.entry === position) || !isRevealed(s, e, current)) return;
      const secret = this.secretFor(e.index);
      if (!secret) return;
      this.revealing.add(position);
      void this.mutate((st) => {
        if (st.reveals?.some((r) => r.entry === position)) return 'Already revealed';
        st.reveals = [...(st.reveals ?? []), { entry: position, itemId: secret.itemId, salt: secret.salt, at: st.turnIndex }];
        return null;
      }).then((refusal) => {
        if (refusal) this.revealing.delete(position);
      });
    });
  }

  /** Shows `notice` (or clears it) without writing anything. */
  private say(notice: string | null) {
    this.notice = notice;
    this.emit();
    return Promise.resolve();
  }
  setReady(ready: boolean) {
    return this.seated((s, team, now) => setReady(s, team, ready, now));
  }
  confirmNext() {
    return this.seated((s, team, now) => confirmNext(s, team, now));
  }
  setName(name: string) {
    return this.mutateAndEmit((s) => renameCaptain(s, this.d.uid, name));
  }
  async proposeFlip() {
    const bit = randomBit();
    const salt = newSalt();
    const commit = await flipCommit(bit, salt);
    this.secrets.setItem(this.flipKey, JSON.stringify({ bit, salt, commit } satisfies FlipSecret));
    return this.mutateAndEmit((s) => proposeFlip(s, this.d.uid, commit));
  }
  cancelFlip() {
    return this.mutateAndEmit((s) => cancelFlip(s, this.d.uid));
  }
  acceptFlip() {
    const bit = randomBit();
    return this.mutateAndEmit((s, now) => acceptFlip(s, this.d.uid, bit, now));
  }
  chooseSide(side: Team) {
    return this.mutateAndEmit((s) => chooseSide(s, this.d.uid, side));
  }

  private get flipKey() {
    return `banpick-flip:${this.d.roomId}`;
  }

  /** The proposer's browser discloses its hidden bit as soon as the other captain has accepted. */
  private async publishFlipReveal(s: DraftState) {
    const f = s.flip;
    const uid = this.d.uid;
    if (this.revealingFlip || !awaitingReveal(f) || f.by !== uid) return;
    const secret = this.readSecret<FlipSecret>(this.flipKey);
    // A secret left over from another flip in this room would only be refused
    if (!secret || secret.commit !== f.commit) return;
    this.revealingFlip = true;
    try {
      await this.mutate((st) => revealFlip(st, uid, secret.bit, secret.salt, secret.commit));
    } finally {
      this.revealingFlip = false;
    }
  }

  /**
   * Call periodically. Once the deadline has passed, any browser may end the pause or commit the auto-pick;
   * the transaction re-checks against the latest state, so concurrent callers cannot double-advance.
   */
  async tick() {
    const s = this.state;
    if (s?.phase === 'lobby') return this.tickFlip(s);
    if (!s || this.ticking || s.phase !== 'drafting' || !s.deadline || s.confirm || this.d.now() < s.deadline) return;
    const turn = currentTurn(s);
    if (isSecretTurn(turn) && !s.pausing) {
      // Only the picker's browser knows its earlier secret picks, so only it can choose a legal item when time runs out
      if (this.role !== turn.team) return;
      const sel = this.selection;
      const itemId = sel && isAvailable(s, turn, sel.itemId) ? sel.itemId : pickRandom(availableList(s, turn));
      if (!itemId) return;
      this.ticking = true;
      try {
        const record = await this.recorder(itemId, true);
        this.say(await this.mutate((st, now) => (st.deadline === null || now < st.deadline ? 'not due' : record(st, turn.team, now))));
      } finally {
        this.ticking = false;
      }
      return;
    }
    this.ticking = true;
    try {
      await this.mutate((st, now) => {
        const turn = currentTurn(st);
        if (!turn || !st.deadline || st.confirm || now < st.deadline) return 'not due';
        if (st.pausing) return resumeFromPause(st, now);
        const id = autoChoice(st);
        // The captain's own selection keeps its own flag; anything else was drawn at random by the timer
        const kept = st.selection?.team === turn.team && st.selection.itemId === id;
        return id ? applyPick(st, turn.team, id, now, true, kept ? !!st.selection!.random : true) : 'nothing to pick';
      });
    } finally {
      this.ticking = false;
    }
  }

  /**
   * The proposer's browser retries a reveal that failed to save; the accepting captain's browser claims the flip once the
   * reveal is overdue. Both are background writes retried every tick, so a refusal (the server clock may lag) stays quiet.
   */
  private async tickFlip(s: DraftState) {
    const f = s.flip;
    const uid = this.d.uid;
    if (this.ticking || !awaitingReveal(f)) return;
    if (f.by === uid) return this.publishFlipReveal(s);
    if (f.acceptedBy !== uid || this.d.now() < f.acceptedAt + FLIP_REVEAL_MS) return;
    this.ticking = true;
    try {
      await this.mutate((st, now) => forfeitFlip(st, uid, now));
    } finally {
      this.ticking = false;
    }
  }

  private seated(change: (s: DraftState, team: Team, now: number) => string | null) {
    return this.mutateAndEmit((s, now) => {
      const team = seatOf(s, this.d.uid);
      return team ? change(s, team, now) : 'You do not hold a seat';
    });
  }

  private async mutateAndEmit(change: (s: DraftState, now: number) => string | null) {
    this.notice = await this.mutate(change);
    this.emit();
  }

  /**
   * Runs `change` on the stored state in a transaction. Returns the refusal, or null when applied.
   * With `onDenied`, a write the rules refuse (as they do one based on a stale read) is reported to it and run once
   * more on fresh state.
   */
  private async mutate(change: (s: DraftState, now: number) => string | null, onDenied?: () => void): Promise<string | null> {
    let refusal: string | null = null;
    try {
      await withRetry(
        () =>
          this.d.store.transact(this.d.roomId, (current) => {
            refusal = null;
            if (!current) {
              refusal = 'Draft not found';
              return null;
            }
            const loaded = draftFromDoc(current);
            if (!loaded.ok) {
              refusal = loaded.error;
              return null;
            }
            const now = this.d.now();
            refusal = change(loaded.value, now);
            return refusal ? null : draftToDoc(loaded.value, now, current.preset);
          }),
        WRITE_ATTEMPTS,
        this.wait,
      );
    } catch (e) {
      if (onDenied && (e as { code?: string } | null)?.code === 'permission-denied') {
        onDenied();
        return this.mutate(change);
      }
      return saveFailure(e);
    }
    return refusal;
  }

  private wait = (ms: number) => (this.d.sleep ?? realSleep)(ms);

  private follow() {
    const { store, roomId } = this.d;
    this.unsubscribe = store.subscribe(roomId, (doc) => this.receive(doc), (e) => this.fail(e));
  }

  private receive(doc: DraftDoc | null) {
    this.retries = 0;
    const loaded = doc ? draftFromDoc(doc) : null;
    if (loaded?.ok) {
      this.role = seatOf(loaded.value, this.d.uid) ?? 'spec';
      this.state = this.withSecrets(loaded.value, this.role);
      this.integrity = null;
      this.publishReveals(loaded.value, this.role);
      void this.publishFlipReveal(loaded.value);
    } else {
      this.integrity = loaded ? loaded.error : 'Draft not found';
    }
    this.emit();
  }

  private fail(e: unknown) {
    this.unsubscribe?.();
    this.integrity = `Connection lost: ${e instanceof Error ? e.message : String(e)}. Reconnecting…`;
    this.emit();
    void this.wait(backoffDelay(this.retries++)).then(() => {
      if (!this.disposed) this.follow();
    });
  }

  private emit() {
    this.listeners.forEach((fn) => fn());
  }
}
