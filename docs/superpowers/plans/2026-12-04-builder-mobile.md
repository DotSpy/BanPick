# Preset builder on mobile — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the preset builder usable at 390px and remove clutter at every width: one step number, Quick fill behind a disclosure, no "Load from built-in".

**Architecture:** DOM changes in `mountBuilder` (`src/builder/view.ts`), mobile layout rules inside the existing `@media (max-width: 40rem)` block of `src/styles.css`, and an e2e check at 390px that pins "no sideways scroll, readable rows".

**Tech Stack:** TypeScript, plain DOM (`h`/`btn`), Vitest + happy-dom, Playwright e2e (`npm run test:e2e`, Firebase emulators).

**Spec:** `docs/superpowers/specs/2026-12-04-builder-mobile-design.md`

## Global Constraints

- Mobile breakpoint is the existing `max-width: 40rem`; desktop layout changes only where the spec says "every width".
- Accessible names stay: `Edit step n`, `Move step n up/down`, `Duplicate step n`, `Remove step n`, `Quick fill action`, `Quick fill pool`, `Quick fill steps`, `Alternate A/B`, `Mirror`, `Repeat ×N`, `Reset`, `Copy preset link`, `Save`.
- The step summary text keeps its `#n · Team X · …` format (`src/builder/summary.ts` unchanged).
- Existing tokens only for colours and spacing.

## Review Focus

