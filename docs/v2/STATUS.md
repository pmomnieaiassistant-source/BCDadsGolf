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

**Counts at this commit:** 206 tests in 27 files, type check clean, app build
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
| **Courses** page (Play → Courses): every club course, search by name or town, each tee's card (par, stroke index, yards, rating and slope), add a course, add or correct tees | `src/screens/Courses.tsx` | Done |
| **Games** guide (Play → Games): every game to scroll through, with who can play it and what can be set | `src/screens/GamesGuide.tsx` | Done; read from the game registry |
| **Championships** (Compete → Championships): create a season (golfers, start date, weeks, 9 or 18 holes, any course or one, handicap allowance, 2-1-0 or 3-1-0 points, playoffs top 2/4/8, one game or best of three), see the schedule before publishing; every match becomes an accepted challenge in the golfers' inbox (sealed card, different courses allowed); standings, this week, every week, playoffs bracket with replays after a halve, champion; the organiser settles unplayed matches with a reason (audited) | `src/domain/competition/season.ts`, `server/compete.ts`, `src/screens/Championships.tsx`, migration `20270101060000_seasons.sql` | **Live** (owner's yes, 2026-12-04: table added, `compete` deployed, switch on) |
| **Tournaments** (Compete → Tournaments): two teams with names and captains, a few days at most a month; sessions (a day, singles, four-ball, foursomes or two-man scramble, 18 holes or a nine, 1 to 5 points a match) and pairings; a golfer in the match, either captain or the organiser enters who won and by how much (only real match-play scores, like 3 & 2 or 1 up); the team score with half points, what it takes to win and when a team has won it; the organiser changes the plan (a match with a result keeps its golfers) and corrects a result with a reason, kept in the history | `src/domain/competition/tournament.ts`, `server/compete.ts`, `src/screens/Tournaments.tsx`, migration `20270101070000_tournaments.sql` | **Live** (owner's yes, 2026-12-04: table added, `compete` deployed, switch on) |
| Past rounds: add one by total or hole by hole, with where it came from; a warning when it looks like one already saved | `src/screens/Import.tsx` | Done |
| Home: profile, handicap index history, your stats (18 and 9 holes counted apart, partial rounds not averaged), round history with year and course filters, round detail | `src/screens/Home.tsx` | Done |
| Private round notes (a pencil on the Hole screen and a Notes tab; only you can read them; they queue with no signal) | `src/components/Journal.tsx` | Done; typed notes only (the AI reading of notes is a later step, flag off) |
| Feed: club rounds, live and finished, with a read-only follow view | `src/screens/Feed.tsx` | Done; **flag off**. Private rounds and sealed matches never appear |
| Ghost player from a past round (pool with reasons, seeded draw, read-only, revealed hole by hole) | `src/domain/ghost`, setup | Done; **flag off** |
| Compete: challenge inbox, offer, counter, accept, declare, sealed chase, cross-course card | `src/screens/Compete.tsx`, `Match.tsx` | Done; **flag off** |
| Season standings, fixtures and knockout bracket | `src/domain/competition`, `src/screens/Season.tsx` | Engines and views done; **flag off** |
| Design lab with made-up golfers | `#/design-lab` (dev builds only) | Every screen above in its states |

Feature flags (`src/app/flags.ts`): **on** (owner's yes, 2026-12-04): challenges, sealed matches, cross-course matches
(offered on the challenge form), the ghost player, championships and tournaments. **Off**: Feed, AI notes and wagering. Wagering has no code path at all.

## Not built yet

- Feed chat and reactions (the Feed shows rounds only).
- AI reading of round notes, Coach and round summaries.
- Simulated golfers.
- Tournament results are entered as the match result (who won and by how much), not scored hole by hole in the app.
- Scorecard photo scan for courses and past rounds.
- Bundled fonts (the app uses serif fallbacks, so it makes no outside font requests) and final artwork.

## Known limits

- The ghost's random draw is seeded on the phone. Fine for friendly play; a challenge never uses it.
- If two phones change the same hole at once, the last one wins. Every change is kept in the audit history.
- The server's ghost pool uses app rounds only; past rounds added by hand are ghosts on the phone backend only.
- A sealed match's first poster can reopen their round. The sealed card they posted is what the match uses.
- The course editor does not take a two-way hole or a second rating yet; those come in through `data/courses/`.
- A two-way tee without a second rating (Eastward Ho!'s Gold, White and Green) uses its normal rating on a par-5 day.
- On a long Hole screen the pencil button can sit over content while scrolling; a spacer clears the end of the page.

## Live setup and what needs your approval

V2 uses the **existing Supabase project** in its own `press` schema. V1 was a test and has been removed (owner's
decision, 2026-12-04). Each step waits for a clear yes in the chat for **that exact step**.

Done (each approved in the chat on 2026-12-04):
- **V2 tables** created by the `V2 database` job (rehearsed with a rollback first; all six files recorded).
- **API** serves `press` (`public, graphql_public, press`); signed-out visitors get "permission denied".
- **App published** first on GitHub Pages, then moved to Vercel at https://thepressgolf.vercel.app/ (owner's
  choice). The GitHub Pages addresses forward there and remove old offline copies from phones.
- **Server functions** `compete` and `invite` deployed with `PRESS_APP_ORIGINS`, `PRESS_APP_URL` and
  `PRESS_PUBLISHABLE_KEY`; both answer only the app's address and refuse callers who are not signed in.
- **Sign-in redirect list** has the app's address.
- **V1 removed** from Supabase by the `V1 remove` job: its 33 tables, 45 database functions, `photos` bucket, three
  server functions and two keys, 26 migration history rows and all 17 sign-in accounts. Kept: the `pdm_*` tables
  (another project, not V1's) and their 4 history rows. V1's files are gone from the repository (git history keeps
  them); the owner's 37 GHIN rounds are in `data/rounds/paul-ghin.csv` to add to V2 as past rounds.

- **Email** goes out through the owner's new Gmail account (Supabase's SMTP settings: `smtp.gmail.com`, port 465,
  sender name "The Press"). The app password was entered by the owner in Supabase and never passed through the chat.
- **Sign-in settings**: site address is the app, public sign-ups off, anonymous sign-ins off (V2 joins by invitation
  only).
- **Owner made** by the `V2 owner setup` job: a sign-in account with a confirmed email, made the club's owner with
  `press.bootstrap_owner`, and sent a "set your password" email. The owner's details were sealed before they reached
  the public job log, and the one-time key was deleted afterwards. Check: club set up, 1 member.
- **Staying signed in** (owner's request): a phone stays signed in until the golfer signs out. The server has no
  session time limit (checked by `V2 owner setup` check). The app renews its pass quietly, keeps the session through
  no signal or a busy server, and signs out only when the sign-in service refuses the session. On an iPhone the
  session also goes in a 7-day cookie for this site, because Safari copies cookies (not storage) into a Home Screen
  app when it is added, so the Home Screen app starts signed in. The sign-in screen in Safari on an iPhone suggests
  adding the app to the Home Screen (Safari clears a site's storage after a week without a visit; Home Screen apps
  are exempt). If an old Safari tab and the Home Screen app both renew the same session, the service may end it
  once; signing in again in the Home Screen app fixes it for good.
- **Owner's past rounds imported** (owner's request): the 37 GHIN rounds (April to November 2026) as adjusted totals with
  their GHIN ids, and 19 handicap index entries; current index 17.9. Run by the `V2 import rounds` job.
- **Courses added** (owner's request, 2026-12-05): thirteen courses from published scorecards (`data/courses/`, sources and
  choices recorded per course), 86 tees, added as the owner by the `V2 add courses` job; marked "not yet checked".
  Tees without a trustworthy current rating are unrated (playable, no strokes) until a rating is added.

- **Two-way holes with a second rating** (owner's request and yes, 2026-12-05; **Live**): a tee can carry a second
  rating for when its two-way holes play long (Eastward Ho!'s 18th as a par 5: par 72, Black 73.2 / 144, Blue 71.0 /
  138). Tee off asks which way the hole plays (no "Don't know"), the course handicaps use the matching rating, a par
  change during the round moves them, and head-to-head matches use it too. Rule, the same in the app and the database
  (`ratingFor` and `press.rating_for`): the second rating applies only when every two-way hole being played is set
  long; a nine without the hole uses the normal rating. Migration `20270101080000_two_way_ratings.sql` applied,
  `compete` redeployed, and `V2 add courses` update run: Eastward Ho!'s seven tees got a new version with the 4/5
  18th, and the separate "Black (par 72)" and "Blue (par 72)" tees were removed (nothing had been played on them).
  Library now: 13 courses, 84 tees.

Waiting, one at a time:
1. The owner sets a password from the email and signs in.
2. Inviting members from the Club page.
3. Ratings for the unrated tees (from the club's card or the GHIN app), and checking the added courses.
4. Turning on the other flagged features (Feed, AI notes).

Hosting: Vercel builds the app from `main` (project `v2`, root directory `v2`, settings `VITE_PRESS_URL` and
`VITE_PRESS_KEY`) and serves it at https://thepressgolf.vercel.app/. The GitHub Pages addresses forward there.

## Open questions for you

- **Leaderboard direction:** the spec asks whether head-to-head summaries list the trailing player first. The app
  lists the leader first in standings and keeps each course in its natural order on cross-course cards.
- **A tied challenge:** the terms offer "halved" or "playoff". How should a playoff work: sudden death on the
  next hole, or a replay?

