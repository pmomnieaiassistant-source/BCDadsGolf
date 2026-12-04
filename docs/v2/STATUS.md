# The Press V2: build status and what needs the owner's approval

Last updated: 2026-12-04. Branch `claude/confident-franklin-tpm57t`. Code in `v2/`; nothing here is deployed.

## How to run it

```
cd v2
npm install
npx vitest run          # unit tests (domain, games, rounds, challenges, auth rules)
npx tsc -b              # type check
npm run dev             # http://localhost:5173/#/play   and   #/design-lab (dev only)
npx vite build          # static build in v2/dist
```

The database tests need PGlite: `PGLITE_DIR=/path/to/node_modules/@electric-sql/pglite npx vitest run tests/db`.
Without it they are skipped, not failed. The browser walk-through is `tests/e2e/flow.cjs` (see the comment at its top).

Counts at this commit: 81 tests (72 unit, 9 real-Postgres), type check clean, build clean. The phone-width
walk-through (setup, guest, game, scoring, card, standings, finish, reload) passed with no console errors and no sideways scroll.

## What is built

| Area | Where | State |
|---|---|---|
| Golf core: handicaps (plus, 9-hole, allowance), stroke allocation, layouts, slash holes, scores, match engine | `src/domain/golf` | Done, tests use V1's hand-worked numbers |
| Games: match, stroke, skins, Nassau with presses, Stableford, Vegas, Wolf, Snake (points only) | `src/domain/games` | Done; picker explains why a game is unavailable |
| Round: one gross per player and hole, audited, idempotent commands, games on part of a round, finish review | `src/domain/round` | Done |
| Local backend (IndexedDB), offline outbox | `src/data` | Done; the server backend is not written yet (needs the staging project) |
| Screens: Play, setup, Hole, Card, Games, Standings, Finish, Home | `src/screens` | Done for solo and casual rounds on one phone |
| Cross-course pairing, sealed async match, round robin, standings, bracket | `src/domain/competition` | Engines done and tested |
| Challenges: offer, counter, accept, mutual change, declare, result, expiry | `src/domain/competition/challenge.ts` | Engine done; inbox screens not yet |
| Ghost player from a past round (pool with reasons, seeded draw, read-only, reveal after each hole) | `src/domain/ghost`, round screens | Done; in the design lab, flag off |
| Sealed chase screen, cross-course card | `src/screens/Match.tsx` | In the design lab |
| Invitation-only membership (SQL, row level security) | `v2/db/migrations` | Done, 9 tests on real Postgres |
| Sign in, forgot password, accept invitation, check email, new password, suspended | `src/screens/Auth.tsx` | In the design lab against a fake |
| Design lab with synthetic fixtures | `#/design-lab` (dev only) | Round states, ghost, auth, chase, cross-course |

Feature flags (`src/app/flags.ts`) keep ghost play, challenges, sealed play, cross-course, tournaments, championships,
Feed, AI notes and wagering **off**. Wagering has no code path at all.

## Not built yet

Ghost setup screens (the engine is done), simulated golfers, challenge inbox screens, Feed, tournaments and championship screens, course library editing, round import, voice journal, the
Supabase backend adapter, the service worker and offline caching of the app shell, artwork. Real fonts are not
bundled yet (the app uses serif fallbacks, so it makes no external font requests).

## Needs your approval before anything goes live

None of these has been done, and none will be without a clear yes in the chat for that exact step.

1. **A new Supabase project for V2 staging.** V2 uses a fresh database (`press` schema). It must not share the V1 project.
2. **Auth settings on that project:** email and password on, public sign-ups **off**, email confirmation on, a
   short recovery link expiry. Without sign-ups off, the database still gives an uninvited account no access, but
   it is cleaner to block it at the door too.
3. **Create the empty member and invitation tables** on the staging project (the setup script
   `v2/db/migrations/20270101000000_identity.sql`). This moves no one: V2 starts fresh and every member joins by
   invitation (owner's decision, 2026-12-04). The script lives outside `supabase/migrations` on purpose, so the
   existing `Database migrate` workflow can never apply it to V1.
4. **Bootstrapping the owner account** (one server-side call, `press.bootstrap_owner`, with your verified email).
   It works once and refuses after that.
5. **An invitation email sender** (an edge function that sends the link). Until then an admin can copy the link.
6. **A build and deploy workflow for `v2/`** to a separate Pages path or domain. V1 stays as it is.
7. Later, separately: the rounds and competition tables, turning on each flagged feature, and any real-member data.

## Open questions for you

- Leaderboard direction: the spec asks to confirm whether head-to-head summaries list the trailing player first.
  The app currently lists the leader first in standings and keeps each course in its natural order on cross-course cards.
- Tie in a challenge: the terms offer "halved" or "playoff". How should a playoff work (sudden death on the next
  hole, or a replay)?
- Slash holes and ratings: in V2, choosing the longer par for a round does not yet change the course handicap.
  V1 used the long layout's rating when one was recorded. Keep that rule?
