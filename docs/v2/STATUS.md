# The Press V2: build status and what needs the owner's approval

Last updated: 2026-12-04. Branch `claude/confident-franklin-tpm57t`. Code in `v2/`. **Nothing here is deployed**,
no live database has been touched, and V1 is unchanged.

## How to run it

```
cd v2
npm install
npx vitest run          # every test (the database tests need PGlite, see below)
npx tsc -b              # type check
npm run dev             # http://localhost:5173/#/play   and   #/design-lab (dev only)
npx vite build          # the app, as static files in v2/dist
npm run build:edge      # the two server functions, bundled in v2/dist-edge
```

The database tests run on an in-process Postgres (PGlite 0.6.0), installed outside `package.json`:
`PGLITE_DIR=/path/to/node_modules/@electric-sql/pglite npx vitest run`. Without it they are skipped, not failed.
The browser walk-through is `node tests/e2e/flow.cjs` (screenshots go to the system temp folder, never the repo).

The GitHub workflow **V2 build and test** (`.github/workflows/v2-build.yml`) does all of the above on GitHub. It is
started by hand only, reads the code and nothing else: no secrets, no database, no deploy. It keeps the built app
and functions as a download for 14 days.

**Counts at this commit:** 153 tests in 19 files (110 unit, 43 on real Postgres), type check clean, app build
clean, function build clean. The phone-width walk-throughs (round from setup to finish and reload; course editor,
past rounds, notes, Home, Feed and the follow view; the Club admin screen) passed with no console errors and no
sideways scroll.

## What is built

| Area | Where | State |
|---|---|---|
| Golf core: handicaps (plus, 9-hole, allowance), stroke allocation, layouts, slash holes, scores, match engine | `src/domain/golf` | Done; tests use V1's hand-worked numbers |
| Games: match, stroke, skins, Nassau with presses, Stableford, Vegas, Wolf, Snake (points only) | `src/domain/games` | Done; the picker explains why a game is unavailable |
| Round: one gross per player and hole, audited, idempotent commands, games on part of a round, finish review | `src/domain/round` | Done |
| Screens: Play, setup, Hole, Card, Games, Standings, Notes, Finish | `src/screens` | Done |
| Phone backend (IndexedDB) and offline queue | `src/data/local.ts` | Done |
| **Server backend**: the same screens against the real schema, with the offline queue replayed safely | `src/data/server.ts` | Done; tested against the SQL on real Postgres |
| **Database** (`press` schema): invitation-only members, courses, handicap history, rounds, scores, games, ghosts, challenges, sealed matches, past rounds, notes, Feed, admin reads | `db/migrations` (six files) | Done; row level security, members read only what they may, every write goes through a checked function |
| Sign in, forgot password, accept invitation, check email, new password, suspended | `src/screens/Auth.tsx` | Done; wired to Supabase sign-in |
| Installable app that opens with no signal and updates safely | `public/`, service worker | Done |
| **Compete server function** (challenges and sealed matches) behind one checked door | `server/compete.ts`, `server/http.ts` | Done; tested over HTTP against real Postgres |
| **Invite server function**: an admin invites by email; the link works once, for 7 days, for that address only | `server/invite.ts` | Done; the link never leaves the server except in the email |
| **Club admin** (`#/home/club`, admins only): invite, answer requests to join, resend or cancel invitations, suspend or restore members; the owner can make or remove admins | `src/screens/Club.tsx` | Done |
| Course editor: add a course, add a tee to an existing course (a new version, so played rounds keep theirs) | `src/screens/CourseEditor.tsx` | Done; it never guesses a missing value |
| Past rounds: add one by total or hole by hole, with where it came from; a warning when it looks like one already saved | `src/screens/Import.tsx` | Done |
| Home: profile, handicap index history, your stats (18 and 9 holes counted apart, partial rounds not averaged), round history with year and course filters, round detail | `src/screens/Home.tsx` | Done |
| Private round notes (a pencil on the Hole screen and a Notes tab; only you can read them; they queue with no signal) | `src/components/Journal.tsx` | Done; typed notes only (the AI reading of notes is a later step, flag off) |
| Feed: club rounds, live and finished, with a read-only follow view | `src/screens/Feed.tsx` | Done; **flag off**. Private rounds and sealed matches never appear |
| Ghost player from a past round (pool with reasons, seeded draw, read-only, revealed hole by hole) | `src/domain/ghost`, setup | Done; **flag off** |
| Compete: challenge inbox, offer, counter, accept, declare, sealed chase, cross-course card | `src/screens/Compete.tsx`, `Match.tsx` | Done; **flag off** |
| Season standings, fixtures and knockout bracket | `src/domain/competition`, `src/screens/Season.tsx` | Engines and views done; **flag off** |
| Design lab with made-up golfers | `#/design-lab` (dev builds only) | Every screen above in its states |

