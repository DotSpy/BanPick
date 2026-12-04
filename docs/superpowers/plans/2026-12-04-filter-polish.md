# Draft filter polish — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Filter buttons never move when pressed, the Side row looks like a switch and Nation like pills, and tiles fade in after a filter change.

**Architecture:** `src/room/filter.ts` (rows keep every value, plus which are still open), `src/room/view.ts` (greyed buttons, switch class, fade flag), `src/styles.css` (switch, pills, fade).

**Tech Stack:** TypeScript, plain DOM (`h`/`btn`), Vitest + happy-dom, Playwright e2e with Firebase emulators.

**Spec:** `docs/superpowers/specs/2026-12-04-filter-polish-design.md`

## Global Constraints

- Values keep pool order; a row appears when its key has ≥ 2 values among the listed items (unchanged rule, now over all listed items, not the narrowed ones).
- Rows above narrow the rows below; changing a row clears the rows below it (unchanged).
- Existing tokens only; rules competing with `#app button…` carry `#app`; 44px tap height on phones.
- No animation with `prefers-reduced-motion: reduce`; live updates never replay the fade.

## Review Focus

- A nation chosen, then the side pressed: nation buttons keep their x positions and the chosen nation is cleared (pinned in Task 1's e2e).
- A preset with no main tag (`tagging.tag` unset) but tagged items (WARNO Open/Bo3/Bo2): the first row is the switch (pinned in Task 2's unit test).
- The opponent selecting a tile after a filter press: the tiles do not fade again (pinned in Task 3's unit test).
- A greyed value at a phone width: still 44px tall and inside the scrolling row (checked in Task 2's screenshots).
- Search typed while a side is pressed: tiles fade, the rows do not change (pinned in Task 3's unit test).

---

### Task 1: Rows keep every value; values with no items are greyed

**Files:**
- Modify: `src/room/filter.ts` (`FilterRow`, `filterRows`), `src/room/view.ts` (`filterBar`)
- Test: `tests/option-filter.test.ts`, `tests/room-draft-ui.test.ts`, `e2e/draft.spec.ts`

**Interfaces:**
- Produces: `interface FilterRow { key: string; values: string[]; open: string[]; active: string | null }` — `values`: every value of `key` among the listed items, pool order; `open`: the subset with items under the active choices of the rows above; `active`: `tags[key]` if in `open`, else `null`.

- [ ] **Step 1: Failing unit tests** (`option-filter.test.ts`, existing `rows()` helper extended to `[key, values, open, active]`):
  - `filterRows(preset, turn, all, { side: 'nato' })` → `[['side', ['nato','pact'], ['nato','pact'], 'nato'], ['nation', ['US','UK','USSR','DDR'], ['US','UK'], null]]`.
  - `{}` → nation `open` equals `values`.
  - `{ side: 'pact', nation: 'UK' }` still gives nation `active` `null` and `filterIds` `['gd','tank']`.
  - room-draft-ui "keeps every nation and greys the other side's": press `nato`; nation buttons text `['All','US','UK','USSR','DDR']`, `disabled` `[false,false,false,true,true]`.
- [ ] **Step 2: Run** `npx vitest run tests/option-filter.test.ts tests/room-draft-ui.test.ts`. Expected: the new expectations FAIL.
- [ ] **Step 3: Implement** `filterRows` per the interface; in `filterBar` value buttons get `disabled: !r.open.includes(v)` (`All` never disabled). Update the doc comments.
- [ ] **Step 4: Run** the same files, then `npx vitest run` and `npx tsc --noEmit -p .`. Expected: PASS (fix other expectations that assumed narrowed `values`).
- [ ] **Step 5: Failing e2e** `e2e/draft.spec.ts` "nation buttons stay in place when a side is pressed" (1440px, `nations` preset): record each nation button's `boundingBox().x` by name, press `nato`, then `pact`; every x is unchanged and `USSR` is disabled after `nato`. Run `npm run test:e2e -- e2e/draft.spec.ts`; update the existing "filter offers a row per item tag" test's expectations to the full nation row. Expected: PASS after Step 3 (run it against the Step 3 code with the `disabled` line reverted first to see it FAIL).
- [ ] **Step 6: Commit** `fix(draft): filter buttons stay in place, greyed when they do not apply`

### Task 2: Side is a switch, Nation is pills

**Files:**
- Modify: `src/room/view.ts` (`filterBar`), `src/styles.css`
- Test: `tests/room-draft-ui.test.ts`, `e2e/draft.spec.ts`

- [ ] **Step 1: Failing unit tests:** the row whose key is `preset.tagging.tag` has class `faction-tabs switch`; other rows `faction-tabs pills`. With `tagging: { assignment: 'none' }` (no tag) and tagged items, no row has `switch`.
- [ ] **Step 2: Run** `npx vitest run tests/room-draft-ui.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the classes. CSS: `.switch` — joined segments (gap 0, one outer 1px `--line` border, radius 999px, inner dividers), pressed segment filled `--primary` / `--on-primary` (current fill rule moves here); `.pills` — `font-size: var(--fs-sm)`, pressed = `border-color: var(--primary); background: var(--info-bg); color: var(--text)`; `button:disabled` in both — `opacity: .45; cursor: not-allowed`, no hover change. Phones keep 44px height and the one-line scroll.
- [ ] **Step 4: Run** unit tests; e2e: update the "pressed value is filled" check — Side pressed background = `--primary`, Nation pressed border = `--primary` and background ≠ `--primary`. `npm run test:e2e -- e2e/draft.spec.ts e2e/tags.spec.ts`. Expected: PASS.
- [ ] **Step 5: See it** at 1440 and 390 (dark, light): nothing pressed, NATO pressed, NATO + UK pressed.
- [ ] **Step 6: Commit** `feat(draft): side filter is a switch, other tags are pills`

### Task 3: Tiles fade in after a filter change

**Files:**
- Modify: `src/room/view.ts`, `src/styles.css`
- Test: `tests/room-draft-ui.test.ts`

- [ ] **Step 1: Failing unit tests:** after `press(root, 'UK')` every `.items` grid has class `fade-in`; after typing in the search box too; after a following live update with no filter change (`b` selecting via the store, or re-render via `a.select`) no grid has it.
- [ ] **Step 2: Run** `npx vitest run tests/room-draft-ui.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** a `filtered` flag set by `pick` and the search `oninput`, read and cleared in `render`; grids get `fade-in` when set. CSS: `@keyframes tile-in { from { opacity: 0 } }`, `.items.fade-in > button { animation: tile-in 150ms ease-out }`, and none inside `@media (prefers-reduced-motion: reduce)`.
- [ ] **Step 4: Run** `npx vitest run`, `npx tsc --noEmit -p .`, `npx oxlint --type-aware --deny-warnings src tests e2e`, `npm run test:e2e`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(draft): tiles fade in after a filter change`; README filter sentence mentions greyed values.
