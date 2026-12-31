# BanPick

[![Support me on Ko-fi](https://img.shields.io/badge/Ko--fi-Support%20me-ff5e5b?logo=ko-fi&logoColor=white)](https://ko-fi.com/dotspy)

A generic pick/ban draft platform. A draft is described entirely by a **preset** (JSON). The WARNO draft is one built-in preset; there is no game-specific engine code.

## Support

BanPick is free and open. If it saves your community some drafting headaches, you can [support me on Ko-fi](https://ko-fi.com/dotspy).

## Modules

| Module | Responsibility |
| --- | --- |
| `src/model.ts` | Preset and draft types (no logic) |
| `src/schema.ts` | Preset validation (zod), field-path errors; single source of truth for builder, import and load |
| `src/turns.ts`, `src/rules.ts`, `src/draft.ts` | Engine: step expansion, availability and tag rules, turn/timer/pause state machine, replay verification |
| `src/builder/` | Builder UI: pure edit operations (edit.ts), soft step warnings (check.ts), the two-lane draft order (order.ts), share-link codec, DOM view |
| `src/timeline.ts` | Timeline view shared by the builder preview and the room: every turn in order, marked done, current, skipped or upcoming, with who acted and what was chosen (blind picks stay hidden until reveal) |
| `src/width.ts` | Page width control (Wide by default; Compact = the original narrow layout; Full): the header "Width" select saves the choice in localStorage; `index.html` applies it before first paint. `#app` uses the `--app-max` token, so pools add columns and the room, timeline and builder grow with the window. Mobile (<=40rem) is unchanged |
| `src/theme.ts` | Dark (default) and light theme: the header "Dark mode" toggle (`aria-pressed`) saves the choice in localStorage; an inline script in `index.html` applies it before first paint. Colours are tokens in `src/styles.css` (`:root` = dark, `:root[data-theme='light']`) |
| `src/persist/` | Documents, store port and use cases, Firestore adapter |
| `src/warno/` | WARNO data and the function that turns it into presets |
| `firestore.rules` | Security rules for `presets` and `drafts` |

The engine depends only on the `Preset` type. Nothing outside `src/warno/` knows about WARNO.

## Preset format

```jsonc
{
  "version": 1,
  "name": "My draft",
  "tagging": { "assignment": "chosen", "tag": "side", "values": ["nato", "pact"], "sameTag": "forbid" },
  "pools": {
    "maps": { "items": [{ "id": "m1", "name": "Hill", "image": "https://example.com/hill.png" }] },
    "divisions": { "scope": "shared", "items": [{ "id": "d1", "name": "1st Armored", "tags": { "side": "nato" } }] }
  },
  "steps": [
    { "team": "A", "action": "ban", "pool": "maps", "count": 2, "timer": 30 },
    { "team": "A", "action": "choose", "tag": "side", "count": 1 },
    { "team": "B", "action": "pick", "pool": "divisions", "count": 1, "restrict": "tag", "blind": true, "reveal": "end" }
  ],
  "pauses": { "between": false }
}
```

## Rules

- **Steps** are expanded into single-action turns (`count: n` becomes n turns). Actions are `pick`, `ban` and `choose` (choose a tag value).
- **Pools** have a scope. A ban always removes the item for both teams. `global` (default): a pick removes the item for everyone too. `shared`: a pick removes the item for the picker only. `exclusive`: a pick removes the item for both teams. The WARNO division rule (shared by default, exclusive for the World Championship and 1v1 Best of 3 presets) is expressed this way.
- **Tags** are attached to items. Assignment is `chosen` (a team picks a value in a `choose` step), `fixed` (a value per seat), or `none`. With `sameTag: "forbid"` the opponent cannot choose the value already taken; with two values the opponent gets the other one automatically and their choose turn is skipped. Tags are derived from history, never stored.
- **`restrict: "tag"`** limits a step to items carrying the tag value of the team that owns the choice. For a ban on a non-global pool that is the opponent.
- **Timers**: `timer` seconds per turn; on timeout the selected item (or a random available one) is chosen automatically.
- **Pauses**: `pause` is seconds before the step, or `"ready"` to wait until both captains confirm. `pauses.between` adds a confirm gate after each pick.
- **Images** are optional `https` URLs per item. A broken image falls back to the item name. A pool can set `iconSize` (`"small"` | `"medium"` | `"large"`, default `medium`) to size its icons in the pool buttons, history and timeline (the builder's item table always uses small thumbnails); the WARNO presets use `large` for maps. Presets without the field stay valid. Tag values can have icons too: `tagging.images` maps a value (e.g. `nato`) to an https URL, shown on the choose buttons, history and timeline; the WARNO presets use `sides/nato.png` and `sides/pact.png` from the icons repo. The builder shows a "<tag> values" section with an image-link field and preview per tag value (any tag, any values; a preset has one tag group), validated as https by the schema. Long labels wrap inside their tile.
- **Blind picks**: a `blind` pick stays secret from the opponent and spectators until `reveal` (`"end"` or a step index). Allowed in any pool scope; see [Blind picks are secret](#blind-picks-are-secret).
- **Launcher**: a one-line hint under the title, then three tabs (active tab underlined): "Quick Start", "Preset builder" (the builder lives in its own tab; Edit copy and the AI paste box switch to it) and "Build with AI". The presets tab is a two-column layout: radio-style cards on the left, grouped under their headings (generic and WARNO), each with a bold name, a muted second line (the details from the name, then total bans and picks) and a tag (MOBA, WARNO, Generic); a preview of the selected preset on the right (bans and picks per team, timer, every step in order). "Start draft" (filled) and "Edit copy" (ghost) sit in the preview above the collapsible draft order. A preset's address (`#preset/<id>`: the builder's address after Start draft, and the room's Edit preset link) opens the Preset builder tab with that preset loaded, also listed in Quick Start as the Shared card; starting an unsaved shared preset saves it before opening a room and reuses that reference for the same content during the launcher session. Edits to the shared copy update its card and preview; changed content is saved as a separate preset, never over the original. On phones the preview follows the list and is brought into view when a card is selected. "Recently used" lists the presets of the last 10 drafts this browser opened (localStorage `banpick-recent-drafts`, recorded when a room page opens; entries older than 92 days drop off), one row per preset, newest first, three shown until "Show all": the name opens the latest room of that preset, a muted line shows how many drafts, your side in the latest one and when, and Start opens a new room with that preset. The newest draft's built-in preset is selected by default when available; shared links take priority, and otherwise the first preset is selected. The header keeps Width and Dark mode in one settings menu (the sliders icon).
- **Preset builder** (launcher tab): two columns on wide screens. Left: General (name, `Pause between steps` switch), then Steps, then Pools. Steps are one-line summaries (`#4 · Team B · ban 1 from maps · 30s · blind`); click one to edit it, or use the drag handle, arrows, duplicate and remove. `Quick fill` (a closed disclosure above the steps; it stays open once opened) appends alternating A/B steps (`Alternate A/B`), a swapped copy of the last step (`Mirror`) or N copies of it (`Repeat ×N`); a step that needs more items than its pool holds shows a warning. Pools are collapsed cards (`name · 42 items` with `Scope` and `Size` chips); only one is open at a time, showing a compact table (thumbnail, id, name, tag chips) with a filter box and 50 rows per page. Click a row to edit it (id, name, tags, image link); only one row is editable at once. `Paste list` (one name per line), `Import` (JSON array or CSV `id,name,"tag=value, …",image`; existing ids are skipped) and `Export` (copies the items as JSON) sit in the pool header. Right, sticky: the draft order as a two-lane timeline (ban red dashed, pick green; each chip shows its number and pool; hovering highlights the step, clicking scrolls to it) and a collapsed `Preset JSON (advanced)` with `Copy JSON` and `Edit raw` (read-only until you press it; valid JSON then replaces the form). A sticky bar at the bottom holds one button, `Start draft` (off with the reason when the preset has no name or has errors, and without Firebase). It saves the preset unless it is the saved version already, replaces the address with `#preset/<id>` and opens a new room in the same tab, so Back or the browser history leads to the preset again and that address shares it.
- **Build with AI** (launcher tab, advanced): three steps, 1 and 2 side by side and step 3 on a full-width row below (Copy brief with an `Any draft | WARNO` segmented toggle, paste into any AI chat with ChatGPT/Claude/Gemini links, then step 3, which holds the paste field and shows ✓ Valid — N teams, N steps after the check; Upload .json sits next to the field label and the field also takes drop, and it grows with content; `Validate & preview` shows a summary or errors with paths and JSON line numbers; `View brief` shows the text; a note says nothing is uploaded). `Copy AI brief` copies a Markdown brief (src/ai-brief.ts) for any AI chat. Its field lists come from the real zod schema (src/schema.ts), and the examples are real presets, so it cannot drift; a test fails if a schema field has no description. `Download JSON example` saves the full example, and the paste box runs the existing parsePresetJson and can open a valid preset in the builder. No backend call, no API key.
- **Random**: a pick or ban step with `"random": true` also shows a "Random" tile with a dice icon as the last tile of the options grid (disabled unless it is your turn). It resolves the turn with a random item drawn from the currently available ones (same restrictions, used-item and scope rules as a manual action). Blind picks stay hidden as usual. The history and timeline mark the entry as random. Not allowed on `choose` steps. The draw runs in the captain's browser (trusted-peer model, like timers); a timer that runs out still commits the selection or a random item as before. The builder has a "Random" checkbox per step.
- **History replay**: stored drafts are replayed through the same rules on load; an illegal history is rejected.
- Presets are validated in the builder, before saving, and again when loaded.

## Blind picks are secret

A blind pick never reaches the shared draft document. The picker's browser stores only a SHA-256 commitment of `item:salt` (a random 128-bit salt) and keeps the item and salt in its own `localStorage`; the pending choice on a blind turn also stays in that browser. Once the reveal point has passed, that browser publishes the item and salt, and `firestore.rules` accepts the reveal only if it hashes to the stored commitment, so a pick cannot be changed after the fact.

Until it is revealed, a secret pick cannot limit the opponent's options. So in any pool scope the opponent may pick the same item while it is hidden (a mirror pick); once revealed, the pool's scope applies again. Every browser replays the history with the reveals applied; a secret pick counts for the opponent only from the turn its reveal was published, so moves made while it was hidden stay legal.

Remaining limits:

- **The picker's browser has to reveal.** If it never returns, or its site data is cleared, the pick stays "Not revealed" in the results.
- **Only the picker's browser resolves a blind turn whose timer runs out**, because only it knows the team's earlier secret picks. If it is offline, the draft waits.
- **An illegal secret pick is detected, not prevented.** It shows up when revealed: browsers replaying the history flag the draft as broken, as with any other illegal move.

## Persistence and permissions

- `presets/{id}`: preset JSON string plus `ownerUid`, `createdAt`, `updatedAt`. Read by id only (no list queries). Only the creator (anonymous uid) can update; this is enforced in `firestore.rules` and in `savePreset`. Presets cannot be deleted. **Presets expire 6 months (183 days) after their last save**: `loadPreset` reports them as expired and `firestore.rules` refuses to serve them (`PRESET_TTL_MS` in `src/persist/docs.ts` and the `fresh()` helper in the rules hold the same number). Saving again renews the clock; `updatedAt` may not be set more than 5 minutes into the future. Expired documents stay in the database (there is no backend to delete them), they are only unreadable.
- `drafts/{id}`: seats are bound to the uid that claimed them. Rules check seat ownership and phase transitions; move legality is enforced by the client engine and re-verified on load. preset, 	urnTeams and recorded history are top-level fields so rules can pin them: they cannot change after creation, history grows by at most one entry per write (for the turn now playing, by that team's seat, or an auto entry once the deadline has passed), 	urnIndex only moves forward and exactly when an entry is added, and a seat sets only its own confirm flag. **Not enforceable in rules** (the state blob is opaque JSON): pool membership, tag restrictions, blind/availability legality, the other fields inside state (ready flags, selection, connected), deadline values, strict one-step turn advance (exhausted pools legally skip turns), preset name/step-count limits and tagging image links (the preset is one string; only item image links are checked to be https). A seat may also append one reveal of its own secret blind pick, accepted only if the item and salt hash (SHA-256) to the stored commit. Clients detect tampering by replaying history, they cannot prevent it. Spectators cannot advance overdue timers.
- Presets can also be shared without a database through the compressed link produced by the builder (`#<code>`).
- The Firestore **security rules are tested against the emulator**: `npm run test:rules` (89 rules tests plus 8 adapter tests in `rules-tests/`). It needs a **HotSpot JDK 21+ on PATH or `JAVA_HOME`** (for example Corretto or Temurin). OpenJ9/Semeru does not work and cannot be fixed from this repo: the emulator (v1.22.0) sizes objects in `SizeOf.isCompressedOops`, which calls `HotSpotDiagnosticMXBean.getVMOption("UseCompressedOops")`. OpenJ9 throws `IllegalArgumentException: OpenJ9 doesn't support the API`, so loading rules returns a 500 (see `firestore-debug.log`). Checked on Semeru 21.0.3 (OpenJ9 0.44); setting `-XX:±UseCompressedOops` via `JAVA_TOOL_OPTIONS` does not help. Supported: Corretto, Temurin or any other HotSpot JDK (verified on Corretto 25). The first run downloads the emulator jar. The rules tests are separate from `npm test`, which needs no Java. The Firestore adapters (`src/persist/firestore.ts`, `src/room/firestore.ts`) are now covered by emulator tests (`rules-tests/adapters.test.ts`); only a real Firebase project and anonymous auth remain untested (blocked: no project of our own is configured; see below).

### Firestore free-tier (Spark) quotas

Source: <https://firebase.google.com/docs/firestore/quotas>, read on 2026-11-04. Quotas are daily and reset around midnight Pacific time; one free database per project.

| Free quota | Amount |
| --- | --- |
| Stored data | 1 GiB |
| Document reads | 50,000 per day |
| Document writes | 20,000 per day |
| Document deletes | 20,000 per day |
| Outbound data transfer | 10 GiB per month |

Hard limit relevant here: a document is at most 1 MiB. Presets are capped at 100,000 characters by `firestore.rules`.

Rough budget (our estimate, not from Firebase): every write to a draft is pushed to each open listener and counts as one read per listener, so a draft with 2 captains and a few spectators does about 3-5 reads per write. A short draft is roughly 20-40 writes, so the writes limit allows on the order of 500-1,000 drafts per day, and reads are the tighter limit when many spectators watch. Re-check the quotas page before launch, as they can change.

## Running a draft

Open `#room/<roomId>/<presetRef>`: one link for everyone, with no seat in it. In the lobby and after the draft, a line under the title reads `Preset: <name> · Edit preset · New room with this preset`: Edit preset opens `#preset/<presetRef>` (saved or built-in), the other link a new room with the same preset; it is hidden while picking. A browser without a seat chooses Team A, Team B or Watch; a taken seat is shown as taken. Claiming is first come, first served and bound to the browser's anonymous uid, so a reload restores the seat, and a captain can leave the seat in the lobby to change it. `presetRef` is `builtin-<id>` for a WARNO preset or a saved preset id. The first opener creates `drafts/{roomId}`; each seat is bound to the browser's anonymous uid. Set `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID` and `VITE_FIREBASE_APP_ID` (for example in `.env.local`) and enable Anonymous sign-in. Above the tiles, one row of filter buttons per tag the step's items carry (for WARNO divisions `Side` and `Nation`), read from the items so new values need no code change; the first row is a joined switch and the others pills; every value stays in place, and those with no items under the rows above are greyed; tiles fade in after a filter change; and on side-restricted steps the section of the step's own side comes first. Picking is two clicks: select, then confirm; if the timer runs out the selected (or a random) item is committed by any connected browser. Captains can set their name in the form above the draft. If the live subscription errors, the room shows Connection lost… Reconnecting… and resubscribes with exponential backoff (1 s, 2 s, 4 s … capped at 30 s). Writes that fail with a transient Firestore error (unavailable, deadline-exceeded, borted) are retried up to 3 times with the same backoff; permission and validation errors are not retried. This logic is in src/room/backoff.ts and src/room/room.ts and is tested with a flaky in-memory store.

## Example presets and emulator dev mode

Built-in examples live in `src/examples/presets.json`: **Captains Mode** (A pick, B pick, A ban, B ban, fixed sides) and **Fixed sides (blind)**. For a local two-browser run, use `npm run dev` (HotSpot JDK): it starts the Firestore and Auth emulators under the offline `demo-banpick` project and runs Vite against them, so no `.env.local` is needed. Emulator data is discarded when it stops. A manual two-browser run (captain A, captain B, spectator) passed 41/41 checks for seats, turn order, timers, pauses, blind reveal and spectator view.

Known limits: captains are trusted peers, so a seat owner can forge `deadline`, `confirm` or `ready` in the state, and deadlines use client clocks (same as WARNO). The UI/UX review findings are fixed: a built-in preset launcher and a links panel with the one room link, focus kept while editing, JSON and route errors shown, a "You are Captain X" line, item images, plain-language turn text, a timer that updates without re-rendering (with `aria-live` on the turn text), labelled controls, number limits, save feedback, viewport, title and hashchange handling. Re-run in two browsers: 41/41 room checks plus 6/6 builder checks. A second UI/UX pass added a design system in `src/styles.css` (colour, type, spacing tokens; 44px tap targets; visible focus ring; seat, turn-mode, selected-item and pick/ban history styling; mobile layout), an app header, a friendly error box with a back link, visible field labels, `aria-pressed` on the selected item, and a "Room created" confirmation. Unit tests: 466 (`npm test`); rules tests: 44 (`npm run test:rules`; it can also be run against already-running emulators with `FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npx vitest run --config vitest.rules.config.ts`).

## Not verified against a real Firebase project

The adapters and anonymous sign-in (src/firebase.ts) have only run against the emulator. To verify: create a dedicated Firebase project, enable Anonymous sign-in, set the VITE_FIREBASE_* variables, deploy `firestore.rules` (`firebase deploy --only firestore:rules --project <id>`; the deployed rules must match this repo, otherwise picks and bans fail with `permission-denied`), and run a two-browser draft. Do not reuse another app's project, since deploying the rules replaces its existing ones.

## Development

```
npm install
npm test        # vitest (unit and view tests, no Java needed)
npm run build   # production build (vite build)
npm run test:rules  # Firestore rules against the emulator (needs a HotSpot JDK 21+)
npm run test:e2e  # Playwright against the emulators on their own ports (needs a HotSpot JDK 21+)
npx tsc --noEmit
npm run dev     # app with Firestore and Auth emulators (needs a HotSpot JDK 21+)
npm run dev:vite  # Vite only, no Firebase (uses .env.local if present)
```

## Deploying to GitHub Pages

`.github/workflows/pages.yml` builds and deploys the site on every push to `master` (or by hand from the Actions tab). The live URL is <https://dotspy.github.io/BanPick/>. One-time setup in the repository settings:

1. **Settings > Pages**: set **Source** to **GitHub Actions**.
2. **Settings > Secrets and variables > Actions > Variables**: add `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID` and `VITE_FIREBASE_APP_ID` with the web-app values from the Firebase console. They identify the project and are not secrets, so repository variables are fine. Without them the site builds and the builder works, but rooms and saved presets show "Firebase is not configured".
3. In the Firebase console, **Authentication > Settings > Authorized domains**: add `dotspy.github.io`, otherwise anonymous sign-in is refused from the deployed site.
4. Push to `master` (or run the workflow). The first run creates the `github-pages` environment.
5. In the Firebase console, **Firestore > Time-to-live**: create a policy for collection group `drafts` on field `expireAt` (or `gcloud firestore fields ttls update expireAt --collection-group=drafts --enable-ttl --project <id>`). Each draft gets `expireAt` 3 months after it is created, and Firestore deletes it after that time, usually within a day or two. Its room link then opens a new empty lobby. Drafts created before `expireAt` existed have no such field and are kept. Deploy the site before the rules (`firebase deploy --only firestore:rules`): the new rules refuse drafts created without `expireAt`, which an older page would still send.

The build sets `BASE_PATH=/BanPick/` (see `vite.config.ts`) so assets load under the project path; routing uses the URL hash, so no 404 fallback is needed. Serving from a custom domain means setting `BASE_PATH` to `/` in the workflow.

## Keeping WARNO maps and divisions current

The built-in WARNO presets read `src/warno/data/divisions.json` and `maps.json`. When an icon is added to [DotSpy/warno-icons](https://github.com/DotSpy/warno-icons), its `notify-banpick.yml` workflow sends a `warno-icons-updated` event here. `.github/workflows/sync-warno.yml` then runs `npm run sync:warno`, commits any new entries to `master` and starts the deploy. New entries take their id and name from the file name (`26th-infantry-division.png` becomes "26th Infantry Division"); edit the name in the JSON if it needs accents or other wording, and later syncs keep it. Existing entries are never changed or removed. The sync can also be run by hand from the Actions tab, or locally with `npm run sync:warno` (Node 24+).

One-time setup:

1. On GitHub, **Settings > Developer settings > Personal access tokens > Fine-grained tokens**: create a token with access to `DotSpy/BanPick` only and **Contents: Read and write**.
2. In warno-icons, **Settings > Secrets and variables > Actions > Secrets**: add it as `BANPICK_DISPATCH_TOKEN`.
3. If `master` here is protected, allow GitHub Actions to push to it, or the sync's commit is refused.