Feature flags (`src/app/flags.ts`) keep ghost play, challenges, sealed play, cross-course, tournaments,
championships, Feed, AI notes and wagering **off**. Wagering has no code path at all.

## Not built yet

- Feed chat and reactions (the Feed shows rounds only).
- AI reading of round notes, Coach and round summaries.
- Simulated golfers, championship screens, the season admin (creating a season and entering fixtures).
- Scorecard photo scan for courses and past rounds.
- Bundled fonts (the app uses serif fallbacks, so it makes no outside font requests) and final artwork.

## Known limits

- The ghost's random draw is seeded on the phone. Fine for friendly play; a challenge never uses it.
- If two phones change the same hole at once, the last one wins. Every change is kept in the audit history.
- The server's ghost pool uses app rounds only; past rounds added by hand are ghosts on the phone backend only.
- A sealed match's first poster can reopen their round. The sealed card they posted is what the match uses.
- On a long Hole screen the pencil button can sit over content while scrolling; a spacer clears the end of the page.

## Needs your approval before anything goes live

V2 uses the **existing Supabase project** (owner's decision, 2026-12-04: V1 is to be retired and rebuilt, so no
second project). V2 lives in its own `press` schema next to V1 and does not touch V1's tables, functions or
migration history. Each step below waits for a clear yes in the chat for **that exact step**.

1. ~~A new Supabase project~~: not needed (decision above). The `V2 staging project` job stays unused.
2. **Create the V2 tables** with the `V2 database` job (`.github/workflows/v2-db.yml`). It runs the six files in
   `v2/db/migrations` in one transaction, then records them in `press_meta.applied_files`:
   identity (`20270101000000`), rounds (`…010000`), compete (`…020000`), app reads (`…030000`),
   history (`…040000`), admin (`…050000`). They create empty tables and move no one: V2 starts fresh and every
   member joins by invitation. **Done 2026-12-04** (approved in the chat): rehearsed with a rollback, then applied; all six files are
   recorded and a later check shows nothing waiting.
3. **Let the app reach V2:** add `press` to the schemas the project's API serves (now `public, graphql_public`).
   Adding one does not change what V1 sees. **Done 2026-12-04** (approved in the chat): the API serves
   `public, graphql_public, press`; a signed-out visitor still gets "permission denied" on V2's tables.
4. **Sign-in settings:** add the V2 app's address to the allowed redirect addresses. Public sign-ups stay **on**
   while V1 is in use (V1's join screen needs them; V2 already refuses anyone without an invitation) and go off
   when V1 is retired.
5. **An email service for invitations.** Supabase's built-in email only reaches the Supabase team's own
   addresses, a few an hour, so invitations need a real sender (custom SMTP).
6. **Make you the owner** (one server-side call, `press.bootstrap_owner`, with your email). It works once and
   refuses after that.
7. **Deploy the two server functions**, `compete` and `invite`, with `PRESS_APP_ORIGINS` (the V2 app's address,
   for the browser check) and `PRESS_APP_URL` (where the invitation link points). Invite uses the platform's own
   service key only to send the email; that key is never in the repo or the app.
8. **Publish the V2 app** at its own address.
9. **Retire V1**: switch off its app and functions, then (separately, and only with a yes for that exact change)
   remove its data. The owner's 37 GHIN rounds are kept in `data/rounds/paul-ghin.csv` and can be added to V2 as
   past rounds first.
10. Later, one at a time: turning on each flagged feature.

## Open questions for you

- **Leaderboard direction:** the spec asks whether head-to-head summaries list the trailing player first. The app
  lists the leader first in standings and keeps each course in its natural order on cross-course cards.
- **A tied challenge:** the terms offer "halved" or "playoff". How should a playoff work: sudden death on the
  next hole, or a replay?
- **Slash holes and ratings:** choosing the longer par for a round does not yet change the course handicap in V2.
  V1 used the long layout's rating when one was recorded (and an estimate otherwise). Keep that rule?
