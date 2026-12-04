# Draft on mobile — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On a phone the captain sees whose turn it is and what they can choose without scrolling; tag filters come from the items' own tags (WARNO: side and nation).

**Architecture:** `src/rules.ts` (`sideSections` order), `src/room/filter.ts` (filter model generalised from one tab to one choice per tag key), `src/room/view.ts` (filter rows, timer text, strip scroll bookkeeping), `src/styles.css` (phone strip, filter rows, active filter style).

**Tech Stack:** TypeScript, plain DOM (`h`/`btn`), Vitest + happy-dom, Playwright e2e with Firebase emulators.

**Spec:** `docs/superpowers/specs/2026-12-04-draft-mobile-design.md`

## Global Constraints

- Phone breakpoint: `max-width: 40rem`; goals 2–5 apply at every width, goal 1 (strip) only on phones.
- No hard-coded tag keys or values in filter code: rows come from `item.tags` of the current step's items; the preset's `tagging.tag` row first, others in first-seen order.
- Only the strip scrolls; the page's vertical scroll position never changes because of the strip.
- Reduced motion: no smooth scrolling when `prefers-reduced-motion: reduce`.
- Existing tokens only; CSS rules that compete with `#app button…` rules must carry `#app` to win (verify computed style).

## Review Focus

- The strip after a live room update that is not a turn change (opponent selects a tile): the user's swipe position must stay (pinned in Task 3's e2e).
- A pool where only some items carry `nation` (custom preset): items without the key stay visible under `All` and are hidden when a nation is chosen (pinned in Task 2's unit test).
- A nation chosen, then the side switched to the other bloc: the nation choice no longer has items and must count as All, not show an empty grid (pinned in Task 2's unit test).
- Side-restricted step with WARNO-like tags: the side row matches the section headings and the nation row filters inside both sections (pinned in Task 2's unit test).
- A WARNO draft at 390px: 16 nation buttons must not widen the page (pinned in Task 3's e2e via `scrollWidth`).

---

### Task 1: Timer reads "30s"; the current step's section comes first

**Files:**
- Modify: `src/room/view.ts` (`showTimer`: `${left}s`), `src/rules.ts:134-136` (lead section = the `current` one, for every viewer)
- Test: `tests/room-draft-ui.test.ts` (timer), `tests/side-sections.test.ts`, `tests/availability.test.ts:173-200`, `e2e/tags.spec.ts:56` ("captain's ban side first, fixed across steps" → current step's side first)

- [ ] **Step 1: Failing tests.**
  - room-draft-ui: on a timed turn, `root.querySelector('.timer')!.textContent` matches `/^\d+s$/`.
  - availability "keeps the same order for that captain on the opponent step" becomes "puts the step side first on the opponent step too": `view(onBsBan(), 'A')` → `[['nato', true, ['cav', 'ranger']], ['pact', false, ['gd', 'tank']]]`.
  - side-sections: any heading expectation for A on B's step changes to `['NATO · this step', 'PACT · not this step']`.
- [ ] **Step 2: Run** `npx vitest run tests/room-draft-ui.test.ts tests/availability.test.ts tests/side-sections.test.ts`. Expected: the new/changed expectations FAIL.
- [ ] **Step 3: Implement** both one-line changes; `sideSections` drops its `viewer` use for ordering (keep the parameter if other callers pass it; remove only if unused, then update callers).
- [ ] **Step 4: Run** the three files, then `npx vitest run` and `npx tsc --noEmit -p .`. Expected: PASS.
- [ ] **Step 5: e2e** update `e2e/tags.spec.ts` "two sections…" to expect `sectionHeadings([current, other], current)` for each row of `STEPS`; run `npm run test:e2e -- e2e/tags.spec.ts`. Expected: PASS.
- [ ] **Step 6: Commit** `fix(draft): timer reads 30s and the step's own section comes first`

### Task 2: Tag filter rows from the items' tags

**Files:**
- Modify: `src/room/filter.ts`, `src/room/view.ts` (filter bar), `src/styles.css` (rows; active style)
- Test: `tests/option-filter.test.ts`, `tests/room-draft-ui.test.ts`, `e2e/tags.spec.ts` (`groupTab` label), new e2e in `e2e/draft.spec.ts`

**Interfaces:**
- Produces:
  - `interface OptionFilter { query: string; tags: Record<string, string> }` (key → chosen value; absent key = All)
  - `filterRows(preset: Preset, turn: Turn, ids: string[], tags: Record<string, string>): { key: string; values: string[]; active: string | null }[]` — one row per tag key with ≥ 2 distinct values among `ids` that pass the *other* rows' active choices; `active` is the chosen value if it is in `values`, else `null`.
  - `filterIds(preset, turn, ids, filter: OptionFilter): string[]` — keeps ids matching every row's `active` value and the query; replaces the old `tab` form. `tabValues` is removed (callers use `filterRows`).

- [ ] **Step 1: Failing unit tests** in `tests/option-filter.test.ts`, with a local preset whose `divisions` items are `cav {side: nato, nation: US}`, `ranger {side: nato, nation: UK}`, `gd {side: pact, nation: USSR}`, `tank {side: pact, nation: DDR}`, `free {side: nato}` (no nation) and `tagging: sideTagging()`:
  - `filterRows(..., all, {})` → keys `['side', 'nation']`; side values `['nato', 'pact']`; nation values `['US', 'UK', 'USSR', 'DDR']`.
  - With `{ side: 'nato' }` the nation row's values are `['US', 'UK']`.
  - `filterIds(..., { query: '', tags: { nation: 'UK' } })` → `['ranger']`; `{}` → all five, `free` included.
  - `{ side: 'pact', nation: 'UK' }` → nation `active` is `null` and `filterIds` gives `['gd', 'tank']`.
  - With `tagging: { assignment: 'none' }` the rows are still `['side', 'nation']` (no side step needed).
  - Items without tags (maps) → `[]`.
  - Existing tests rewritten to the new shape (`tab: 'pact'` → `tags: { side: 'pact' }`).
- [ ] **Step 2: Run** `npx vitest run tests/option-filter.test.ts`. Expected: FAIL (`filterRows` not exported).
- [ ] **Step 3: Implement** `filterRows`/`filterIds` in `src/room/filter.ts`.
- [ ] **Step 4: Run** it. Expected: PASS.
- [ ] **Step 5: Failing view tests** in `tests/room-draft-ui.test.ts` (same local preset, a pick on `divisions`):
  - one `[role=group]` per row with `aria-label` `Filter by side` and `Filter by nation`, each row's buttons `['All', …values]`, each row preceded by a label with text `Side` / `Nation`;
  - clicking `UK` leaves tiles `['ranger']` and sets `aria-pressed="true"` on `UK` only in that row;
  - side-restricted step (A chose nato, A bans pact): clicking `DDR` leaves the PACT section with `['tank']` and the NATO section empty of other nations' tiles.
  Update the two existing "item filter" tests to the `Filter by side` row.
- [ ] **Step 6: Run** `npx vitest run tests/room-draft-ui.test.ts tests/side-sections.test.ts`. Expected: new tests FAIL.
- [ ] **Step 7: Implement** in `view.ts`: `filter = { query: '', tags: {} }` (reset per step as today); the filter bar renders `filterRows` over the shown ids (in section mode: all sections' ids combined) as one `.faction-tabs` row each (`role=group`, `ariaLabel: Filter by ${key}`, preceded by `h('span', { className: 'filter-key', textContent: Key })`); sections are hidden when the side row's active value excludes them; `filterIds` applies inside each section. The filter shows when any row exists or the total exceeds `SEARCH_FROM`.
- [ ] **Step 8: CSS**: `#app .faction-tabs button.tab[aria-pressed='true']` gets the primary fill (beats `#app button.tab`); `.faction-tabs` scrolls horizontally on one line at ≤ 40rem (`flex-wrap: nowrap; overflow-x: auto`).
- [ ] **Step 9: Run** `npx vitest run` and `npx tsc --noEmit -p .`. Expected: PASS.
- [ ] **Step 10: e2e**: `e2e/tags.spec.ts` `groupTab` uses `Filter by side`; new test in `e2e/draft.spec.ts` "a WARNO division draft filters by side and nation" (built-in WARNO 1v1 room via the existing room helpers, or a preset with `items('d', n, {side, nation})` tags): pressing `PACT` then `USSR` leaves only USSR tiles, the pressed buttons' computed background equals the primary colour. Run `npm run test:e2e -- e2e/tags.spec.ts e2e/draft.spec.ts`. Expected: PASS.
- [ ] **Step 11: Commit** `feat(draft): filter rows for every item tag (side, nation)`; README: replace the side-tab sentence with the tag-row behaviour.

### Task 3: Order strip on phones

**Files:**
- Modify: `src/room/view.ts` (keep the strip's scroll across redraws; centre the active chip on a turn change), `src/styles.css` (phone strip, edge fade)
- Test: new e2e `e2e/draft.spec.ts` "the draft fits a 390px phone"

**Interfaces:**
- Consumes: `timeline()` output `ol.timeline` with `li[aria-current="step"]` (unchanged).

- [ ] **Step 1: Failing e2e** at 390×844, two captains, a preset with ≥ 10 steps and a tagged pool (e.g. WARNO-like `items('d', 30, …)` with two sides and 8 nations):
  - `ol.timeline` height < 120 and `scrollWidth > clientWidth` (one row);
  - `document.documentElement.scrollWidth <= 390`;
  - after 6 turns the `[aria-current=step]` chip lies fully within the strip's box;
  - `window.scrollY` unchanged by a turn change;
  - swipe: set the strip's `scrollLeft = 0`, let the opponent select a tile (live update, no turn change); `scrollLeft` is still `0`; after the turn changes the active chip is in view again.
- [ ] **Step 2: Run** `npm run test:e2e -- e2e/draft.spec.ts -g "390px"`. Expected: FAIL (timeline is a vertical list).
- [ ] **Step 3: CSS** at ≤ 40rem: `.timeline { display: flex; overflow-x: auto; overscroll-behavior-x: contain; scrollbar-width: thin }`, chips `flex: none`, compact (head + target, meta hidden), edge fade via `mask-image` set by `data-fade="start|end|both"` on the strip.
- [ ] **Step 4: JS** in `view.ts` render: before replacing content, keep `{ step: lastCentred, left: strip.scrollLeft }`; after insertion restore `scrollLeft`; when the active turn index differs from `lastCentred`, set `strip.scrollTo({ left: chip.offsetLeft - (strip.clientWidth - chip.offsetWidth) / 2, behavior })` with `behavior = first render or matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'`; active chip = the first `[aria-current=step]` (the pause chip during a pause). Update `data-fade` on render and on the strip's `scroll` event. Desktop: the same code runs but the grid never overflows, so nothing moves.
- [ ] **Step 5: Run** the e2e, then `npm run test:e2e` (all). Expected: PASS.
- [ ] **Step 6: See it** at 390px (dark, light) and 1440px: start, mid-draft, a pause, the nation row; before/after PNG at `docs/ux/mockups/draft-mobile-result.png` (not committed).
- [ ] **Step 7: Commit** `feat(draft): one-row order strip on phones that follows the turn` with the spec and plan.
