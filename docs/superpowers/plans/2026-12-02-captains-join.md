# Captains Join First Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Captains join a lobby by name without a side, then settle sides by hand (first click wins) or by the coin flip; seats A/B are assigned only then.

**Architecture:** A captain list (`captains: string[]` of uids) becomes a top-level, rules-visible draft field; names live in the state blob (`captainNames`). New pure functions in `src/captains.ts` join, leave and seat captains; `src/flip.ts` switches from seats to uids and seats both captains through the same helper. `firestore.rules` gains captain branches and re-keys the flip branches by uid; the old seat-claim branches stay for drafts stored without `captains`.

**Tech Stack:** TypeScript, Vitest (+ happy-dom), Firestore rules with `@firebase/rules-unit-testing`, plain CSS.

**Spec:** `docs/superpowers/specs/2026-12-02-captains-join-design.md` (builds on `2026-12-02-coin-flip-design.md`)

## Global Constraints

- At most 2 captains; a name (trimmed, ≤ 30 chars, existing `cleanName` rule) is required to join as captain.
- "Sides settled" = both `teams.A.owner` and `teams.B.owner` set. Exactly one owner set = a captain left after settling; the next captain to join is seated in the free seat in the same write.
- Watchers never become captains implicitly.
- Hand pick: allowed only with 2 captains, both owners null, and no pending flip (`flip` null or `flip.side` set).
- Coin flip: proposable by a captain while 2 captains are in and `flip` is null, until the draft starts; proposing clears both Ready flags. `Flip.by` and `Flip.acceptedBy` are uids. Winner: forfeit → `acceptedBy`; `reveal.bit === accept` → `by`; else `acceptedBy`.
- The flip winner cannot leave while the flip has a result and no `side`. Closing the tab changes nothing.
- An accepted flip is never cleared; an unaccepted one is cleared when a captain leaves.
- Drafts stored without `captains`: captains derive from non-null owners (loader and rules alike), and the legacy seat claim/release rule branches apply to them only.
- Copy: `Join as captain`, `Watch`, `2 captains joined`, `I'll play Team A` / `I'll play Team B`, `🪙 Flip a coin`, `🪙 Ask for a coin flip`, `Captains are settling sides`, `Waiting for {winner} to choose a side`, `Sides picked: {A name} is Team A, {B name} is Team B`.

## Review Focus

- A watcher's browser writes itself into a free seat via the legacy claim branch on a new-style draft → must be denied (Task 3 test "refuses a legacy seat claim on a draft with captains").
- The loser leaves after acceptance and a newcomer joins as captain → the newcomer cannot accept, forfeit or choose (Task 3 tests on `acceptedBy` / winner uid; Task 1 test).
- A captain who already hand-picked tries a second hand pick to swap → denied while owners are set (Task 1 + Task 3).
- Old seated lobby (no `captains` field) loaded by the new client → shows as settled with both captains, Ready works (Task 2 + Task 4 test).
- The winner closes the tab and reopens the link → still the winner, side buttons shown (Task 4 test "winner reconnects and chooses").

---

### Task 1: Captain model and uid-based flip

**Files:**
- Create: `src/captains.ts`
- Modify: `src/flip.ts`, `src/draft.ts` (state fields), `src/room/claim.ts` (drop `decideClaim`; keep `freeSeat`, `renameSeat`, `cleanName` exported)
- Test: create `tests/captains.test.ts`; rewrite `tests/flip.test.ts` for uids; remove the `seat claiming` describe from `tests/room.test.ts`

