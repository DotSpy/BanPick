# Captains join first, then settle sides — design

Builds on `2026-12-02-coin-flip-design.md` and replaces its seat-based lobby.

## Intent

Taking "Team A" or "Team B" on arrival already commits a captain to a side, before anyone decided how sides should be
settled. Instead, captains join the room by name only. Once two are in, they settle sides by hand (first click wins) or
by the coin flip, and only then are seats A and B assigned.

## Goals

- A name is required to join as captain. Spectators can still watch without one.
- The first two people to join are the captains. Others only watch.
- With two captains in, the lobby offers **🪙 Flip a coin** and **Pick sides**.
- **Pick sides:** either captain clicks "I'll play Team A" or "I'll play Team B". The other gets the remaining side.
- After sides were picked by hand, either captain may still propose a coin flip until both are ready. The flip result
  replaces the hand-picked sides.
- Ready appears only once sides are settled. The draft cannot start before that.
- The coin flip keeps every fairness property: commit-reveal, the 15 s forfeit, no re-flip, rules-enforced.

## Non-goals

- More than two captains, or teams of several players.
- Changing anything after the draft starts: `ownerA` / `ownerB` keep their meaning and every drafting rule stays as is.

## Anti-goals

- A captain gaining a side the rules did not allow: taking both sides, re-assigning sides after a flip result, or
  overriding the flip winner's choice.
- Breaking drafts already stored (seat-based lobbies, or drafts in progress).

## Approaches

1. **Hidden seats.** Joining claims a free seat behind the scenes, and the UI hides the letter. Rejected by the user:
   the provisional side would still exist in the data.
2. **Real side-less captains (chosen).** A captain list is stored separately from the seats. Seats stay empty until
   sides are settled. The coin flip names people (uids), not seats.

## Data

New top-level draft doc field, readable by the rules:

```ts
/** Captains in join order, by uid; at most two. Seats are assigned from these once sides are settled. */
captains?: string[];
```

Captain names move into the state blob as `captainNames: Record<uid, string>`. Seat `name` / `captain` fields keep
their meaning and are filled from it when a seat is assigned.

The flip (`src/flip.ts`) switches from seats to people:

```ts
interface Flip {
  by: string;            // proposer uid (was Team)
  commit: string;
  accept?: Bit;          // written by the other captain
  acceptedBy?: string;   // uid of that captain; the forfeit and the winner refer to it, not to whoever joins later
  acceptedAt?: number;
  reveal?: { bit: Bit; salt: string };
  forfeit?: boolean;
  side?: Team;           // side the winner took; seats are assigned from it
}
// flipWinner(f) returns a uid: forfeit → acceptedBy; equal bits → by; otherwise acceptedBy
```

"Sides settled" means both `ownerA` and `ownerB` are set. No separate flag is needed.

## Flow

1. **Join.** Enter a name, then **Join as captain**: the uid is appended to `captains`. Join is refused if there are
   already two captains, or the draft has started.
2. **Two captains in.** The lobby shows both names with no letters, and the two choices.
3. **Pick sides.** Captain X clicks Team T. Then `ownerT = X`, the other seat goes to the other captain, and seat names
   are filled from `captainNames`. Sides are now settled. Allowed only while sides are not settled and no flip is
   pending.
4. **Coin flip** (as today, by uid):
   - It can be proposed while sides are not settled, or after a hand pick, until either captain is ready.
   - The rest is unchanged: accept, auto-reveal, a 15 s forfeit with a visible countdown, and the spinning coin.
   - The winner chooses a side, which assigns both seats exactly as a hand pick would and overrides any hand pick.
   - There is one flip per lobby, and an accepted flip is never cleared.
5. **Ready**, as today. Proposing a flip clears both Ready flags.

### Leaving

- **Before sides are settled:** the captain is removed from `captains`, and an unaccepted flip is cleared. The next
  person to join becomes the second captain.
- **After sides are settled:** the captain's seat is freed and they are removed from `captains`. The remaining captain
  keeps their side. The next joiner takes the free seat directly (they are appended to `captains` and seated in one
  write). *(My call: re-opening sides would let the remaining captain re-pick after seeing who joined.)*
