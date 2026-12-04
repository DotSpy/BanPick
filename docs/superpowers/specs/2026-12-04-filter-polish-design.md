# Draft filter polish — design

Follows `2026-12-04-draft-mobile-design.md` (goal 5, tag filter rows).

## Intent

On desktop, pressing NATO or PACT makes the Nation buttons slide sideways: the row is rebuilt with only the nations that still have items, so every button after the first removed one moves under the mouse. Tiles also pop in and out when a filter changes, and the Side and Nation rows look identical.

## Goals

1. **Nothing moves when a filter is pressed (every width).** A row keeps every value its key has among the step's listed items, in pool order. Values with no items under the rows above it are greyed and cannot be pressed (`disabled`), instead of being removed. The rows above narrow the rows below, as now; changing a row still clears the rows below it.
2. **Side and Nation look different (every width).** The main tag's row (the preset's `tagging.tag`, or else the first tag on the pool's items, so it is the same on every step; WARNO: Side, also in presets without a side step) is one joined segmented switch, `All | NATO | PACT`, with the pressed segment filled with the primary colour. Every other row (Nation) stays as separate, smaller pills; the pressed pill is outlined in the primary colour with a light tint, not filled.
3. **Tiles fade in after a filter change (every width).** When a filter button is pressed or the search text changes, the tiles it brings back (not those already on screen) fade in over about 150ms. Live updates (the opponent selecting, a turn change) do not replay it. No animation with `prefers-reduced-motion: reduce`.

## Non-goals

- Animating tiles out, or sliding them to new places.
- Side colours for the switch (no NATO/PACT colour exists in the theme; the switch uses the primary colour).
- The "Waiting for Bob…" line pushing the filter down on the opponent's step.

## Approaches

- **A. Keep every value, grey the ones that do not apply (chosen by the user).** Buttons never move; the row shows which nations belong to the chosen side. Cost: the row stays full length (it already scrolls on phones).
- B. Group nations by side and hide the other group. Pressing PACT still slides the PACT nations left.
- C. Keep removing buttons and animate the slide. Buttons still move under the mouse.

## Changes to earlier decisions

- "A choice that no longer has items counts as All" stays in the model, but cannot be reached from the UI any more: a greyed value cannot be pressed, and changing a row above clears the rows below.

## Left to the builder

- Exact sizes of the switch and the smaller pills, within existing tokens; 44px tap height on phones for both.
- How the view knows a render came from a filter change (a flag set by the filter handlers is enough).
