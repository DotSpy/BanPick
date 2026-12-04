# Draft on mobile — design

Source: `docs/ux/mockups/draft-mobile.png` (AFTER panel) and section 5 of the UI/UX review.

## Intent

On a phone, a captain should see whose turn it is and the items they can choose, with Confirm, without scrolling past the pick/ban order. Today the order is a vertical list of 7+ full-width rows above the turn banner, the selectable tiles can sit below a disabled section, the side filter never shows which value is on, and the timer reads "· 30s".

## Goals

1. **Timeline strip (≤ 40rem).** The pick/ban order is one horizontal row of compact chips (team, action, step number, target), swipeable.
   - When the active step changes, the strip scrolls itself so the active chip is centred. Only the strip scrolls, never the page.
   - Smooth scroll on a turn change; instant on first render and when `prefers-reduced-motion: reduce`.
   - The room view redraws the timeline on every room update, so the strip keeps its scroll position across redraws: a swipe the user made stays until the next turn change.
   - A soft fade on an edge that has hidden chips.
   - The active chip is the one with `aria-current="step"`; during a timed or ready pause both the pause chip and the turn chip carry it (existing behaviour, out of scope), and the strip centres the pause chip in that case.
2. **Selectable section first (every width).** On side-restricted steps (`restrict: "tag"`), the section of the current step is listed first for everyone: captains and spectators. *Decided by the user ("your side"):* this replaces the stable per-captain order in `sideSections` (`src/rules.ts:134`), so the order now changes between steps (on your ban step the opponent's side is on top, on your pick step your own side is).
3. **Filter shows the active value (every width).** The filter buttons (`.faction-tabs`) show the pressed one filled with the primary colour; today `#app button.tab` overrides `.faction-tabs button.tab[aria-pressed='true']`.
4. **Timer pill (every width).** Reads `30s`, not `· 30s` (`showTimer` in `src/room/view.ts`).
5. **Tag filters from the items' own tags (every width).** *Added by the user:* "NATO/PACT, countries — it should load from preset tags, so if a preset has new countries we don't need to adjust it."
   - Every tag key carried by the current step's items with at least two distinct values becomes one filter row: `All` plus one button per value. Nothing is hard-coded: WARNO divisions give a `side` row (NATO, PACT) and a `nation` row (US, UK, FRA, … USSR, DDR); Captains Mode gives `side` (RED, BLUE); maps, which have no tags, give none. A new country in the division data appears without a code change.
   - Row order: the preset's main tag (`tagging.tag`) first, then the other keys in the order they first appear on the items. Each row is labelled with its key (`Side`, `Nation`).
   - Rows combine (AND), and a row only offers values that still have items under the other rows' choices: with NATO pressed the nation row shows only NATO countries. A choice that no longer has items counts as `All`.
   - This works whether or not the preset has a side step, so the built-in WARNO presets (none has one) get the filters too. On side-restricted steps the side row matches the section headings, as today.
   - All rows and the search box reset when the step changes (as the single row does today).
   - On phones a row with many values is one horizontally scrollable line, not several wrapped lines.

## Non-goals

- The opening pause highlighting two chips at once.
- Chip text contrast; result page; lobby.
- Desktop timeline layout (stays the wrapping grid).

## Approaches

- **A. CSS strip + keep scroll across redraws (chosen).** Phone CSS turns `ol.timeline` into `overflow-x: auto` flex row; the room view remembers the strip's `scrollLeft` and the last centred turn, restores it after each redraw, and scrolls to the active chip only when the turn changes. Small, local to the room view.
- B. Build the timeline once and patch chip states in place. Avoids redraw bookkeeping but rewrites `timeline()`, which the builder and results also use. Too wide for this change.
- C. CSS `scroll-snap` only, no JS. Cannot follow the turn by itself; the active chip drifts off screen after step 3.

## Left to the builder

- Exact chip size on phones (chips are not buttons, so the 44px tap height does not apply).
- Fade implementation (mask-image or pseudo-elements), within existing tokens.
- Where the scroll bookkeeping lives (room view, or a small helper next to `timeline()`).
