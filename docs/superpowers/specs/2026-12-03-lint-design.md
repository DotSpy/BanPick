# Lint — design

## Intent
Catch bugs that strict TypeScript and the tests miss — chiefly un-awaited Firebase promises — and fail CI on them, on every pull request and on every merge to master, before the build.

## Goals / non-goals
- Goal: `npm run lint` that fails on any finding; runs in `.github/workflows/pages.yml` right after `npm ci`.
- Goal: the codebase lints clean when this lands (existing findings fixed, not suppressed).
- Non-goal: formatting (no Prettier), custom rule tuning beyond the defaults plus type-aware rules.

## Constraints
- TypeScript is 7.0.2; typescript-eslint 8.x supports only TS `<6.1`, so ESLint type-aware linting is unavailable.

## Approaches
- **oxlint + oxlint-tsgolint (picked).** Fast; type-aware rules run on tsgolint, which tracks TS 7.
- ESLint + typescript-eslint: needs a second, older TypeScript just for linting. Rejected.
- tsconfig flags only: cheap but misses floating promises and unbound methods. Kept as a complement, not instead.

## Decided
- devDependencies `oxlint` and `oxlint-tsgolint`, pinned.
- `.oxlintrc.json`: default (correctness) categories plus type-aware rules; ignores build/test output folders.
- Script `"lint": "oxlint --type-aware --deny-warnings"` over `src`, `tests`, `e2e`, `scripts` and root config files.
- CI step `npm run lint` after `npm ci`, before typecheck, tests and build.
- tsconfig gains `noFallthroughCasesInSwitch` and `noImplicitReturns`. `noUnusedLocals`/`noUnusedParameters` are left off since oxlint's `no-unused-vars` covers them.
- Fix all 16 current findings. The two floating promises (`src/ai-panel.ts`, `src/room/room.ts`) are examined individually: handle the rejection, or mark with `void` where fire-and-forget is intended.

## Left to the builder
- Exact fix for each finding, including whether a control-character regex is intentional (then a scoped disable comment).
