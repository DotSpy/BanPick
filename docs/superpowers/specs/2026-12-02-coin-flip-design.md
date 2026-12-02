# Coin flip for sides — design

## Intent

In tournaments, captains flip a coin to decide who plays Team A and who plays Team B. The side matters: depending on the
preset, one side gets more picks or the last counter-pick. Captains should be able to do this flip inside the lobby, so
the result is shared and trusted, and the winner then chooses a side.

It is optional per draft: both captains must agree to it. Drafts where nobody proposes a flip behave exactly as today.

## Goals

- Either seated captain can propose a flip in the lobby; the other accepts or declines.
- Neither captain can influence or fake the result, even with a modified client.
- The winner chooses Team A or Team B; choosing the other side swaps the two seats (owner and name).
- Everyone in the room (captains and spectators) sees an animated coin landing on the winner.

## Non-goals

- No preset or builder setting; presets are untouched.
- No server-side code (the app stays static hosting + Firestore).
- No flip once the draft has started.

## Anti-goals

- A flip that one captain can re-roll, withhold or forge. If fairness can be broken, the feature is worse than none.
- Blocking normal drafts: without a proposal, nothing about the lobby changes.

## Approaches

1. **Commit-reveal between both browsers, stored on the draft (chosen).** The proposer commits to a hidden bit, the
   accepter adds a plain bit, the proposer reveals; result is the XOR. Firestore rules check every step. Reuses the
   SHA-256 commit format of blind picks (`src/blind.ts`).
2. **One browser rolls and writes the result.** Simplest, but that captain can re-roll until they win. Rejected:
   breaks the anti-goal.
3. **Server rolls (Cloud Function).** Truly neutral, but the project has no backend; too much new infrastructure for
   one feature. Rejected.

## Flow

1. Both captains take seats as today.
2. Captain P clicks **Propose coin flip**. P's browser draws a random bit `p` and salt, stores them in localStorage
   (like blind-pick secrets), and writes `flip = { by: P's team, commit: sha256(p + ':' + salt) }`.
   - While a flip exists and has no chosen side, **Ready is disabled** for both captains (and `setReady` refuses).
   - P can **Cancel** until it is accepted. The other captain can **Decline** (clears `flip`).
3. The other captain clicks **Accept**. Their browser writes a random bit `q` and `acceptedAt` (server time).
4. P's browser sees the acceptance and automatically writes the reveal `{ bit: p, salt }`. Winner: `p XOR q == 0` →
   proposer's team wins, otherwise the accepter's team wins.
5. **Forfeit:** if no reveal arrives within 15 s of `acceptedAt`, the accepter's browser writes `forfeit: true`, making
   the accepter the winner. (Withholding the reveal can therefore only lose.)
   While waiting, everyone in the room sees a live countdown, e.g. "Waiting for Alice's coin… 12s · if it doesn't
   arrive, Bob wins the flip", so the lobby never looks stuck. When it hits zero the line reads "Alice's coin didn't
   arrive · Bob wins the flip" and the result shows as usual (no spin for a forfeit).
6. The winner sees **Play as Team A / Play as Team B**. Choosing their current side records `side`; choosing the other
   swaps the seats (owners, names, captains, connected flags) and records `side`. Ready is enabled again.
7. Leaving a seat **before acceptance** clears `flip` (back to a normal lobby). **Once accepted, the flip survives
   seat changes**: the outcome belongs to the seat, not the person, so leaving and rejoining cannot force a re-flip. If
   the proposer leaves before revealing, the forfeit still applies; whoever holds the winning seat makes the side choice.

The flip state is part of the draft and stays on it after the draft starts, so results views could show it later (not
in scope).

## Data

New field on `DraftState`, mirrored as a top-level `flip` field on the stored doc (so rules can inspect it, like
`confirm` and `reveals`):

```ts
flip?: {
  by: Team;            // proposer's seat at proposal time
  commit: string;      // sha256(`${bit}:${salt}`), bit is '0' | '1'
  accept?: '0' | '1';  // accepter's bit
  acceptedAt?: number; // ms, server time
  reveal?: { bit: '0' | '1'; salt: string };
  forfeit?: boolean;
  side?: Team;         // side the winner chose; flip is resolved once set
} | null;
```