- **An accepted flip stays** through leaving, as now:
  - If the proposer leaves before revealing, the forfeit still applies.
  - If the winner leaves before choosing a side, the remaining captain may choose. *(My call: the winner gave up the
    choice by leaving; otherwise the lobby is stuck.)*

## Rules (`firestore.rules`)

`captains` is a list of uids of size ≤ 2. All new branches require `phase == 'lobby'` before and after.

- **create:** `captains` is absent or empty, both owners are null, and there is no flip.
- **join:**
  - `captains` grows by exactly the caller's uid, the caller was not in it, and the new size is ≤ 2.
  - If sides are settled and one seat is empty, the same write must seat the caller in that seat; otherwise owners are
    unchanged.
  - Changed keys: `captains`, `ownerA`/`ownerB`, `state`, `updatedAt`.
- **leave:**
  - `captains` loses exactly the caller.
  - If the caller holds a seat, that owner becomes null.
  - The flip may be dropped only if it has no `accept`.
- **pick sides by hand:**
  - The caller is a captain, both owners were null, and there are 2 captains.
  - The new owners are exactly the two captains, one each.
  - No flip is pending (none, or one with `side` already set).
- **coin flip:** the existing branches, with `ownerOf(...)` checks replaced by captain-uid checks:
  - **propose:** `by == auth.uid`, the caller is a captain, and there are 2 captains.
  - **accept:** the caller is the other current captain and writes `acceptedBy == auth.uid`.
  - **forfeit:** `acceptedBy == auth.uid`.
  - **reveal:** `by == auth.uid`.
  - **choose side:** the caller is `flipWinner` (or the remaining captain if the winner left). The new owners are
    exactly winner → `side` and the other captain → the other seat, regardless of the previous owners.
- **start (lobby → drafting):** both owners are set, and the flip is null or has `side`.
- **Compatibility:**
  - Drafts stored before this change have no `captains` field. The loader treats their seated owners as the captains
    (`captains` derived from `ownerA`, `ownerB`), so a lobby that was already seated counts as settled.
  - The rules treat a missing `captains` the same way, via `get('captains', [owners that are non-null])`.
  - Existing seat claim/release branches stay, for those old drafts only.

Note: the ready flags live in the state blob, which the rules cannot see. Clearing them on proposal is enforced
client-side only, as today.

## UI (`src/room/view.ts`, `src/room/flip-view.ts`)

- **Name and join:**
  - The name field is followed by **Join as captain**, disabled until a name is entered, and **Watch**.
  - Once two captains are in, a visitor sees only "Watching · 2 captains joined".
- **Captains list before sides are settled:** "Alice" and "Bob" (with "(you)"), with no team colours.
- **Sides panel** (when 2 captains and not settled):
  - Shows **I'll play Team A**, **I'll play Team B**, **🪙 Flip a coin** (to captains) and the coin-flip states as now.
  - Spectators see "Captains are settling sides".
- **After settling:**
  - The existing seat cards with team colours, Ready and Leave.
  - A line: "Alice took Team A" (hand pick) or the flip result.
  - Until someone is ready, the other captain also sees **🪙 Ask for a coin flip**.
- **Coin animation and countdown:** unchanged.

## Testing

- **Unit (`tests/flip.test.ts`, a new `tests/captains.test.ts`):**
  - join limits; leave before and after settling;
  - hand pick, then a flip overriding it;
  - the winner leaving;
  - compatibility derivation for old drafts.
- **Room tests:** two browsers join → pick sides; join → flip → choose; a third visitor is a spectator; leave and
  rejoin.
- **Rules tests:**
  - every branch is accepted;
  - denied cases:
    - a third captain;
    - joining twice;
    - taking both seats by hand;
    - hand-picking while a flip is pending;
    - a flip side choice by the loser;
    - starting with sides unset;
    - removing another captain;
  - existing seat-based drafts still work.
- **View tests** for the join form and the sides panel, and a two-browser check in the running app.

## Calls I made (check these)

- A newcomer after settling takes the free seat directly, and sides are not re-opened.
- If the flip winner leaves before choosing, the remaining captain chooses.
- Drafts that were already seated stay valid and count as settled.
- After a hand pick, either captain (not only the one who got the remaining side) may propose the flip.

## Left to the builder

Exact copy and styling, the factoring of the rules helpers, and whether `captainNames` lives in `TeamInfo` or
alongside it.