**Interfaces:**
- Produces:
  - `DraftState.captains?: string[]`, `DraftState.captainNames?: Record<string, string>`
  - `export const captainsOf = (s: DraftState): string[]` — `s.captains` or the non-null owners (legacy drafts)
  - `export const sidesSettled = (s: DraftState) => !!(s.teams.A.owner && s.teams.B.owner)`
  - `export function joinCaptain(s: DraftState, uid: string, name: string): string | null`
  - `export function leaveCaptain(s: DraftState, uid: string): string | null`
  - `export function pickSide(s: DraftState, uid: string, side: Team): string | null`
  - `export function seatCaptains(s: DraftState, uid: string, side: Team): void` — `uid` to `side`, the other captain (if any) to the other seat; fills `name`/`captain` from `captainNames`, `connected: true`, `ready: false`; a seat with no captain is freed.
  - `export function renameCaptain(s: DraftState, uid: string, name: string): string | null` — updates `captainNames` and the seat name if seated.
  - `src/flip.ts`: `Flip.by: string`, new `Flip.acceptedBy?: string`; `proposeFlip(s, uid, commit)`, `cancelFlip(s)`, `acceptFlip(s, uid, bit, now)`, `revealFlip(s, uid, bit, salt, commit)`, `forfeitFlip(s, uid, now)`, `flipWinner(f): string | null`, `chooseSide(s, uid, side)` (calls `seatCaptains`), `flipNames(s)` reads `captainNames` (no swap logic). `flipPending`, `awaitingReveal`, `FLIP_REVEAL_MS`, `flipCommit` unchanged.

- [ ] **Step 1: Write failing tests** in `tests/captains.test.ts` (lobby fixture, uids `ua`, `ub`, `uc`):
  - `requires a name`: `joinCaptain(s,'ua','  ')` → refusal.
  - `takes at most two captains`: ua, ub join → null; uc → refusal; ua again → refusal; `s.captains` equals `['ua','ub']`.
  - `hand pick seats both`: `pickSide(s,'ub','A')` → `teams.A.owner==='ub'`, `teams.B.owner==='ua'`, names from `captainNames`; second `pickSide(s,'ua','A')` → refusal.
  - `no hand pick during a pending flip`: after `proposeFlip` → `pickSide` refusal.
  - `flip after a hand pick overrides it`: pick, then propose/accept/reveal, winner `chooseSide` → owners match the winner's choice.
  - `leaving before settling` removes the captain and clears an unaccepted flip; `leaving after settling` frees only their seat; then `joinCaptain(s,'uc','Cy')` seats uc in the free seat.
  - `winner cannot leave before choosing`: refusal from `leaveCaptain` for the winner while `side` unset; the loser can leave.
  - `legacy draft`: owners set, no `captains` → `captainsOf` returns both, `sidesSettled` true.
  - In `tests/flip.test.ts`, re-key existing cases to uids and add `a captain who joined later cannot claim the forfeit`: ub accepts, ub leaves, uc joins → `forfeitFlip(s,'uc', acceptedAt + 15_000)` refusal; and `the forfeit winner is the accepter`: `flipWinner({ ...f, forfeit: true }) === f.acceptedBy`.
- [ ] **Step 2: Run** `npx vitest run tests/captains.test.ts tests/flip.test.ts` — expected FAIL.
- [ ] **Step 3: Implement** `src/captains.ts` and the `src/flip.ts` changes; remove `decideClaim`.
- [ ] **Step 4: Run** `npx vitest run tests/captains.test.ts tests/flip.test.ts` — expected PASS (other suites may fail until Task 4; note it).
- [ ] **Step 5: Commit** `feat(captains): join, leave and settle sides`.

### Task 2: Persist captains

**Files:** Modify `src/persist/docs.ts`; Test `tests/persist.test.ts`

**Interfaces:**
- Consumes: Task 1 fields.
- Produces: `DraftDoc.captains?: string[]` — written when `s.captains` is defined; stripped from the state blob on load like `flip`; on load `captains = doc.captains ?? (non-null owners)`. `captainNames` stays in the blob.

