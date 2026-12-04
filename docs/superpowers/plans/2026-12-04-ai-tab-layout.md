# Build with AI: card 3 holds the paste field — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the paste box, Upload, Validate, trust note and result into step 3 of the Build with AI panel, give step 3 its own full-width row, and style the "Any draft | WARNO" picker as a segmented control.

**Architecture:** `aiPanel` in `src/ai-panel.ts` builds the same elements as today; only where they are appended changes (into the step 3 `li`). Layout and the segmented look are CSS in `src/styles.css`.

**Tech Stack:** TypeScript, plain DOM (`h`/`btn` from `src/dom.ts`), Vitest with happy-dom, Playwright e2e.

**Spec:** `docs/superpowers/specs/2026-12-04-ai-tab-layout-design.md`

## Global Constraints

- No change to accessible names or roles: `Paste preset JSON to validate`, `Upload .json`, `Validate & preview`, `Open in builder`, group `Brief for` with `aria-pressed` buttons (e2e `e2e/ai.spec.ts` relies on them).
- No change to validation, upload/drop, brief or "Open in builder" behaviour.
- Colours and spacing from existing tokens only (`--surface`, `--surface-2`, `--line`, `--primary`, `--text`, `--muted`, `--s-*`).
- At ≤ 52rem the steps stack in one column, as today.

## Review Focus

- Dropping a `.json` file on the box still loads it after the move (covered by e2e `upload and drop a .json file`).
- A long error list (many `steps[n]…, line n:` entries) wraps inside card 3 without horizontal overflow — check in the screenshot step.
- Light theme: the segmented control's active half stays distinguishable — check in the screenshot step.
- Choosing WARNO while the catalog loads keeps "Copy AI brief" disabled (existing unit test; must still pass).

---

### Task 1: Card 3 holds the paste field; segmented brief picker

**Files:**
- Modify: `src/ai-panel.ts` (the `return h('div', { className: 'ai-panel' }, …)` block and the `kindButtons` class)
- Modify: `src/styles.css:293-318` (AI panel rules)
- Test: `tests/ai-brief.test.ts` (`describe('Build with AI panel')`)

**Interfaces:**
- Consumes: `aiPanel(onOpen, loadWarno)` unchanged.
- Produces: nothing new; DOM order inside `.ai-panel` changes only.

- [ ] **Step 1: Write the failing test** in `describe('Build with AI panel')`:

```ts
it('keeps the paste field, upload, validate and result in step 3', () => {
  const el = mount();
  paste(el, JSON.stringify(minimalExample()));

  const step3 = el.querySelectorAll('.ai-step')[2];
  expect(step3.querySelector('textarea[aria-label="Paste preset JSON to validate"]')).not.toBeNull();
  const labels = [...step3.querySelectorAll('button')].map((b) => b.textContent);
  expect(labels).toEqual(expect.arrayContaining(['Upload .json', 'Validate & preview', 'Open in builder']));
});
```

- [ ] **Step 2: Run it and see it fail**

Run: `npx vitest run tests/ai-brief.test.ts -t "step 3"`
Expected: FAIL (`textarea` not found in step 3).

- [ ] **Step 3: Implement** in `src/ai-panel.ts`: pass the field head (`label` + `upload` + `fileInput`), `box`, the Validate row (`validate` + trust note) and `result` as extra children of `step(3, …)`, after the paragraph and `stepStatus`; remove them from after the `ol`. Change the kind buttons' class from `'secondary small'` to `'small'`. Update step 3's paragraph to "Paste the JSON it returns here, then validate. Nothing is uploaded." (the field is no longer "below").

- [ ] **Step 4: CSS** in `src/styles.css`:
  - `.ai-steps`: `grid-template-columns: repeat(2, minmax(0, 1fr))`; new rule `.ai-step:last-child { grid-column: 1 / -1; }`. Keep the ≤ 52rem single-column rule.
  - `.brief-kind`: `display: inline-flex; gap: 0; padding: 2px; border: 1px solid var(--line); border-radius: 999px;`. Its buttons: transparent background, no border, `border-radius: 999px`, `color: var(--muted)`. `[aria-pressed='true']`: `background: var(--surface); color: var(--text); box-shadow: inset 0 0 0 2px var(--primary)` (replaces the current filled-primary rule at line 317).

- [ ] **Step 5: Run unit tests and type check**

Run: `npx vitest run` and `npx tsc --noEmit -p .`
Expected: all pass, no type errors.

- [ ] **Step 6: Run the AI e2e tests**

Run: `npm run test:e2e -- e2e/ai.spec.ts`
Expected: all pass.

- [ ] **Step 7: See it in the running app** (`npm run dev`): screenshot the AI tab at 1440px (dark and light, empty and with a validation error list) and at 390px; check the Review Focus items. Save the desktop before/after as `docs/ux/mockups/ai-result.png`.

- [ ] **Step 8: Commit**

```bash
git add src/ai-panel.ts src/styles.css tests/ai-brief.test.ts docs/superpowers/specs/2026-12-04-ai-tab-layout-design.md docs/superpowers/plans/2026-12-04-ai-tab-layout.md
git commit -m "feat(ai): put the paste field in step 3 and make the brief picker a segmented control"
```