The proposer's secret goes in localStorage under `banpick-flip:<roomId>`.

## Rules (`firestore.rules`)

New lobby update branches, each `changed().hasOnly([...])`-restricted and only while `phase == 'lobby'` both before and
after:

- **Propose:** caller is a seat owner, no existing flip (or a resolved one is not re-proposable — see below), both seats
  owned, `flip.by` is the caller's team, `commit` is a 64-char hex string, no other flip keys.
- **Cancel / decline:** a seat owner sets `flip` to null while `side` is unset.
- **Accept:** caller owns the seat that is not `flip.by`; adds only `accept` ('0'|'1') and `acceptedAt == request.time`.
- **Reveal:** caller owns `flip.by`; `sha256(bit + ':' + salt)` equals `commit`; salt ≥ 32 chars.
- **Forfeit:** caller owns the accepting seat; no reveal; `request.time > acceptedAt + 15s`.
- **Choose side:** caller owns the winning seat (computed in rules from `reveal.bit`/`accept`/`forfeit`); `side` set
  once. If `side` is the caller's current seat, owners unchanged; otherwise `ownerA`/`ownerB` swap exactly.
- **Release** (existing branch) additionally sets `flip` to null when it has no `accept`, and leaves it unchanged otherwise.
- **Ready:** the existing seat-owner branch must refuse `phase` leaving the lobby while a flip exists without `side`.

A flip may only be proposed while `flip` is null, and an accepted flip is never cleared, so nobody can re-flip until
they like the result.

## Code layout

- `src/flip.ts` — pure functions on `DraftState`: `proposeFlip`, `cancelFlip`, `acceptFlip`, `revealFlip`,
  `forfeitFlip`, `flipWinner`, `chooseSide` (does the swap), each returning a refusal string or null, like
  `src/draft.ts`. Reuses `newSalt` and a commit helper from `src/blind.ts`.
- `src/draft.ts` — `setReady` refuses while a flip is unresolved.
- `src/room/claim.ts` — `freeSeat` clears `flip` only if it was not accepted yet.
- `src/room/room.ts` — `proposeFlip`, `cancelFlip`, `acceptFlip`, `chooseSide` methods; on each snapshot the proposer's
  browser auto-reveals, and the accepter's browser auto-forfeits after the deadline (via `tick`).
- `src/persist/docs.ts` — map `flip` to/from the top-level field.
- `src/room/view.ts` — flip panel in the lobby between the seats and the hints: propose / pending / accept-decline /
  waiting-for-reveal / coin animation / side buttons / result line ("🪙 Alice won the flip · chose Team B").
- `src/styles.css` — coin: CSS 3D flip (~1.5 s, several rotations, lands on the winner's face; faces show the two
  captains' names). `prefers-reduced-motion`: short fade instead. The animation plays once when this browser first sees
  the result; a browser that loads an already-decided flip shows the static result.

## Testing

- Unit tests for `src/flip.ts` (every transition, refusals, winner computation, swap).
- Room tests with the in-memory store: full propose → accept → auto-reveal → choose flow; forfeit after 15 s; leave
  clears an unaccepted flip but not an accepted one; Ready blocked while unresolved.
- Rules tests in `rules-tests/firestore.rules.test.ts`: each branch accepted, plus forged reveal, wrong-seat accept,
  early forfeit, loser choosing side, re-proposing after resolution, clearing an accepted flip on release, and starting the draft mid-flip all denied.
- View test for the panel states; manual check in the running app with two browsers.

## Calls I made (check these)

- 15 s reveal timeout, forfeit goes to the accepter.
- One flip per lobby; leaving resets it only before acceptance.
- Ready disabled while a flip is pending.
- Coin faces show captain names; spectators see the animation too.
- Flip state is kept on the draft after start but not shown in results yet.

## Left to the builder

Exact panel copy and styling, the precise CSS animation, and how the rules helper functions are factored.
