# End-to-end suite: every case, through the UI — design

Replaces the test list and approach of `2026-12-01-e2e-tests-design.md`. Its tooling, ports and CI sections still apply
except where this document changes them.

## Intent

A push to `master` deploys straight to GitHub Pages. Unit tests run in happy-dom and have missed real-browser bugs, and
the newer features (captains join, coin flip, blind picks, picked tiles, whole-pool sections) depend on several browsers
interacting through Firestore, which no unit test exercises. The user wants every case in the specs and README covered
by real-browser tests, and any failure to block the deploy.

## Goals

- Cover the corner cases of every user-facing feature in the README and the feature specs (list below), not only the
  main paths.
- **Everything through the UI** (the user's choice): no test seeds Firestore directly. A room test gets its preset by
  building and saving it in the Preset builder (or by picking a built-in), then opens the room link in real browsers.
- One suite, `npm run test:e2e`, run on every pull request and before every deploy; any failure blocks the deploy.
- Runnable locally with one command, alongside a running `npm run dev`.

## Non-goals

- The real Firebase project, anonymous auth against real Firebase.
- Visual regression (screenshots compared pixel by pixel), mobile layouts, browsers other than Chromium.
- The AI paste box's external links (ChatGPT/Claude/Gemini) — only that they exist.

## Anti-goals

- Flaky tests: a deploy blocked for no reason. Wait on visible state only, never fixed sleeps, except where real time is
  the thing under test (timers, the 15 s forfeit), and then wait on the visible result with a timeout.
- Tests that write to the real Firebase database.
- Faking clocks in the browser: the rules judge timeouts and the forfeit by server time (`request.time`), so a faked
  browser clock would make the rules refuse the auto moves. Real time is used, with short timers (1–2 s) set in the
  builder.

## Approaches

1. **Seed small presets into the emulator, drive rooms through the UI.** Fast and precise. Not chosen: the user wants
   the full path exercised.
2. **Everything through the UI (chosen by the user).** Every room test builds its preset in the builder first. Most
   realistic; a broken builder fails many room tests, and the suite is slower. Mitigation: the preset-building steps
   live in one shared helper, the builder has its own focused tests, and Playwright runs files in parallel.
3. **Built-in presets only.** Rejected: 30 s timers, and cases such as exhausted pools or `pauses.between` are not
   reachable.

## Design

### Tooling (from the Dec 1 design, unchanged)

- `@playwright/test`, Chromium only, tests in `e2e/`, `playwright.config.ts`, `npm run test:e2e` (not part of
  `npm test`).
- The script wraps Playwright in `firebase emulators:exec` (Firestore + Auth, offline `demo-*` project) on its own
  ports (e.g. Firestore 8180, Auth 9199, Vite 5174) via a separate firebase config; `src/firebase.ts` reads the ports
  from env vars, defaulting to 8080/9099, so `npm run dev` is unchanged and both can run at once.
- Traces kept on failure, one retry in CI only. Each multi-browser test uses separate browser contexts (separate
  anonymous uids); a "reload" reuses the same context.

### Shared helpers

- `buildPreset(page, spec)`: fills the builder (name, steps with team/action/pool/count/timer/pause/blind/random/
  restrict, pools with scope and items pasted via `Paste list`, tagging) and presses Save; returns the room link from
  `Create room`. Every room test uses it.
- `joinAsCaptain(page, name)`, `watch(page)`, `pickSides(page, team)`, `readyUp(page)`, `act(page, item)` (select +
  Confirm), so tests read as the draft does.

### Cases

**Launcher and shell**
- Tabs switch; active tab marked. Built-in list grouped; selecting a card updates the preview (bans/picks per team,
  timer, steps).
- Create room from a built-in lands in the lobby; Edit copy opens it in the builder.
- Recently used chips appear after using a preset, keep the last 3, survive reload.
- Settings menu: width (Compact/Wide/Full) and dark mode persist across reload and apply before first paint (no flash
  of the other theme on load).
- Bad routes (`#room/x/builtin-missing`, `#preset/unknown`, a garbled `#<code>`) show the error box with a back link.

**Preset builder**
- Create a preset from scratch: name, steps, a pool with pasted items; save; status goes Unsaved → Saved just now.
- Step editing with real clicks and typing (the focus bug that motivated the e2e suite): every step field can be focused
  and edited; reorder by drag handle and arrows; duplicate; remove.
- Quick fill: Alternate A/B, Mirror, Repeat ×N.
- Warning when a step needs more items than its pool holds; Save disabled with the reason shown for an invalid preset.
- Pools: one open at a time; filter; pagination at 50 rows; edit a row (id, name, tags, image); Import JSON and CSV
  (existing ids skipped); Export copies JSON; iconSize chip.
- Tag values section: image link with preview; non-https link rejected.
- Draft-order timeline reflects steps; clicking a chip scrolls to the step.
- Preset JSON: Copy JSON; Edit raw with invalid JSON shows the error and keeps the form; valid JSON replaces the form.
- Reset returns to the last saved version; Load from built-in.
- Copy preset link: short `#preset/<id>` while matching the saved version, long `#<code>` after an unsaved edit; both
  open the same preset in a fresh browser.
- Saved preset opened by another browser: can be viewed and edited as a copy, but saving there creates a new preset
  (the original's owner stays the only one who can update it).

**Build with AI**
- Copy brief, View brief, Download JSON example.
- Paste valid JSON → `✓ Valid — N teams, N steps`, opens in builder; invalid JSON → errors with paths and line
  numbers; Upload .json and drop.

**Lobby: joining**
- Join as captain is disabled until a name is entered; Watch works without a name.
- Two captains join; a third visitor sees "2 captains joined" and can only watch.
- A watcher and a free captain slot: see "When a test disagrees with the spec".
- Reload keeps a captain's place (same uid); closing a tab is not leaving.
- Leave before sides are settled: the slot frees, the next joiner becomes second captain.
- Leave after sides are settled: the remaining captain keeps their side; the next joiner takes the free seat directly;
  people already watching stay watchers.
- The room link is the same for everyone; Copy link works.

**Lobby: sides**
- Pick sides by hand: either captain clicks Team A/B, the other gets the other side; both browsers and a spectator see
  it; spectators see "Captains are settling sides" before.
- Ready appears only after sides are settled; draft starts when both are Ready; Not ready undoes.
- Coin flip, full: propose → other accepts → auto reveal → coin animation for both captains and spectator → winner
  chooses a side → seats assigned → Ready.
- Winner choosing the other side swaps seats correctly; the loser has no side buttons.
- Proposer cancels; accepter declines → back to the normal lobby.
- Flip after a hand pick ("Ask for a coin flip") overrides the hand-picked sides; proposing clears both Ready flags.
- Ready disabled while a flip is pending.
- Only one flip per lobby: no propose button after one was accepted.
- Forfeit: the proposer closes their browser after the accept; the countdown is visible to everyone, and after 15 s the
  accepter wins without a spin.
- Leaving before acceptance clears the flip; an accepted flip survives leaving.
- The flip winner cannot Leave before choosing; if the winner closes the tab, others see "Waiting for {winner} to choose
  a side", and the winner reopens the link and chooses.
- A browser that loads an already-decided flip shows the static result, not the animation.

**Drafting**
- A short draft runs to the end with two captains and a spectator: turn text, timer, history, timeline and pool update
  in all three; results appear.
- Two-click picking: select then Confirm; the opponent and spectator cannot act (buttons disabled, not their turn).
- Pool scopes: `global` pick removes the item for both; `shared` pick removes it only for the picker; `exclusive` for
  both; bans remove for both.
- Picked tiles stay in place with YOUR PICK / OPPONENT PICK / A PICK / B PICK badges; a shared-pool item the opponent
  picked stays clickable; a mirror pick shows both badges.
- Exhausted pool: turns that have nothing to pick are skipped.
- Tags: a `choose` step; with two values and `sameTag: forbid`, the opponent gets the other one automatically and their
  choose turn is skipped; `restrict: tag` limits picks to the team's side and bans to the opponent's.
- Whole-pool sections on tag-restricted steps: two sections, the captain's ban side first and fixed across steps,
  "this step" clickable, "not this step" greyed and unclickable; spectators see the step's side first; tabs and filter
  apply to both; before a side is chosen the board is as before.
- Filter box and group tabs; "No items match the filter."
- Random tile: last in the grid, disabled when not your turn, resolves to an available item, marked random in history
  and timeline; not shown on choose steps.
- Timers: a 1–2 s timer runs out → the selected item is committed; with nothing selected a random available one is.
  Works when only the opponent's browser is connected.
- Pauses: `pause: N` seconds before a step; `pause: "ready"` waits for both captains; `pauses.between` shows
  "Waiting for both captains to confirm" after each pick.
- Blind picks: hidden from the opponent and spectator (board, history, timeline, picked badges, sections) until the
  reveal point; revealed to all after it (`reveal: "end"` and `reveal: <step>`); the blind turn's timer is resolved by
  the picker's browser.
- Captain reload mid-draft keeps the seat and the turn; a spectator joining mid-draft sees the current state.
- Captain names appear in the room line and history.

**Results**
- Results view after the end, for captains and spectators; "Drawn at random" marks; a blind pick whose picker never
  returns shows "Not revealed"; Copy result image.

**Out of scope here: connection lost.** The app shows "Connection lost… Reconnecting…" only when the Firestore
listener reports an error, which the SDK does not do on a network drop (it serves cache and retries silently), so a
test would fail on today's app. A real offline indicator is its own later feature (user's decision).

### Speed and stability

- Short timers (1–2 s) and small pools everywhere except the forfeit (fixed 15 s by the rules).
- Files run in parallel (one worker per CPU in CI); each test uses its own room and preset, so tests share nothing.
- Expected CI time: a few minutes. The CI job retries a failed test once; a test that only passes on retry is reported
  as flaky in the job summary so it gets fixed instead of ignored.

### CI (from the Dec 1 design)

`pages.yml` also runs on pull requests; the build job adds Java (Temurin 21) and Chromium, runs `npm run test:rules`
and `npm run test:e2e` before the build, uploads the Playwright report on failure, and deploys only for pushes to
`master` when everything passed.

### When a test disagrees with the spec

The tests assert what the specs and README say. If the app does something different, the test is not bent to match.
The user's decision:
- While building, keep a running list of every mismatch (test, spec line, what the app does).
- Before merging, bring the whole list to the user; for each one they rule whether the app or the spec/test is wrong,
  and it is fixed accordingly (app fixes go through TDD as usual).
- The suite reaches CI green only after that; from then on any failure blocks the deploy. No `test.fail()` / `fixme`
  left behind.

One already seen: the captains spec says a watcher stays a watcher, but the lobby offers "Join instead" while a slot is
free.

### Branch

A new branch from `origin/master` (which already contains captains join, coin flip, picked tiles and whole-pool
sections; it equals `coin-flip`). The `pages.yml` changes and the `src/firebase.ts` port env vars land on it too.

## Left to the builder

- Exact ports and env var names; selectors (prefer roles and accessible names; add `aria-label`s where the app lacks
  them).
- How tests are split into files and how presets are described to `buildPreset`.
- Whether rules tests and e2e share one emulator start in CI.
- How the connection-loss test cuts the connection (route blocking or emulator offline).
