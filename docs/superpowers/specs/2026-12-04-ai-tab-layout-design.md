# Build with AI: card 3 holds the paste field

## Why

In the Build with AI tab the step 3 card ("Paste JSON here") is empty: the field it points to, Upload, Validate and the result sit under all three cards. The "Any draft | WARNO" choice is drawn as a filled button next to an outlined one, the same style as the "Copy AI brief" action. From the UI/UX review (`docs/ux/2026-12-04-ui-ux-review.md`, section 3) and the mockup `docs/ux/mockups/ai.png`.

## Goals

- Card 3 contains the "Preset JSON" label, Upload .json, the paste box, Validate & preview, the trust note and the validation result.
- "Any draft | WARNO" looks like one segmented control; the active half is highlighted, not filled with the primary-action blue.

## Non-goals

- No change to the brief, validation, upload/drop or "Open in builder" behaviour.
- No change to accessible names or roles (the e2e tests find controls by them).

## Approaches

- **A. Three columns (about 1 : 1 : 1.6), everything in card 3.** Smallest change, matches the mockup; the box stays narrow (about 450px) for JSON and line-numbered errors.
- **B. Card 3 on its own full-width row under cards 1 and 2.** JSON and errors get the full width; it still reads 1 → 2 → 3. **Chosen.**

On narrow screens (≤ 52rem) the cards stack in one column, as today.

## Design

- `src/ai-panel.ts`: build step 3 with the field head (label + Upload + hidden file input), the box, the Validate row and the result inside it.
- `src/styles.css`: `.ai-steps` is two columns; the third step spans both (`grid-column: 1 / -1`). `.brief-kind` becomes a pill-shaped segmented control.

## Left to the builder

Spacing inside card 3 and the exact segmented-control styling, within the existing tokens.