- Quick fill opened, then "Alternate A/B" clicked: the disclosure must stay open after the re-render (pinned by Task 2's unit test).
- Drag-and-drop of step rows still works with the wrapped mobile row (the drag handle stays on the first line); covered by existing e2e drag tests at desktop width, check by hand at 390px.
- Pool ⋯ menu opened at 390px: its list must stay on screen (it is right-aligned to the button) — check in the screenshot step.
- An open step editor (`.step-edit`) at 390px must not overflow — check in the screenshot step.
- A long preset name or pool id must wrap rather than widen the page (pinned by Task 3's e2e test via `scrollWidth`).

---

### Task 1: Remove "Load from built-in"

**Files:**
- Modify: `src/builder/view.ts` (remove `Template` interface at :16-20, the `templates` parameter of `mountBuilder` at :61, the `load` select in `footer`)
- Modify: `src/main.ts:71-72` (stop building/passing `templates`)
- Modify: `tests/builder-view.test.ts` (`mountWith` loses its `templates` parameter; delete "loads a built-in preset from the footer")
- Modify: `e2e/builder.spec.ts:340` (rename to `'Reset'`, drop the last two lines that use the combobox)
- Modify: `README.md` (builder bar sentence: drop `` `Load from built-in`, ``)

**Interfaces:**
- Produces: `mountBuilder(root: HTMLElement, initial: Preset, onSave?: (p: Preset) => Promise<SaveResult>, savedId: string | null = null)`

- [ ] **Step 1: Failing test** in `describe` that holds `mountWith`, replacing "loads a built-in preset from the footer":

```ts
it('has no Load from built-in control in the footer', () => {
  const { root } = mountWith();
  expect(root.querySelector('[aria-label="Load from built-in"]')).toBeNull();
});
```

Make `mountWith` pass a non-empty templates list for this RED run only if needed: today the select renders only when `templates.length`, so first change `mountWith`'s default to `builtinPresets.map((b) => ({ label: b.preset.name, preset: b.preset }))` to see it fail, then remove the parameter in Step 3.

- [ ] **Step 2: Run** `npx vitest run tests/builder-view.test.ts -t "Load from built-in"`. Expected: FAIL (element found).
- [ ] **Step 3: Implement** the removals listed under Files; `savedId` becomes the 4th parameter of `mountBuilder`, and `main.ts` passes `savedId` there.
- [ ] **Step 4: Run** `npx vitest run` and `npx tsc --noEmit -p .`. Expected: all pass, no type errors.
- [ ] **Step 5: Commit** `refactor(builder): remove Load from built-in from the save bar`

### Task 2: One step number; Quick fill behind a disclosure

**Files:**
- Modify: `src/builder/view.ts` (`stepRow`: drop the `.num` span; `quickFill()`: wrap in `details.quick-fill` with `summary` text `Quick fill`; new builder-state `let quickOpen = false`, set from the `toggle` event, applied as `open` on each render)
- Modify: `src/styles.css` (`.num` rule removed; `.quick-fill > summary` styled like `.json-adv summary`)
- Modify: `tests/builder-view.test.ts` ("numbers step rows…" test; new quick-fill tests)
- Modify: `e2e/builder.spec.ts` ("quick fill alternate, mirror and repeat": click the `Quick fill` summary first)
- Modify: `README.md` (`Quick fill` sentence: "behind a closed Quick fill disclosure")

- [ ] **Step 1: Failing tests:**

```ts
it('numbers step rows once and names teams in the team select', () => {
  const { root } = mountWith();
  openStep(root);
  expect([root.querySelector('ol.steps .num'), root.querySelector('.step-summary')!.textContent!.startsWith('#1 · '), [...byLabel(root, 'Step 1 team').querySelectorAll('option')].map((o) => o.textContent)])
    .toEqual([null, true, ['Team A', 'Team B']]);
});

it('folds quick fill behind a closed disclosure that stays open after use', () => {
  const { root } = mountWith();
  const fold = () => root.querySelector('details.quick-fill') as HTMLDetailsElement;
  expect([fold().open, fold().querySelector('summary')!.textContent]).toEqual([false, 'Quick fill']);

  fold().open = true;
  fold().dispatchEvent(new Event('toggle'));
  clickButton(root, 'Alternate A/B');

  expect(fold().open).toBe(true);
});
```

- [ ] **Step 2: Run** `npx vitest run tests/builder-view.test.ts -t "step rows once|quick fill behind"`. Expected: both FAIL.
- [ ] **Step 3: Implement** per Files.
- [ ] **Step 4: Run** `npx vitest run` and `npx tsc --noEmit -p .`. Expected: pass.
- [ ] **Step 5: Commit** `feat(builder): show the step number once and fold Quick fill`

### Task 3: Mobile layout at ≤ 40rem

**Files:**
- Modify: `src/styles.css` (inside `@media (max-width: 40rem)`)
- Test: `e2e/builder.spec.ts` (new test)

- [ ] **Step 1: Failing e2e test** (uses the file's existing `openWith`/`heroes` helpers):

```ts
test('the builder fits a 390px phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openWith(page, heroes(6));
  const m = await page.evaluate(() => ({
    pageWidth: document.documentElement.scrollWidth,
    summary: document.querySelector('.step-summary')!.getBoundingClientRect().width,
    tabsScroll: (() => { const t = document.querySelector('.tablist')!; return t.scrollWidth - t.clientWidth; })(),
    bar: document.querySelector('.builder-bar')!.getBoundingClientRect().height,
  }));
  expect(m.pageWidth).toBeLessThanOrEqual(390);
  expect(m.summary).toBeGreaterThan(250);
  expect(m.tabsScroll).toBeLessThanOrEqual(1);
  expect(m.bar).toBeLessThan(110);
});
```

- [ ] **Step 2: Run** `npm run test:e2e -- e2e/builder.spec.ts -g "390px"`. Expected: FAIL (pageWidth > 390, summary < 250).
- [ ] **Step 3: CSS** in the `40rem` block:
  - `.step-head { flex-wrap: wrap; }`; `#app button.step-summary { flex: 1 1 calc(100% - 2rem); white-space: normal; }`; the first icon button after the summary gets `margin-left: auto`.
  - `.pool-head { flex-wrap: wrap; }` (overrides the later `nowrap`); `.pool-toggle { flex: 1 1 100%; }`.
  - `.tablist { gap: var(--s-2); }` and tab padding/font small enough to fit 390px.
  - `.builder-bar { padding: var(--s-2) var(--s-3); gap: var(--s-2); }`; `.bar-actions { flex-wrap: nowrap; }`; Save pushed right.
  - Any other source of overflow the test finds, fixed at its source.
- [ ] **Step 4: Run** the e2e test, then `npm run test:e2e -- e2e/builder.spec.ts` (whole file). Expected: all pass.
- [ ] **Step 5: See it** at 390px (dark and light) and 1440px in the running app, with a step editor open and the pool ⋯ menu open; check the Review Focus items. Save a before/after at `docs/ux/mockups/builder-mobile-result.png` (not committed).
- [ ] **Step 6: Commit** `feat(builder): fit the builder on a phone` with the spec and plan.