- [ ] **Step 1: Failing tests**: round-trip of `captains` as a top-level field, absent from `JSON.parse(doc.state)`; a doc without `captains` and owners `ua`/`ub` loads with `captains: ['ua','ub']`; a `captains` written into the blob is ignored.
- [ ] **Step 2: Run** `npx vitest run tests/persist.test.ts` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(captains): persist captains as a rules-visible field`.

### Task 3: Rules

**Files:** Modify `firestore.rules`; Test `rules-tests/firestore.rules.test.ts`, `rules-tests/adapters.test.ts`

**Interfaces:**
- Helpers: `captains()` = `resource.data.get('captains', [resource.data.ownerA, resource.data.ownerB].removeAll([null]))`; `isCaptain()`; `legacy()` = `!('captains' in resource.data)`; `flipWinner(f)` returns a uid per Global Constraints; `otherCaptain(uid)` = the captain that is not `uid`, or null.
- Branches (all lobby → lobby):
  - **join:** new `captains == captains() + [auth.uid]`, caller not in `captains()`, size ≤ 2; owners unchanged, or (exactly one owner null before) the caller fills it; changed ⊆ `captains, ownerA, ownerB, state, updatedAt`.
  - **leave:** new `captains == captains().removeAll([auth.uid])`, caller was in it; caller's owner → null, other unchanged; `flip` unchanged or (no `accept` and → null); denied if `flipWinner(flip) == auth.uid` and no `side`.
  - **hand pick:** `isCaptain()`, `captains().size() == 2`, both owners null before, `{ownerA, ownerB}` after equals the two captains; flip null or has `side`; changed ⊆ `ownerA, ownerB, state, updatedAt`.
  - **flip steps:** as now, with `ownerOf(...) == auth.uid` replaced by: propose `n.by == auth.uid && isCaptain() && captains().size() == 2`; accept `isCaptain() && auth.uid != o.by && n.acceptedBy == auth.uid` (keys gain `acceptedBy`); reveal `o.by == auth.uid`; forfeit `o.acceptedBy == auth.uid`.
  - **flip side:** caller == `flipWinner(o)`; new owner of `side` == caller; new other owner == `otherCaptain(caller)` (null if the loser left).
  - **legacy seat claim/release:** add `legacy()` to both.
  - **generic seat-owner branch:** allow `isSeat() || isCaptain()` while in the lobby (renames); starting (`lobby → drafting`) additionally requires both owners non-null (keep `flipSettled`).
  - **create:** `captains` absent or empty.

- [ ] **Step 1: Failing tests**: new `describe('rules: drafts, captains')` — join ok; join with a 3rd uid denied; joining twice denied; leave ok; removing another captain denied; join after settle must take the free seat (allowed) and joining without seating then denied; hand pick ok; hand pick taking both seats for one uid denied; hand pick during a pending flip denied; legacy seat claim on a draft with `captains` denied; legacy claim on a draft without `captains` still allowed; winner leave before choosing denied; start with an owner null denied. Re-key the `rules: drafts, coin flip` describe to uids with `captains: ['ua','ub']` and owners null; add: accept writing another uid as `acceptedBy` denied; forfeit by a newly joined captain denied; side choice seats the other captain (not some third uid).
- [ ] **Step 2: Run** `FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npx vitest run --config vitest.rules.config.ts` (or `npm run test:rules` when port 8080 is free) — new tests FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — all PASS.
- [ ] **Step 5: Commit** `feat(captains): enforce captains and uid flip in rules`.

### Task 4: Room

**Files:** Modify `src/room/room.ts`, `src/room/view.ts` (`RoomPort` only), `src/main.ts` if `open` changes; Create test helper in `tests/fixtures.ts`; migrate tests using `open('A'|'B')`, `claim`, `release`: `tests/room*.test.ts`, `tests/banned-items.test.ts`, `tests/few-options.test.ts`, `tests/picked-items.test.ts`, `tests/side-sections.test.ts`, `tests/turn-colour.test.ts`, `rules-tests/adapters.test.ts`.

**Interfaces:**
- Produces on `Room` / `RoomPort`:
  - `open(): Promise<void>` (no seat argument)
  - `isCaptain: boolean` (getter: this uid in `captainsOf(state)`), `role` unchanged (`Team | 'spec'`, from owners)
  - `joinCaptain(name: string)`, `leave()` (replaces `release`), `pickSide(side: Team)`, `setName` (uses `renameCaptain`), flip methods unchanged in name but uid-based; `claim` removed.
  - Background flip writes key on uid: reveal when `f.by === uid`; forfeit when `f.acceptedBy === uid`.
- Test helper `seatRooms(a: Room, b: Room, names = ['Team A', 'Team B'])` in `tests/fixtures.ts`: opens both, joins both, `a.pickSide('A')`.

- [ ] **Step 1: Failing tests** in `tests/room-captains.test.ts`: two rooms join → `isCaptain` true, `role` `'spec'`; `pickSide` → roles A/B; third room joins → refusal notice, stays spectator; `winner reconnects and chooses` (dispose the winner's room after reveal, open a new Room with the same uid → `chooseSide` works); `old seated lobby` (seed a doc with owners and no `captains`) → both rooms have roles and `setReady` starts the draft. Update `tests/room-flip.test.ts` to `seatRooms`-less join flow.
- [ ] **Step 2: Run** `npx vitest run tests/room-captains.test.ts tests/room-flip.test.ts` — FAIL.
- [ ] **Step 3: Implement**, then migrate the other test files to `seatRooms` (mechanical).
- [ ] **Step 4: Run** `npx vitest run` — all PASS.
- [ ] **Step 5: Commit** `feat(captains): room join, leave and pick sides`.

### Task 5: Lobby UI

**Files:** Modify `src/room/view.ts` (name form, lobby head, seat cards), `src/room/flip-view.ts` (sides panel), `src/styles.css`; Test `tests/room-view.test.ts`

**Interfaces:**
- Consumes: Task 4 `RoomPort`, `captainsOf`, `sidesSettled`, `flipWinner`.
- Produces:
  - Name form: `Join as captain` (disabled while the name is blank, hidden at 2 captains → text `2 captains joined`) and `Watch`. "Take seat" buttons are gone.
  - Before settling: a captains list with names, `(you)` on your own, and `Leave`.
  - Sides panel (2 captains, not settled, no pending flip): captains see `I'll play Team A`, `I'll play Team B`, `🪙 Flip a coin`; spectators see `Captains are settling sides`.
  - After settling: seat cards with Ready/Leave; a line `Sides picked: …` when no flip; `🪙 Ask for a coin flip` while no flip exists.
  - Flip states as today; while waiting for the side choice everyone but the winner sees `Waiting for {winner} to choose a side`; the winner's `Leave` is hidden.

- [ ] **Step 1: Failing view tests**: join disabled until a name; 2 captains hides join; sides panel buttons for captains and the spectator line; hand pick shows seat cards and `Sides picked`; `Ask for a coin flip` after a hand pick; winner sees no `Leave` before choosing and the other captain sees `Waiting for … to choose a side`. Update existing room-view tests to the new flow.
- [ ] **Step 2: Run** `npx vitest run tests/room-view.test.ts` — FAIL.
- [ ] **Step 3: Implement** view and CSS.
- [ ] **Step 4: Run** `npx vitest run tests/room-view.test.ts tests/stylesheet.test.ts` — PASS.
- [ ] **Step 5: Check in the running app** (webapp-testing, two browser contexts plus a spectator): join both → hand pick → ask for flip → flip → winner chooses; third visitor can only watch.
- [ ] **Step 6: Commit** `feat(captains): lobby join and sides panel`.

### Task 6: Full verification

- [ ] `npx tsc --noEmit -p .` — no output.
- [ ] `npx vitest run` — all pass.
- [ ] Rules suite (Task 3 command) — all pass.
