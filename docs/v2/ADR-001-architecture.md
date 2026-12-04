# ADR-001: The Press V2 architecture

**Status:** accepted for the V2 build (proposal; nothing here is deployed). **Date:** 2026-12-04.
**Context:** `docs/THE_PRESS_V2_REBUILD_SPEC.md` asks for a clean-sheet rebuild with a fresh database, invitation-only email-and-password membership, the approved 2027 deck aesthetic, and gated advanced competition. The legacy app (repository root) stays live and untouched.

## Decisions

1. **Location.** V2 lives in `v2/` in this repository, with its own `package.json`, lockfile, tests and build. Nothing in the repository root (the live app) imports from it or is changed by it. Docs live in `docs/v2/`.
2. **Stack.** TypeScript (strict) + React 19 + Vite, static build, hash routing (deep links survive reloads on GitHub Pages subpaths; `PRESS_BASE` sets the base path). Pinned exact dependency versions, `package-lock.json` committed. Tests: Vitest for domain, data and contract tests; Playwright (pre-installed Chromium) for browser journeys.
   - Why not keep plain JS like V1: the spec's domain (versioned game formats, sealed projections, pairing, schedules) benefits from types at every boundary, and the owner asked for a deliberate modern stack. Why not a heavier framework: no server rendering is needed; the app is a PWA served as static files.
3. **One canonical domain.** `v2/src/domain/**` is pure TypeScript: no clock, network, DOM or randomness (seeds and times are inputs). The browser and the server command layer import the same modules. Supabase Edge Functions (Deno) can import these files directly, so there is one implementation of every scorer.
4. **Data boundary.** Screens never touch storage. They call a `PressBackend` interface (`v2/src/data/backend.ts`) made of *commands* (createRound, setHoleScore, ...) and *queries* that return actor-specific projections. Two implementations:
   - `LocalBackend` (built now): runs the same command handlers in the browser against IndexedDB (in-memory in tests). Used for the design lab, demos and offline play. **It is not a security boundary**: concealed competition is only demo-quality here and is labelled so.
   - `SupabaseBackend` (proposal): the same commands as Postgres functions / Edge Functions over the fresh V2 schema in `v2/supabase/migrations/`, with RLS. Not connected to any live project until the owner approves a new project and its migrations.
5. **Auth.** Supabase Auth with email + password, public sign-up disabled, membership only by redeeming a single-use invitation (hashed token) through a server function. Being signed in grants nothing without an active `member` row. The schema and its access rules are tested on real Postgres (PGlite) before any live use.
6. **Sealed competition** (asynchronous challenges, cross-course) is server-authoritative: the hidden card lives only in a service-only table, and every response is built by an explicit allow-list projection. Contract tests plant sentinel scores and assert they never appear in any response for the wrong actor.
7. **Feature flags** are a typed table (`v2/src/app/flags.ts`) read from server config in production; in the local backend they come from the design-lab settings. Flags gate features, never authorization.
8. **Look.** Design tokens on `:root` from spec §3.2 (paper, card, ink, rule, green, gold, rust). Light only, like V1. Fonts: system serif stack until licensed local font files are added (no runtime font CDN). Illustrations are art slots with a manifest so the later ChatGPT visual pass can swap art without touching logic.
9. **Money.** No wagering in V2's first build: stakes stay null, points and bragging rights only (spec §14.4).

## Consequences

- Deploying V2 later needs: a new Supabase project (owner), its migrations run (owner approval), a Pages build step for `v2/` (owner approval; a workflow that builds and publishes `v2/dist`). Until then V2 runs locally (`npm run dev` in `v2/`) and in tests.
- The legacy golf math (`golf.js`, `press-match.js`) is the regression reference; V2 ports and generalises it (any hole scope, signed strokes) with the old hand-worked cases kept as tests.
