# Preset builder on mobile

## Why

On a phone (390px) the preset builder is hard to use: each step summary is squeezed into a column one word wide, the page scrolls sideways, the tab row cuts off "Build with AI", and the sticky save bar is about 190px tall. From the UI/UX review (`docs/ux/2026-12-04-ui-ux-review.md`, section 2) and the mockup `docs/ux/mockups/builder-mobile.png`.

## Goals

- **Every width:**
  - The step number shows once: the "#n · …" summary stays, the separate number badge goes.
  - Quick fill folds behind a closed "Quick fill" disclosure. It stays open across re-renders once the user opens it.
  - "Load from built-in" is removed from the save bar; the presets tab's "Edit copy" does the same job.
- **≤ 40rem (the existing mobile breakpoint):**
  - A step row wraps: the summary takes its own full-width line, and the move/duplicate/remove buttons sit on a second line.
  - The pool header wraps: the pool toggle takes the first line; Scope, Size and the ⋯ menu sit on the second.
  - The launcher tabs fit 390px without scrolling.
  - The save bar is the status note plus one row of buttons.
  - No horizontal page scroll at 390px.

## Non-goals

- No change to step, pool or save behaviour, drag-and-drop, or the draft-order lane.
- Not de-duplicating the repeated builder rules in `src/styles.css` (noted in the review, separate work).

## Approaches ("Load from built-in")

- **A. Move it into a "⋯" menu in the bar** (all widths): keeps the feature, one more tap.
- **B. Hide it on phones only:** desktop unchanged, phones use "Edit copy".
- **C. Remove it everywhere:** "Edit copy" on the presets tab covers it; simplest bar and code. **Chosen.**

## Design

- `src/builder/view.ts`:
  - Drop the `.num` span from `stepRow`.
  - Wrap `quickFill()` in `<details class="quick-fill">` with a `Quick fill` summary, its open state held in builder state.
  - Remove the `load` select and the `templates` parameter of `mountBuilder` (and the `Template` type if nothing else uses it).
- `src/main.ts`: stop building and passing `templates`.
- `src/styles.css`: mobile rules for `.step-head`, `.pool-head`, `.tablist` and `.builder-bar` inside the existing `@media (max-width: 40rem)`.
- Tests:
  - Update the unit test that reads `.num`.
  - Remove the "loads a built-in preset from the footer" unit test.
  - Split the e2e "Reset and Load from built-in" test down to Reset.
  - The quick-fill e2e test opens the disclosure first.
- README: remove "Load from built-in" from the builder paragraph and mention the Quick fill disclosure.

## Left to the builder

Exact spacing and button sizes in the wrapped rows, within existing tokens; the summary text of the disclosure ("Quick fill" vs "Quick fill…").
