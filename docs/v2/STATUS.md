# The Press V2: build status and what needs the owner's approval

## Illustrated interface (December 21, 2026)

The illustrated redesign is approved for release on the web and in the iPhone app.
Play, setup, live scoring, Feed and competition pages use the style of the 2027 pitch deck.
The web build includes eight WebP illustrations, EB Garamond and Lato for offline use.
The hole drawing is decorative. Par, distance and stroke index still come from the scorecard.
Scoring rules, saved rounds, server switches and app flags are unchanged.

## Earlier release notes

2026-12-06 (Read my notes and Write a recap built, waiting, item 19; earlier, owner's yes: scheduled rounds, the tournament match card, tee shot trouble and adding a course from a photo are live, items 17 and 18).
Live app: `main` (https://thepressgolf.vercel.app/). Phase 2 work (branch `claude/infra-phase-two`) was merged to `main` on
2026-12-05 (pull request #78); later work is on `claude/lucid-cerf-rvkm5d` until each merge is approved. Code in `v2/`.

**Live state, 2026-12-15** (switches as printed by the `V2 database` job, run 49678062635): no V2 database file waiting.
Server switches on: `ai`, `ai_course`, `ai_notes` and `ai_recap` (both since 2026-12-06, runs 47673216356 and
47673248012; this file had not recorded it), `ai_scan`, `ai_voice`, `course_intel` (2026-12-14), `guest_links`, `ledger`.
Off: `social`, `ai_coach`, `ai_check`. App flags on: challenges, sealed matches, cross-course, ghost player,
championships, tournaments, the classic games, four-ball and Sixes, the Feed, spoken notes, Read my notes
(`journalAI`), Check my round (`roundCheck`, 2026-12-15). Off: `ghostExtraStrokes` (its database file is applied; only
the app flag is off).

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

**Counts at this commit:** 381 tests in 51 files, type check clean, app build
clean, function build clean. The phone-width walk-throughs (round from setup to finish and reload; course editor,
past rounds, notes, Home, Feed and the follow view; the Club admin screen) passed with no console errors and no
sideways scroll.

## Phase 2 (brief of 2026-12-05): review and progress

The brief asks for infrastructure stability and security first, then complete competition, live scoring across
competitions, Feed and following, a central AI service, course intelligence and assets, and contracts for future GPS
shot tracking, while ChatGPT prepares the visual redesign. This section is the running record; it is updated with
every change. Everything first marked "on the branch" there was merged on 2026-12-05; the third column now says
what is live and what is switched off.

### Review: brief and spec against the code (2026-12-05)

| Brief item | What the code had | Gap and plan |
|---|---|---|
| Account-specific storage and queues | One IndexedDB database (`press2-server`) for every account on a phone; sign-out left it all in place; the round setup draft was one shared key | **Live (2026-12-05)**: one database per sign-in account, old database adopted only by its owner, per-member setup drafts |
| Safe sign-out and account switching | No sign-out button in the app (only on the Suspended screen); no change password; no "sign out everywhere" | **Live (2026-12-05)**: Home → Account with sign out, sign out on every device, change password (checks the current one); unsent scores are kept for that account and sent on its next sign-in |
| Two phones scoring the same round | Last change won silently per hole (`p_expected` never sent) | **Live (2026-12-05)**: a change carries what the phone saw; the server refuses one made on top of another phone's newer value; the round shows both values and the golfer chooses |
| Failed and interrupted sync | Refused changes were set aside but never shown; retries only on "online" or returning to the app | **Live (2026-12-05)**: the round shows what is waiting (Send now) and what was refused (with the reason); background resend every 20 s; a weak-signal test proves every score lands exactly once |
| Duplicate submissions | Request ids on every change, deduplicated by the server | Was already sound; now proven under lost replies |
| Server-side authorization | Every member write is a checked `press.*` function; row level security on every table | Sound, with one fix. A read-only security review is added to the `V2 database` job (`list`) to compare with the live project. **Authorization sweep** (`tests/db/authSweep.test.ts`): every function a signed-in caller may run (68) is called as a stranger with a login and as a suspended member, with real ids from the club and every switch on; each must refuse, or be on a short reviewed list, and nothing any of them answers may hold the club's names, rounds, courses, indexes or notes. Signed-out visitors may run only the invitation check. A new function that answers a non-member fails the test until reviewed. **Found and fixed:** `press.current_index(member)` gave any signed-in caller (for example a suspended member) any member's handicap index; members' direct access is removed in migration `20270101150000_tighten_reads.sql` (applied 2026-12-05). The app never called it directly; indexes still reach members through `club_members`, which checks membership |
| Supabase security advisor | Not reviewed | Local review (below). The live advisor list needs the `list` run once the job change is on `main` |
| Automated tests on pull requests | `V2 build and test` ran by hand only; the browser walk-through did not fail on errors | **Live (2026-12-05)**: runs on every pull request and on `main`, with the browser walk-through, which now fails on a console error or sideways scroll; Vercel's build runs the unit tests first |
| One round, many competitions | Challenges and championship fixtures already use the golfer's ordinary round (declare a round; `reuseRound` term); side games run on the same gross | **Live (2026-12-05)** for tournaments: a golfer in a singles or four-ball match links the round everyone in the match is playing; the `compete` function shows how the match stands and records the result once it is decided ("From the round"), once; the organiser still corrects. Checks: the linker plays in that round, every golfer in the match is in it, same holes, rated tees when handicaps are used; a sealed round shows nothing until revealed. Allowance per session (singles 100%, four-ball 90% unless set). Foursomes and scramble stay by hand (one ball per pair). `compete` deployed and migration `20270101110000` applied (the function reads "picked up" calls) |
| Ghost players | Specific round, random from N most recent, random from N with the most recorded data; historical index; seeded; revealed hole by hole; shareable flag | **Live (2026-12-05), except agreed extra strokes**: random from the n best totals of the last 20 rounds, a draw where rounds with more detail are more likely (weight 1 + 3 x share of holes with stats), pool size 3/5/10/20, agreed extra strokes for the ghost (-18 to 18, on its course handicap, kept through a par change), a golfer's own hole-by-hole past rounds in the server's pool (never someone else's; total-only rounds never), and the way the ghost was chosen kept with the round. Migration `20270101100000_ghost_choices.sql` (applied); the extra-strokes box stays hidden until the app flag `ghostExtraStrokes` is switched on (no database change needed) |
| Simulated opponents | Not present | **Live as a ghost (2026-12-05)** (`src/domain/ghost/simulated.ts`): a made-up golfer of a chosen index, scored with the `press-sim-1` model from the course rating, seeded, made once when added and kept with the round; the server checks its shape and range (model, index -10 to 54, every hole 1 to 15). Always offered on the ghost sheet, so there is always a ghost to play. Migration `20270101160000_ghost_anywhere.sql` (applied) |
| Games framework | Eight formats; games can start mid-round on chosen holes | **Live**: Four-ball (better ball, 90% by default, a golfer who picked up does not count) and Sixes (rotating partners every six holes), switched on 2026-12-06; the server keeps its own list of games with an on/off switch it enforces (migration `20270101110000_game_formats.sql`, applied); the add-game sheet offers the rest of the round and the next three holes mid-round. Still missing: alternate shot and scramble (one ball per pair needs a team score in the round itself; individual scores are never made up from it), a configurable points game. The server checks who may add a game and whether it is on, not each game's settings (the app does) |
| Asynchronous concealment | Sealed rounds excluded from every read (`can_view_round`), the opponent's card released hole by hole by the server | Sound; to add: a recursive sentinel test over every member-facing read, and the stage-reveal contract (on the green, lying three) without a score |
| Cross-course fairness | Deterministic pairing, versioned (`press-xc-1`), unrated courses refused for net play | **Done** (a test in the code; nothing to switch on): `src/domain/competition/fairness.ts` plays seeded made-up matches through the real pairing and scoring code with a stated score model (`press-sim-1`) and keeps the inputs with the report. Run with `FAIRNESS_REPORT=1 npx vitest run tests/unit/fairness.test.ts`. First report (seed "phase-2", 6,000 matches, Harbor Links and Pine Ridge, indexes 2.1 to 27.9, 100%): side A 50.7%, higher index against lower 50.4% (49.2% to 51.2% by gap), each course pairing 50.0% to 51.8%, 11.6% halved. This checks our own policy under a simple model; it is not a WHS or golf-body validation. To do: run it on the club's real tees once their ratings are checked |
| Championships | Round-robin, weekly windows, 9 or 18, points, playoffs top 2/4/8, best of 3, forfeits by the organiser | Missing: several regular-season cycles, extensions, archives view, tiebreak options |
| Feed and following | Club rounds, live and finished; flag off | **The Feed of rounds is live (2026-12-06). Follows, comments, reactions, events and notifications: server built, behind the switch `social` (off), no screens yet.** Migration `20270101130000_social.sql` (applied): follow a club golfer (with or without live alerts); comments on a round (the round's thread doubles as the live chat; cleaned to one line of 500 characters, a retry adds nothing, 200 a day each, removed by the writer or an admin and the text deleted, not hidden); reactions (Nice, Wow, Ouch, Well played, one of each per golfer); club feed events (a round teed off or finished, recorded once, only for club rounds, by the server at the end of the transaction); a notification outbox (comments on your round, followed golfers starting and finishing; `sent_at` is there for push later, nothing sends yet). A sealed round takes no comments or reactions and drops out of events, threads and notifications until it is revealed, when its finish is recorded; private rounds never appear; a decided challenge is shown only to its two golfers. Events and notifications hold no scores. No table is readable directly; every call goes through a checked function that refuses while `social` is off (tested), and nothing is recorded while it is off. App side: `src/data/social.ts` (port, the real calls, plain-words helpers, an in-memory stand-in for the design lab). No screen uses it yet (the visual redesign will). Still missing: records (club bests), push delivery |
| AI service | Removed with V1 | **Live (deployed 2026-12-05, redeployed 2026-12-06).** Switches on: `ai`, `ai_scan`, `ai_voice`, `ai_notes`, `ai_recap` (both 2026-12-06). Off: `ai_check`, `ai_coach`. `ai_course` on since 2026-12-06. One server function `ai` (`server/ai/`, bundled as `dist-edge/ai`) behind the same checked door: provider-independent (`AiProvider`; Anthropic through the official SDK, a scripted provider for tests, and a "not set up" provider when the key is missing), tasks with their own model, size and time limit (`check`: owner only, one tiny request to prove the saved key works; `notes`: turns a golfer's own journal note into hole facts; `recap`: a short summary of a round), `scan`: reads a photo of the paper card, see the next row; `voice`: scores said out loud, see Say the scores; `course`: a printed course card, see Add a course from a photo; coach declared but refused ("not built yet"). Order of checks on the server: signed-in member, owner-only tasks, the task exists, the switches in `press.features` (`ai` and the task's own, all seeded off), the input, each task's daily allowance per member, a club spending cap of $5 a day, then the work. Data is gathered as the caller (row level security), so a sealed opponent's scores are never in what the model sees; a recap that names a number not in the data is refused; a note fact must quote the note and name a real hole, otherwise it is dropped. Member text goes in as quoted data, never as instructions. One retry on overload or a dropped connection, a time limit per task, errors shown in plain words with no provider detail. Every request is logged in `press.ai_usage` (who, task, model, outcome, tokens, cost, time; never the note or the reply). Migration `20270101120000_ai.sql` (applied). The deploy job has a separate `with_ai` box, off by default. The key stays in Supabase's function secrets: the code names `ANTHROPIC_API_KEY` and nothing else. The owner's key test has no screen any more (the `check` task stays in the code); the AI screens are the card scan and Say the scores (live) and Add a course from a photo (live), Read my notes and Write a recap (live since 2026-12-06), and Look closer with AI in Check my round (2026-12-15) |
| Scorecard scan | Not built | **Live since 2026-12-05 (`ai_scan` on).** On a live round's Card tab, **Scan the paper card** (shown only when the server says scan is on for this golfer). The phone shrinks the photo (long edge 1568 px, JPEG) and sends it to the `ai` function (the AI door alone takes up to about 2 MB, for one photo, checked for type, size and first bytes). The server reads the round as the golfer, refuses a finished round, and asks the model (`claude-opus-5-5`, 20 scans a golfer a day, about 4 cents each) only about the cards that golfer could change by hand; no score already entered is sent. Every read is checked: a golfer not asked about, a hole not in the round, a number above 20, or one box read two ways is thrown away. **The AI writes nothing.** The app sorts the reads (`src/domain/scan/scan.ts`): your own empty holes read clearly are saved straight away through the normal score commands, with Undo (only holes still holding the scanned number go back); anyone else's card, a hard-to-read box, or a number that would replace one already entered is listed for a tick and Save. Names on the card that are not in the round are listed as text. The photo is not stored. Try it in the design lab (any live round, Card tab) |
| Course intelligence and assets | Course, tees, layouts with versions | **Built, behind the server switch `course_intel` (on since 2026-12-14: members see green yardages; no screen yet proposes geometry, artwork or enrichment).** `src/domain/courses/geometry.ts`: where things are on a hole (tees, green front/middle/back, hazards, fairway) with hand-worked distance tests, plain-words checks, provenance (member, scorecard, survey, import, AI) and review rules. Migration `20270101140000_course_intel.sql` (applied): geometry revisions (a correction is a new version; the newest accepted one is in use), artwork kept apart from geometry (metadata only: path, type, size, checksum, licence, and the accepted geometry it was drawn from; no storage bucket yet), and a queue of enrichment requests. Saved revisions can never be changed or deleted (a trigger refuses, even with full database rights); a club admin decides each proposal once, recorded in the audit log. The AI proposes only through `press.ai_propose_geometry` (server key only, needs both `course_intel` and `ai`), always marked as the AI's with its task, and nothing it proposes is used until a person accepts it. No screen yet |
| GPS shot tracking | Not present | **Contract only** (`src/domain/shots/shots.ts`): the shot record type, its checks (unknown club, lie or place stays unknown; a re-tee after out of bounds is allowed), distances only when both ends were recorded, and the table and consent design written down for later. `LOCATION_COLLECTION = false`; a test fails the build if any app or server code reads the phone's location. No table, no screen |
| Design lab | Rounds, chase, cross-course, compete, season, feed, auth, club | **Done:** Phase 2 data pages (`#/design-lab/data/feed`, `ai`, `course`, `shots`, `ghosts`, from `src/design-lab/phase2.ts`) with every state a screen must handle; tested to pass the real checks, use made-up golfers only, and show the AI's real error words. Handoff for the redesign: `docs/v2/VISUAL_HANDOFF.md` (ports, states, rules, files both branches touch) |

### Security review (local copy of every migration, 2026-12-05)

- 48 privileged (`security definer`) functions in `press`; every one has a fixed `search_path`. 45 can be run by
  signed-in accounts on purpose: each starts with `press.require_member()` (or an admin check) and acts only within
  the caller's club. Supabase's advisor flags these as "security definer function executable by authenticated";
  that is intentional here (it is how every write is checked), not a fault.
- Signed-out visitors can run exactly one function, `invitation_status(token)`, which answers only for a valid
  64-character invitation token (the invitation screen needs it before sign-in).
- Every `press` table has row level security on. Tables with no policy at all (`ghost_cards`, `journal_notes`,
  `matches`, `past_rounds`, `round_requests`, `round_seals`, `seasons`, `tournaments`) are reachable only through
  checked functions or the server functions; the advisor lists them as "RLS enabled, no policy", which is intended.
- Signed-in accounts may `select` 14 tables, each filtered by a policy; no table is granted to signed-out visitors.
- To do: run the job's read-only review against the live project once it is on `main`, and record the result here.
- **Found and fixed 2026-12-06** (in `20270101190000_guest_links.sql`, applied 2026-12-06):
  the live `set_score` lets any member who can see a round change a **guest's** score (a guest has no member id, and
  the check compared it with "=", which is never true or false for an empty value). For a round shared with the club,
  that is any active member. The app never offered it (only the scorekeeper sees the buttons). Now only the
  scorekeeper can, tested in `tests/db/guestLinks.test.ts`.
- Guest links (same file): signed-out visitors may now run three functions: `invitation_status`, `guest_view` and
  `guest_set_score`. The two guest ones answer only for a live link's 64-character token, are refused while
  `guest_links` is off, and show no member ids. The sweep (`tests/db/authSweep.test.ts`) lists exactly these three.
- Tournament guest links (`20270101200000_guest_tournaments.sql`, applied 2026-12-06) add three more for signed-out visitors:
  `tour_guest_view`, `tour_guest_round` and `tour_guest_set_score`. Same rules: a live token only, refused while
  `guest_links` is off, member ids swapped for labels, sealed rounds hidden, and a guest scores only their own place in
  a round linked to one of their matches (the server takes the place from the tournament, never from the phone).

## What is built

| Area | Where | State |
|---|---|---|
| Golf core: handicaps (plus, 9-hole, allowance), stroke allocation, layouts, slash holes, scores, match engine | `src/domain/golf` | Done; tests use V1's hand-worked numbers |
| Games: match, stroke, skins, Nassau with presses, Stableford, Vegas, Wolf, Snake (points only) | `src/domain/games` | Done; the picker explains why a game is unavailable |
| Round: one gross per player and hole, audited, idempotent commands, games on part of a round, finish review | `src/domain/round` | Done |
| Screens: Play, setup, Hole, Card, Games, Standings, Notes, Finish | `src/screens` | Done |
| Phone backend (IndexedDB) and offline queue | `src/data/local.ts` | Done |
| **Server backend**: the same screens against the real schema, with the offline queue replayed safely | `src/data/server.ts` | Done; tested against the SQL on real Postgres |
| **Database** (`press` schema): invitation-only members, courses, handicap history, rounds, scores, games, ghosts, challenges, sealed matches, past rounds, notes, Feed, admin reads | `db/migrations` (26 files applied) | Done; row level security, members read only what they may, every write goes through a checked function |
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
| Private round notes (a pencil on the Hole screen and a Notes tab; only you can read them; they queue with no signal) | `src/components/Journal.tsx` | **Live**; typed or spoken (Speak button, 2026-12-06). **Read my notes** (built, waiting, item 19): see the row below |
| Feed: club rounds, live and finished, with a read-only follow view | `src/screens/Feed.tsx` | **Live 2026-12-06** (owner's yes). Private rounds and sealed matches never appear. Following golfers with alerts, comments and reactions (server switch `social`) have no screens yet and stay off |
| Ghost player from a past round (pool with reasons, seeded draw, read-only, revealed hole by hole) | `src/domain/ghost`, setup | **Live** (switched on 2026-12-04; widened 2026-12-05): other tees of the same course (hole for hole), another course (holes matched by `pairLayouts`), and a simulated golfer, with the ghost's handicap worked out for where it played (see below) |
| Compete: challenge inbox, offer, counter, accept, declare, sealed chase, cross-course card | `src/screens/Compete.tsx`, `Match.tsx` | **Live** (switched on 2026-12-04) |
| Season standings, fixtures and knockout bracket | `src/domain/competition`, `src/screens/Season.tsx` | **Live** (part of Championships) |
| **Guest scorecard links** (part 1, rounds): on a round's Card tab, the scorekeeper or a member playing sends each guest a link (Share or Copy; a new link turns the old one off; Turn off). The guest opens it with no sign-in: the round screen with only their own card to enter (scores, putts, green), everyone's card, the games and the standings, refreshed every few seconds. Scoring stops when the round is finished; the link stops 30 days after the round is finished, at once if the round is deleted, and 30 days after the play date if it is never finished. Owner's decisions, 2026-12-06: a guest enters only their own scores; links last 30 days after the round. No offline queue for guests: a score that does not reach the club says so | `db/migrations/20270101190000_guest_links.sql`, `src/data/guest.ts`, `src/app/GuestApp.tsx`, `src/components/GuestCards.tsx`, design lab `#/design-lab/guest/live` | **Live 2026-12-06** |
| **Guest scorecard links** (part 2, tournaments): the organiser adds guests (not members) to a team on the tournament form (up to 12; captains stay members). Linking a match to a round asks which golfer in the round each guest is (suggested by name). On the tournament, the organiser, a captain or anyone on a team sends each guest one link (same Share, Copy, new link, Turn off). The guest opens it with no sign-in: the whole tournament (score, sessions, every match, matches in progress worked out live, refreshed every 15 seconds) and a "Your scorecard" button for each of their matches that has a round, where they enter only their own scores. Members show by name, never by id; sealed rounds show nothing. The link stops 30 days after the last day of the tournament or the last of its rounds to finish, whichever is later, at once if turned off or the guest is taken off a team | `db/migrations/20270101200000_guest_tournaments.sql`, `src/domain/competition/tournament.ts` (guests), `server/compete.ts`, `src/app/GuestApp.tsx` (`TourGuestPage`), `src/screens/Tournaments.tsx`, design lab `#/design-lab/guest-tour/live` | **Live 2026-12-06** |
| **Money** (Home → Money; Splitwise for golf; owner's decision 2026-12-06 that bets are part of golf): a shared cost (beers, a cart) split evenly or by amount between members; a bet between two sides with a stake each, marked won or halved by anyone in it; a stake on a game in a round (match, stroke, skins, Nassau, Stableford, Wolf, Vegas, Snake, four-ball, Sixes), set by the scorekeeper before the round is finished and worked out from the round's scores when it is finished (a correction works it out again, noted in the thread). Everything counts at once and nets into one balance with each person; settle up with a Venmo button or "I paid" / "They paid me". Every entry has a comment thread; whoever added it can void it with a reason (never deleted). Everyone in the round or tournament sees its entries. The app only records who owes whom; it never moves money | `src/domain/ledger/ledger.ts`, `db/migrations/20270101210000_ledger.sql`, `server/compete.ts` (`ledger_post`), `src/data/ledger.ts`, `src/screens/Money.tsx`, design lab `#/design-lab/money` | **Live 2026-12-06** |
| **Say the scores** (dictation): on the Hole screen, "Say the scores" opens a sheet with a Speak button (the phone's own speech-to-text; the keyboard's microphone or typing also work) and the words as text to fix. The AI service (`voice` task, Haiku, 80 a day per golfer) turns "I made a five, Gus had a bogey, Bob par" into scores for the golfers this member could score by hand, working out par words from each hole's par. A score the words could not give (no such number, no such golf word) is dropped as made up. Then the scan's rules: your own clear, empty holes saved at once with Undo; anyone else's, or a change, ticked first. The words are not kept. **Notes**: a Speak button in the note sheet (no AI; behind the app flag `dictation`) | `server/ai/tasks.ts` (`voiceTask`, `sayable`), `src/components/Speech.tsx`, `src/components/SayScores.tsx`, `src/components/Reads.tsx` (shared with the scan), migration `20270101220000_ai_voice.sql`, design lab `#/design-lab/live/hole/7` | **Live 2026-12-06** |
| **Tee shot trouble**: Bunker, OB and Hazard buttons under the tee shot on the Hole screen (every hole, par 3s included). Picking one clears "Fairway" and the other way round. On a par 4 or 5 a tee shot in trouble counts as a missed fairway, even with no direction marked | `src/screens/Round.tsx` (`Stats`), `src/domain/golf/scores.ts` (`summarize`) | **Live 2026-12-06** |
| **Add a course from a photo**: on Add a course (and Add tees), "Fill in from a photo of the card" sends a photo of the printed scorecard to the AI service (`course` task, Opus, 10 a day). It fills in the course name, tees, rating and slope (only when both are printed), and each hole's par, handicap ranking and yards; a card with several tees offers a picker. Values out of range are dropped and left blank for the golfer; nothing is saved until they check it and press Save course as before | `server/ai/tasks.ts` (`courseTask`), `src/domain/courses/editor.ts` (`readToForm`), `src/screens/CourseEditor.tsx`, migration `20270101223000_ai_course.sql`, design lab `#/design-lab/course-scan` | **Live 2026-12-06** |
| **Scheduled rounds**: Play shows a "Scheduled" list of what you have to play: your tournament matches with no result or round yet, and challenges agreed to be played together with no round named yet (soonest first). **Singles and four-ball** matches and **together-challenges** open round setup filled in from the match: its golfers (they can't be removed), its holes, the course and tees when the terms fix them, and the match game with the session's handicap allowance (four-ball teams as paired). Teeing off links the round: the tournament match is scored from it (the existing "scored from a round", with guests' places filled in), and a challenge names that one round for both golfers (new server action `play_together`: only one of the two, a round you keep score for, both golfers in it, nothing scored yet, the right holes and course). **Foursomes and scramble** (one ball a side) get a **match card** kept in the tournament: Team A, Halved or Team B for each hole in order, the status as you go ("Red 2 up after 7"), undo the last hole, and the result goes in by itself the moment the match is decided (new server action `tour_card`; same people who may enter the result; refused once a match has a result or a round). The tournament page has "Play it" / "Score it here" on each open match. Setup also gains **Add a club member** (any active member, with their index) and changing a guest's handicap | `src/domain/competition/planned.ts`, `src/domain/competition/tournament.ts` (`cardHole`, `cardState`), `server/compete.ts` (`play_together`, `tour_card`), `src/app/schedule.ts`, `src/screens/PlayHome.tsx`, `src/screens/Setup.tsx`, `src/screens/Tournaments.tsx` (`MatchCard`), design lab `#/design-lab/scheduled` | **Live 2026-12-06**. No database change |
| **Read my notes and Write a recap** (AI): on the Notes tab, "Read my notes" sends only your own notes on that round to the AI service (`notes` task, 20 a day) and shows a short summary, then what you wrote down hole by hole (club, lie, putts, distance, penalty, score), each with your own words quoted under it; what you meant to do and what was worked out from your words are marked; questions worth checking; a fact your notes don't say is dropped, and the card says how many. On a finished round's Round tab, "Write a recap" (`recap` task, 10 a day) writes a title and a paragraph or two from the scores you may see (sealed rounds are refused; a number not in the scores means the whole answer is refused); Share or copy it. Neither changes anything. The last answer is kept on this phone, says when notes or scores have changed since, and is removed on sign-out | `src/components/AiReadings.tsx`, `src/data/ai.ts`, `server/ai/tasks.ts` (`notesTask`, `recapTask`, already deployed), design lab `#/design-lab/final/journal` and `/finish` | Built and tested; waiting (item 19). App flag `journalAI` on in the branch; the server switches decide |
| Design lab with made-up golfers | `#/design-lab` (dev builds only) | Every screen above in its states, with Money, Say the scores and Add a course from a photo |

Feature flags (`src/app/flags.ts`): **on** (owner's yes, 2026-12-04): challenges, sealed matches, cross-course matches
(offered on the challenge form), the ghost player, championships and tournaments; since 2026-12-06 four-ball, Sixes, the
Feed and spoken notes (`dictation`). **Off**: `ghostExtraStrokes`; `journalAI` (on in the branch, waiting, item 19). Server switches: see the live state at the top.

## Not built yet

- Screens for follows, comments, reactions and notifications (the server side is built, switch `social` off); club records; push.
- AI coach.
- Scanning a card to add a past round (a round in progress, and a printed course card, can be scanned).
- Course maps and hazards screens (server built, switch `course_intel` on for the green yardages; no map screens yet). GPS shot tracking (contract only).
- Championships: several regular-season cycles, extensions, an archive, tiebreak options.
- Games: alternate shot and scramble as games, a configurable points game, and the wider games conversation.

## Known limits

- The ghost's random draw is seeded on the phone. Fine for friendly play; a challenge never uses it.
- If two phones change the same hole at once, the server refuses the later change and the golfer chooses between the
  two values (live since 2026-12-05). Every change is kept in the audit history.
- The server's ghost pool uses app rounds and your own hole-by-hole past rounds, and lists your total-only rounds with
  the reason. The first GHIN import saved totals only; since 2026-12-05 the import saves a fully played round hole by hole
  when the library has its course and tee with the same pars (31 of the owner's 37 are now hole by hole; the other six stay
  totals: one with no hole scores, two part rounds, and three at Eastward Ho! with the 18th as a par 5, which the
  library tee does not hold).
- A ghost from other tees or another course plays off its course handicap for where it played, adjusted by the par
  difference: CH on its tees (over the holes it plays) + par of those holes - par of the holes here. Hand-worked in
  `tests/unit/ghost.test.ts` and checked to agree between the phone and the server in `tests/db/ghostAnywhere.test.ts`.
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

Waiting for the owner's yes (Phase 2 infrastructure, branch `claude/infra-phase-two`), in this order, each its own yes:
1. **Done 2026-12-05 (owner's yes): merged to `main` as pull request #78**; Vercel rebuilt the live app, checked at phone width with no errors. **Merge the branch to `main`.** Vercel rebuilds the app: each account gets its own storage on the phone, the
   Account card (sign out, sign out everywhere, change password), the waiting and refused changes bar on the round,
   the owner's AI key test on the Club page (it reads "not set up yet"), and tests on every pull request. The design
   lab is left out of the live app. Nothing in the database changes.
2. **Done 2026-12-05 (owner's yes): rehearsed (passed, all rolled back), then applied in one transaction**; all 16 V2 files now recorded, none waiting. **Rehearse, then apply the seven waiting database files** with the `V2 database` job. The job runs every waiting
   file together in one transaction (all or nothing), so this is one yes for all seven; the rehearsal runs them on the
   live database and rolls everything back first. Nothing is deleted; each can be undone by a later file.
   - `20270101090000_score_conflicts`: a score change made on top of another phone's newer value is refused and both
     values are shown. Old phones keep working as today.
   - `20270101100000_ghost_choices`: ghost choices (best recent, weighted), extra strokes, your own past rounds as
     ghosts. Existing rounds are unchanged.
   - `20270101110000_game_formats`: the server's list of games with a switch each; the eight games in use stay on,
     four-ball and Sixes start off.
   - `20270101120000_ai`: the AI switches (all off) and the AI request log (readable only by the server).
   - `20270101130000_social`: follows, comments, reactions, feed events and notifications, behind `social` (off).
   - `20270101140000_course_intel`: course geometry, artwork details and enrichment requests, behind `course_intel`
     (off). A storage bucket for pictures is a separate yes, later.
   - `20270101150000_tighten_reads`: **changes who can read something**: a member's handicap index becomes readable
     only through the club's member list, by active members (today any signed-in caller, such as a suspended member,
     can ask for it directly). The app works the same.
3. **Done 2026-12-05 (owner's yes): dry run, then deployed `compete`, `invite` (unchanged) and `ai`**; all three answer the app's address, refuse any other address and refuse callers who are not signed in. Settings and the sign-in address list unchanged. **Redeploy the functions** with `V2 deploy functions`: `compete` (tournament matches scored from a round) and, with
   the `with_ai` box ticked, the new `ai` function. With every switch off, `ai` answers "This is switched off." to
   everyone and no request reaches Anthropic. (A dry run first shows what would change.)
4. **Done 2026-12-05 (owner's yes): the saved Anthropic key works.** `ai` and `ai_check` were switched on with the new `switch` mode of the `V2 database` job; the owner's one check came back `ok` (`claude-haiku-5-5`, 217 tokens in, 9 out, $0.000027, 1.4 s); `ai_check` is off again. `ai` (the service switch) stays on, which does nothing by itself: every task switch is off. The `list` mode now shows the switches and the last AI requests (outcome and cost only). **The AI key test**, only with your yes for exactly this: switch on `ai` and `ai_check`, then you tap
   **Home → Club → AI → Check the AI key**: a few words to and from the cheapest model, logged in `ai_usage`. Then
   `ai_check` goes off again unless you say otherwise. `ai_notes` and `ai_recap` each need their own yes later.
5. **Require the `V2 build and test` check before anything merges to `main`** (a GitHub repository setting).
6. **Done 2026-12-05: `V2 database` `list`** (reads only), after step 2. Supabase's security advisor: one warning,
   `invitation_status` runs for signed-out visitors (intended: the invitation check before joining); information
   only, "row level security on, no policy" for the `press` tables reached only through checked functions (intended).
   No `press` table has row level security off; signed-out visitors have no grant on any `press` table; every
   privileged `press` function sets its search path; `current_index` is no longer open to members. Three tables in
   `public` (`pdm_chat_history`, `pdm_notes_approval_guard`, `pdm_sync_config`) are not The Press's and were left alone.
7. **Done 2026-12-05 (owner's yes): card scan is live.** Merged as pull request #79 (CI passed), `compete`, `invite`
   and `ai` redeployed after a clean dry run (all answering), `ai_scan` switched on. The live app shows **Scan the
   paper card** on a live round's Card tab. No real card has been read yet.
8. **Done 2026-12-05 (owner's yes): ghosts from anywhere are live.** The database file was rehearsed (passed, rolled back), then applied (all 17 V2 files recorded); merged as pull request #81 (checks passed), Vercel rebuilt the live app, which loads at phone width with no errors. **Ghosts from anywhere.** Database first, then the app, because the new app asks the database for
   things only the new file adds:
   1. Rehearse, then apply `20270101160000_ghost_anywhere` with the `V2 database` job. It adds five columns to the
      round's players (which tees or course a ghost came from, how its holes were matched, its rating, and a simulated
      golfer's settings), widens the rule "a ghost has exactly one source" to allow a simulated golfer, rewrites tee
      off, the par choice and the round reader, and adds `ghost_rounds_all` (your rounds and the club's shared rounds
      from any course, members only). Nothing is deleted and existing rounds are unchanged. Today's live app keeps
      working with it.
   2. Merge the branch to `main`. Vercel rebuilds the app with the new ghost sheet. No function redeploy is needed.
9. **Done 2026-12-05 (owner's yes): your GHIN rounds are ghosts.** `20270101170000_import_nines` rehearsed, then applied (18 V2 files recorded); merged as pull request #82 (checks passed, live app checked); import dry run, then applied: 37 rounds, 31 now hole by hole, no new index entries, index still 17.9. **Your GHIN rounds as ghosts.** In this order, each its own yes:
   1. Rehearse, then apply `20270101170000_import_nines` with the `V2 database` job. It lets a past round from a
      handicap service hold adjusted hole scores (labelled, kept out of averages), lets a nine played on an
      eighteen-hole tee be saved hole by hole, and lists total-only rounds in the ghost pool with the reason. Nothing is
      deleted; existing past rounds are unchanged; today's app keeps working.
   2. Merge the branch to `main`, so the app labels adjusted hole scores and keeps them out of averages.
   3. `V2 import rounds` `check` (a dry run), then `apply` with `paul-ghin.csv`: the owner's matching GHIN rounds become
      hole by hole. Each keeps its id and its score.
10. **Live scores (live 2026-12-06).** A score saved on one phone shows on the others in the round within about a second
    (before: within about 5 seconds). Two parts, each its own yes:
    1. Rehearse, then apply `20270101180000_live_ping` with the `V2 database` job. It adds a trigger on `press.rounds`
       that sends a ping (the round's new version number only, no score, no name) on the private channel
       `press-round:<id>` whenever a round's version goes up, and a rule that only people who may see that round may
       listen. A failed ping never stops a score being saved. Nothing is deleted or changed. Supabase Realtime must
       be on for the project (it is by default); check in Supabase if the first run shows nothing.
       **Rehearsed 2026-12-06: passed** (only this file was waiting; the project has `realtime.messages`, so the
       listening rule was made; all rolled back). **Applied 2026-12-06** (recorded in `press_meta.applied_files`).
    2. **Merged to `main` 2026-12-06.** The app (`src/data/live.ts`, `watch()` in `src/data/server.ts`) opens one
       WebSocket per watched round, and a ping makes the phone fetch the round the usual way, so sealed rounds and
       unrevealed ghost holes stay hidden by the server. The old check every 5 seconds stays as the safety net (every
       20 seconds while the live link is up). With no live link, or before step 1, nothing changes for anyone.
    There is no switch for this; it is part of scoring. Try it on a phone on mobile data with two phones in one round.
11. **Leaving a round, one round at a time, games on the card (waiting: merge only, no database change).**
   - Back from a round you keep score for asks: pause it (it stays under Play), keep playing, or delete it.
   - Delete sets the round to stopped (the database status `abandoned`, through the audited status command): it
     leaves every list and never counts; its scores stay in the round's history, as every change does. The Finish
     tab's "Stop early" is now "Delete round". Only whoever keeps score can delete.
   - Play: tap a round in progress to pick it up where you were; press and hold (or right-click) to open or delete it.
   - Setting up a round while one you keep score for is going shows it with "Open it" and "Delete it"; Tee off waits.
     A round someone else keeps score on is shown but does not block. (Checked on the phone, not by the database.)
   - Card tab: a match row under the scores (who is up after each hole, match play and four-ball,
     `src/domain/games/cardRow.ts`), and every game's standing and points under the card.
12. **Done 2026-12-06 (owner's yes): guest scorecard links, part 1.** Both database files rehearsed, then applied (21 V2 files recorded); merged as pull request #85 (checks passed); `guest_links` switched on; live app checked (an unknown link shows the plain "not working" page). In this order, each its own yes:
   1. Rehearse, then apply `20270101190000_guest_links` with the `V2 database` job (if step 9.1 is still waiting, the
      job applies both files together). It adds the guest link table and the guest functions, records which link a
      guest's score came through in the round's history, and **changes who can change a guest's score**: only the
      round's scorekeeper (today any member who can see the round, see the security review). The member score and
      round reader are rewritten to share one write and one read with the guest path; answers to the app are
      unchanged. Nothing is deleted.
   2. Merge the branch to `main`. Vercel rebuilds the app; nothing shows until the switch is on.
   3. Switch on `guest_links` with the `V2 database` job's `switch` mode. "Guests' scorecards" then appears on a
      round's Card tab when it has a guest.
13. **Done 2026-12-06 (owner's yes): guest scorecard links, part 2.** `compete` dry run, then deployed (`compete` and `invite`, address checks passed). Each its own yes:
   1. Rehearse, then apply `20270101200000_guest_tournaments` with the `V2 database` job. It adds the tournament guest
      link table and the tournament guest functions (three of them open to signed-out visitors with a live token, all
      refused while `guest_links` is off), and records which tournament link a guest's score came through. Nothing is
      changed or deleted.
   2. Dry run, then redeploy `compete` with `V2 deploy functions`: it accepts guests on teams and which golfer in a
      round each guest is when a match is linked. Tournaments without guests work exactly as before.
   3. Merge to `main` (can go together with 12.2). The switch in 12.3 turns on both parts.
14. **Done 2026-12-06 (owner's yes): four-ball, Sixes and the Feed.** `20270101203000_new_games_on` (turns both games on in the server's list) rehearsed and applied; the app's `newGames` and `feed` switches on; merged.
15. **Done 2026-12-06 (owner's yes): the money ledger is live.** `20270101210000_ledger` rehearsed, then applied (24 V2 files recorded); `compete` dry run, then deployed (address checks passed); merged; `ledger` switched on. The steps were:
   1. Rehearse, then apply `20270101210000_ledger` with `V2 database` (adds the ledger tables and checked functions, and a Venmo name on each member; the switch `ledger` starts off, so nothing shows yet).
   2. Redeploy `compete` with `V2 deploy functions` (dry run first): it works out the money from staked games when a round is finished.
   3. Merge to `main`. Until the switch is on, the app shows no Money card and no stakes.
   4. Switch on `ledger` (`V2 database`, `switch`).
16. **Done 2026-12-06 (owner's yes): say the scores and spoken notes are live.** `20270101220000_ai_voice` rehearsed, then applied (25 V2 files recorded); `compete`, `invite` and `ai` dry run, then deployed (address checks passed); merged with `dictation` on; `ai_voice` switched on. The steps were:
   1. Rehearse, then apply `20270101220000_ai_voice` (adds the switch `ai_voice`, off).
   2. Redeploy the functions with the `ai` function included (`V2 deploy functions`, with_ai; dry run first): it learns the `voice` task.
   3. Merge to `main` (with the app flag `dictation` on, if spoken notes should go live too).
   4. Switch on `ai_voice`. The `ai` service switch is already on; each golfer gets 80 a day, inside the club's $5 a day stop.
17. **Done 2026-12-06 (owner's yes): tee shot trouble and adding a course from a photo are live.** `20270101223000_ai_course` rehearsed, then applied (26 V2 files recorded); `compete`, `invite` and `ai` dry run, then deployed (address checks passed); merged (pull request #89); `ai_course` switched on. The steps were:
   1. Rehearse, then apply `20270101223000_ai_course` (adds the switch `ai_course`, off).
   2. Redeploy the functions with `ai` included (dry run first): it learns the `course` task.
   3. Merge to `main`: the tee shot buttons go live; the photo button stays hidden until step 4.
   4. Switch on `ai_course`.
18. **Done 2026-12-06 (owner's yes): scheduled rounds and the tournament match card are live** (same deploy and merge as item 17). No database change (tournaments and challenges keep
   their state in the rows they already have). Each its own yes:
   1. Redeploy `compete` (dry run first): it learns `play_together` and `tour_card`.
   2. Merge to `main`: the Scheduled list, plan-filled setup, Add a club member and the match card go live (they use
      the tournaments and challenges switches that are already on).
19. **Done 2026-12-06: Read my notes and Write a recap are live** (merged; `ai_notes` and `ai_recap` switched on, runs 47673216356 and 47673248012; recorded here 2026-12-15). No database change and no deploy (the `ai` function deployed on
   2026-12-06 already has both tasks). Each its own yes:
   1. Merge to `main`: the two cards are in the app, hidden until their switches are on.
   2. Switch on `ai_notes` and `ai_recap`.
Later, each separately: switch on `ghostExtraStrokes` (app flag only), `social` (once it has screens). (`course_intel` was switched on 2026-12-14.)

Waiting, one at a time:
1. Done 2026-12-05: the owner set a password and signed in (the owner's AI key check ran that day).
2. Inviting members from the Club page.
3. Ratings for the unrated tees (from the club's card or the GHIN app), and checking the added courses.
4. Turning on the other features that are off (see the live state at the top).

Hosting: Vercel builds the app from `main` (project `v2`, root directory `v2`, settings `VITE_PRESS_URL` and
`VITE_PRESS_KEY`) and serves it at https://thepressgolf.vercel.app/. The GitHub Pages addresses forward there.

## Open questions for you

- **Challenge results in the club feed:** a challenge is private to its two golfers today, so "match decided" shows
  only to them. Should decided results be shown to the whole club (the scores stay in the round, under its own rules)?
- **Leaderboard direction:** the spec asks whether head-to-head summaries list the trailing player first. The app
  lists the leader first in standings and keeps each course in its natural order on cross-course cards.
- **A tied challenge:** the terms offer "halved" or "playoff". How should a playoff work: sudden death on the
  next hole, or a replay?


## Shared course selector (ChatGPT branch, 2026-12-07)
Implemented in CourseSelector.tsx for Play → Courses and new round setup. Suggested courses, recent history, device-local member favorites, name/town search, alphabetical sections and jump index, most recent valid tees, and direct course-to-round setup. Nearby lookup is explicitly triggered by the golfer, one-time and local to the mounted picker; no position saved, transmitted or continuously monitored. Distances are approximate straight-line distances for mapped library courses only. Newly added unmapped courses remain searchable. No database migration or feature switch needed. Updated the existing GPS guard to permit only the explicit course-selector lookup; all continuous tracking and location access elsewhere remain prohibited. The previous preview failed that guard; the five selector unit tests passed. Final CI and preview checks pending; not yet merged or released.

### Course selector simplification (2026-12-07)
Owner feedback: Nearby replaces Suggested, defaults to only the three closest mapped courses, no recents or favorites mixed in. Favorites contains starred courses first, then up to five distinct unstarred recent courses. A–Z and search retain town names; verification stays on course detail. Smaller rows and understated tabs. A one-time local lookup on opening is permitted only if browser permissions already report granted; otherwise explicit Find near me remains available. No ongoing tracking, location storage, database or flag changes. Branch pending checks and release approval.

### Compact round setup (2026-12-08)
Owner requested round setup first, before separate player/game selector redesigns. New round shows a compact course/tee/holes/date summary, player initials and playing strokes, and selected games, with Tee off as the primary action. Existing picker and editors open in sheets; optional choices no longer fill the main page. Required alternate-par selection and unrated warnings remain visible. Existing draft, round validation, active-round guard, scheduled match linking, game/ghost behavior and participant restrictions retained. Fixed-layout matches cannot start with a mismatched layout. No database changes, new permissions or feature flags. Updated phone-width browser test exercises the new summary, course sheet, tee, holes, date, guest and game flows. Branch pending automated verification and release.

### Snake required putts and live game markers (2026-12-08)
Owner requested Snake and Wolf icons alongside the holder/current Wolf's name and mandatory putt recording for Snake. Required putts are automatically exposed for authorized score entry, missing values mark a hole incomplete and block finishing, and zero putts counts as entered. Existing Snake tie decisions must also be resolved. Scope applies only to participants and holes in the game; historical results and fixed penalty rules unchanged. New SQL migration mirrors finish guard server-side, not applied to live database; pending checks and explicit migration/release approval. Zoo and optional variable Snake payouts are separate future changes.

### Coordinated round experience (2026-12-08)
Combined PR #93 compact setup and #94 Snake required putts/Wolf markers in an integration branch, without deploying either. New searchable game picker: Suggested/Favorites/A–Z, eligibility-aware defaults, game settings on a second sheet. Multi-select club members with recent/favorite/A–Z and editable previous guest profiles remembered locally after tee off (per account/device; cleared on sign-out). Traditional front/back/all scorecard with rows for all existing formats, including Nassau presses and Sixes segments, scorecell details, game row legends, no changes to scoring arithmetic or existing payouts. Live scores tightened; optional detailed stats collapsed, own putts and required Snake putts visible. No new formats or production flag changes. Snake server migration remains staged for approval. Integrated tests pending.

### Classic games batch (2026-12-08)
Five established formats added to the integrated round UI: Nines (5-3-1 and shared tie positions), Quota/Chicago (36/39 minus course handicap, gross 1/2/4/8 points, quota floor zero, 18 holes only), Low Ball–High Ball, Low Ball–Low Total (two points per hole; tied categories award neither), and Team Nassau (better ball; existing Nassau press rules, no stored synthetic player scores). All use existing gross scores, structured scorecard rows, and ledger points. SQL registers them disabled, with count/scope checks and ledger compatibility. Client flag classicGames remains false outside design lab; owner approval required for DB migration, edge build/deployment and enabling flags/server registry. Existing games unchanged. Sources in classicFormats.ts. Tests pending. Zoo, Snake payout variants, Rabbit, Dots and interactive formats remain separate.

### Direct scorecard entry (2026-12-08)
Owner approved entering scores from Card mode without leaving the table. Tap a writable golfer/hole cell or Enter scores to open a numeric sheet. Blank/incomplete cells advance to the next missing writable golfer on the same hole, then forward; corrections default to just that cell (advance selectable). Snake putts required on relevant cells; gross and required putts save together, including zero, and existing optional stats are preserved. Both modes share audited score commands; guest and member permissions, ghost sealing, finished-round read-only behavior, and validation remain unchanged. Game decisions and alternate-par corrections stay in Hole mode via a shortcut. Added cursor unit tests and phone-width walk-through covering direct scoring, corrections, game rows and scoped Snake putts. Branch stacked on classic games PR #96, no database changes beyond previously staged migrations; pending integrated verification and release.

### Par-centered score slider (2026-12-08)
Owner requested one box starting on par with left/right scrubbing instead of a button grid. Shared ScoreSlider previews one stroke per 32 CSS pixels; left lowers, right raises, clamped 1–99. Hole mode tap or release confirms; Card mode selects then Save/Save & next, with required putts preserved. Existing scores initialize at their actual value; a new default is explicitly unsaved and no mount writes. Arrow buttons/keyboard and numeric fallback retained. Slider gestures do not trigger Hole swipe navigation; vertical scrolling and pointer cancellation remain supported. Existing permissions and audited scoring commands unchanged. Added drag arithmetic and updated browser walk-through. Stacked on PR #97; no new migration or flags. Pending verification/release.

### iPhone app: dictation on the phone (2026-12-10, PR #108, merged with Paul's yes the same day)

Paul has a native iPhone app (an Xcode project on his Mac, not in this repository) that runs this web app inside it. When
the page sees that app (`window.pressNative.dictation` plus its `pressNative` message handler), the voice note recorder
(hold Play during a round, or Record voice note in the note sheet) uses the phone's own speech recognition instead of
recording audio and sending it to the `ai` service: on the phone, no signal needed, a buzz when it starts, words shown as
they are heard, same 90-second limit. Everything after the words (saving the note, reading scores out of it) is
unchanged. In any ordinary browser nothing changes. Files: `src/components/NativeDictation.ts` (`useVoiceRecorder`,
`useNativeDictation`, `isOurs`), `src/components/JournalEntry.tsx`, `tests/unit/nativeDictation.test.ts`. No database,
server or switch change.

### iPhone app: live round card on the lock screen (2026-12-10, PR #109, merged with Paul's yes the same day; does nothing until the iPhone build with the card is installed)

Paul asked for a card on the lock screen and the Dynamic Island while a round is on (Apple's Live Activity), tap to
open the current hole. Inside the iPhone app (`window.pressNative.liveActivity`), the page sends the round you are
playing to the phone whenever it changes: course, hole now being played, holes in the round, holes you have scored,
your score against par ("E", "+3"), your strokes, the first started game's own headline, and the hole's address. When
the round is finished or abandoned, or no round is in progress, it tells the phone to end the card. With no signal it
sends nothing, so the card stays as it was. Version 1 updates only while the app is open on that phone; updates from
other golfers' phones need Apple push from the server (not built; would need Paul's approval). Files:
`src/domain/round/liveStatus.ts` (pure, hand-worked tests in `tests/unit/liveStatus.test.ts`),
`src/components/LiveRound.tsx`, `src/app/App.tsx`. No database, server or switch change. The iPhone side (Xcode
project on Paul's Mac) adds the card itself.

### Plan: in-round notes, agent and coach (2026-12-10, plan only)

Agreed with Paul by voice: `docs/v2/NOTES_AGENT_COACH_PLAN.md` (note button on the live round bubble, notes saved
per hole, instant parsing shown with a light AI ring and fixed by tapping the right number, end-of-round questions
about notes and numbers that don't match, an agent pass with recap, and a background coaching log). Nothing built.

### iPhone app: enter your score from the lock screen (2026-12-11, branch `lockscreen-scores`, Paul asked for it)

The live round card gets strokes and putts steppers (starting at par and 2) and **Save hole**, plus a microphone that
opens the app on that hole with the note recorder. Web side: `liveStatus` now also sends your place in the round, the
hole's id and par, and your own card (hole, par, strokes, putts), so the phone can save a hole and move on with the app
closed; `PlayDictation` opens a note when the card asks (`press-native` event `openNote`). Sign-in inside the iPhone
app (`window.pressNative.auth`): the native side keeps a copy of the session and is the **only** one that renews it
(`src/data/nativeAuth.ts`; `SupabaseAuth` takes `refresh` and `ready`), so a score saved from the lock screen while the
app is closed cannot make the two sides renew the same session. The phone saves through the same `press.set_score`
(with `p_before`, so a hole changed on another phone is refused, not overwritten), your own card only. In a browser
nothing changes. No database, server or switch change. Tests: `tests/unit/liveStatus.test.ts`, `tests/unit/nativeAuth.test.ts`.

### One-tap live scorecard entry (2026-12-11, owner requested)
Replaces the live Hole slider with five par-relative taps (birdie through triple), traditional circle/square marks and a green selected state. The quiet Score label opens the complete 1–99 numeric picker (bounded by recorded putts/penalties); uncommon saved scores remain visible in the status. Putts are plain numbers with a selection circle; choices above gross are disabled, and the exact-putts sheet respects the same limit. Score corrections that conflict with recorded putts are disabled until the putts are cleared or corrected, rather than silently overwriting stats. Existing audited commands, guest permissions, advance behavior and Card-mode editor remain intact. Browser walk-through updated; branch pending verification and deployment approval. No database changes or flags.

### Quiet, instant Hole entry (2026-12-11)
Owner requested immediate score/putt selection without dimming or saving/saved labels. RoundScreen overlays pending score commands on the confirmed card for immediate feedback and serializes writes through the existing backend; failures remove the overlay and are shown, and existing offline/conflict handling is retained. Ordinary outbox notices are delayed four seconds unless offline. Next/undo still wait for queued writes before checking confirmed defaults. Uncommon scores remain visible on the Score label. Removed status rows and tightened player spacing to address the preceding foursome viewport test failure. Added rapid-tap test; awaiting verification and release approval. No database or scoring-rule changes.

### Unified Detailed Score (2026-12-11)
Owner requested one detailed score sheet reached by Score, Putts or More on each writable player row. Score and putts use bounded plus/minus controls, tee direction and outcome use quick choices, approach records existing green-in-regulation data, and penalty strokes/bunker shots use optional counters. Blank suggested numbers are not saved on open; tapping a number or step is explicit. Every change uses the quiet optimistic path, no new database fields, no auto-filled stats, no change to Card-mode editing. More replaces Add stats; unusual putts also open this sheet. Added browser coverage for all entry points and steppers; pending checks and deployment approval.

### Automatic Nearby and A–Z course creation (2026-12-11)
Owner requested Nearby automatically populate inside the iPhone shell and Add a course appear only at the top of A–Z. CourseSelector uses the existing native-platform flag to request browser geolocation on first Nearby entry without depending on the Permissions API. iOS project already declares when-in-use location permission; the OS/WebKit still controls consent, and Find near me remains available as a fallback. Ordinary browsers retain the existing granted-only automatic request. Coordinates remain in component memory for local distance sorting. Add a course moved to the top of unfiltered A–Z, not shown in Nearby or Favorites. Added simulated native-location browser coverage; device permission behavior still needs an iPhone check. No native build or database change.

### Hold the pencil to dictate (2026-12-11)
Owner requested a long press on the hole's green pencil to open the existing private note editor and immediately record. Uses the same 550 ms hold threshold as Play, starts on release within the gesture, suppresses the following click and WebKit callout, and cancels the hold when the pointer moves away or is cancelled. Ordinary taps and keyboard activation still open the editor without recording. Existing native dictation bridge and browser recording fallback, permissions, stop and review behavior retained. Browser walk-through checks both tap and hold with a synthetic microphone. No database or native build change. Awaiting verification and deployment approval.

### Guest share option and unconditional Nearby lookup (2026-12-11)
Owner requested a Share a scorecard option when adding/editing guests. On a shared backend, the draft remembers the selection per guest; after successful Tee off (and any scheduled-match linking), a share sheet opens for just those guests, using the existing revocable link generator and Share/Copy controls. No tokens stored in drafts; no premature round creation, no automatic messages. Other guests and ordinary rounds behave as before. If offline or the feature is unavailable, the share sheet explains it and Card remains available later. Nearby now invokes geolocation directly once per picker, regardless of browser permission reporting or native bridge flag; retry only appears after an actual failure. Browser test exercises a permission state of prompt with no native flag. OS consent remains required. No database or native changes. Pending deployment approval.

### Eastward Ho! default par 72 (2026-12-11)
Owner requested hole 18 default to par 5 so the 18-hole round is ready at par 72. Setup supplies a default only for Eastward Ho!'s 4/5 18th when included in the selected holes; the player can explicitly select par 4, and existing rating/handicap logic follows the selected par. No change to published tee/layout data, existing rounds or other courses. Explicit choices preserved when valid across tee/scope edits. Added unit test for par totals, both ratings, scope and override. Also updated the old one-time GPS contract assertion (previous PR CI failure) to reflect the owner's authorized automatic Nearby lookup; continuous tracking remains forbidden. Pending checks and release approval.

### Eastward Ho! par-specific tee choices (2026-12-11)
Owner superseded the separate alternate-par row: on a round that includes the 18th, the tee selector now shows each Eastward Ho! tee as two choices (Par 72 first/default, Par 71 second). The selected tee summary includes the configuration; selecting the other row applies hole 18's par explicitly. Blue and Black use their existing corresponding published ratings. Other tees retain the existing documented par-71 rating for both configurations, explicitly labeled on par-72 rows rather than inventing a rating. Front-nine choices stay unsplit. The separate alternate-par row is hidden for this hole only; other courses' behavior is unchanged. Implemented as UI variants of the existing server tee/layout IDs and round par choices, not duplicated database records; preserves historical rounds and scheduled-match references. Added unit assertions. Pending verification and deployment approval.

### Clean round, explicit skips, pencil putts and group lock screen (2026-12-11)
Owner requested removing recurring scoring hints, tiny pencil putt counts on the card, Ryder-style arrows for match play, and all golfers on the lock screen. Hole Next now only navigates (including with missing scores); no automatic pars, no undo-par banner and no guessed putts. Existing finish review remains. Card has optional collapsed key and no permanent tap instructions. Match arrows use signed engine lead (up first side, down second, AS tied); no game-rule change. Native live status now supplies all players' cards and actor-specific write permissions while retaining legacy own-card fields for older builds. Native group UI and explicit-save behavior require the companion iOS change and a new TestFlight build. First-use demo is a separate future improvement. Tests updated; pending deployment approval.

### Fixed hole overview and scrolling player cards (2026-12-11)
Owner requested breathing room at the top of Hole mode, a strong horizontal divider, and independent vertical scrolling for player rows instead of squeezing a foursome onto one screen. Hole route uses a viewport-bounded flex shell; hole selector, par/SI/yards, previous/next and game summary stay above the divider. Player cards have larger vertical gaps and 44px putt targets; the pencil remains accessible below the scroll area. New hole resets player scroll. Horizontal hole gestures are limited to the overview and require predominantly horizontal movement. Other tabs retain normal scrolling; very short landscape viewports fall back to page scrolling. Updated foursome browser test verifies stationary overview, internal scrolling, score entry and reset. Pending CI and release approval.

### Refined Hole spacing (2026-12-11)
Owner clarified that the visual adjustment should be minimal: slightly larger hole number (42 to 48px) and a little space around that row only. Reverted the broader header, tabs, controls, player-card typography/padding and pencil-footer styling of the preceding iteration. Kept the single thin divider and independent player scrolling when needed; the pencil sits immediately after short lists and remains outside the scroll region for long lists. Test uses a shorter phone viewport to exercise actual overflow rather than forcing four players to scroll on taller screens. Pending CI and owner deployment approval.

### Lock-screen integration and follow-up (2026-12-12)
Native branch build was installed while production web still sent only the signed-in golfer, so the card showed You instead of the group. This PR supplies the full roster when deployed. Native follow-up increases lock-screen score numbers and hit-area height, separates full-width Skip and Save buttons, and shows two golfers per page rather than four tiny rows. The web browser test previously failed because it checked scrolling before React rendered the new hole; the scroll region is now keyed by hole and the test waits for the rendered hole. Native and web checks and release approvals pending; actual device height and touch behavior still need verification.


### Voice-note GPS (2026-12-13; live: database change applied and #119 merged on Paul's yes)
One high-accuracy GPS request at microphone tap, in parallel with recording; first successfully transcribed clip owns the location. Fresh fixes within five seconds and 100 m reported accuracy only. No tracking between notes, no GPS requirement to save. The optional location is private and travels with the existing offline note queue. Original position survives edits; removing a note removes its position. Added a backwards-compatible writer-only RPC and tests. Apply the new migration before deploying the web code, with owner's separate approval. Actual iPhone permission/accuracy and CI still need verification. Green yardages and club/shot inference are separate follow-up work.

### Pilot green coordinates (2026-12-13)
OpenStreetMap-derived front/center/back points for 45 holes in Chatham Seaside Links, Eastward Ho! and Brookline Golf Course (Putterham) in `data/course-geometry/ma-pilot.json`. Matched numbered routes to distinct greens and checked the existing production geometry validator read-only. Data staged, not accepted or enabled in production. No surveyed pin or tee locations; review and approved import still required.

### Release reconciliation and audit (2026-12-13)
Paul approved, and Claude did: applied `20270101232000_journal_location.sql` (recorded; 0 files waiting), merged #119 (main `dabc907`), closed #118 as a duplicate whose database file shared the same version number. Main checked after the merge: typecheck, all 462 tests including the database ones, both builds and the phone walkthrough pass; Vercel built it; the course library matches the course files; no secrets or unsafe HTML found.
Audit fixes on branch `claude/audit-fixes` (merged on Paul's yes, 2026-12-14): (1) tests and the note box's example text used real club members' first names; replaced with made-up ones, per the rule above. (2) Inside the iPhone app, the web side waited with no time limit for the app to answer about the sign-in session; it now waits at most 10 seconds and keeps the session it has. (3) Eastward Ho! tee choices on a back-nine round were labelled with the 18-hole par (Par 72 / Par 71); they now show the par of the holes being played. Labels only; the 18th's par choice and its rating are unchanged.

### Yards to the green on the Hole screen (2026-12-13; merged on Paul's yes 2026-12-14; live: `course_intel` switched on 2026-12-14 on Paul's yes)
Picked up from the GPS handoff (issue #120, step 3), then built to Paul's 2026-12-13 decision: "there can be continuous gps, ignore that handoff". While a player in a live round has the Hole screen open on a hole with an accepted green, the screen shows front, MIDDLE (largest) and back in yards, updating as they walk. Labelled "Middle of green, not the pin", with the GPS accuracy, and "last update X" when the reading is more than a minute old. The phone follows the position only while that screen is visible: it stops when the app goes to the background, when the round is not live, on a hole with no green, and when leaving the screen (`watchPosition` / `clearWatch`; the location guard test allows exactly this one place). The position is used on screen only: not stored, not sent to the server, not given to the AI. No numbers when GPS accuracy is worse than 30 m ("Waiting for a better GPS fix"), or when the golfer is more than 700 yards from the green ("Is this the hole you are on?"). Location turned off gets a plain message and a "Try again" button. Holes with no accepted green show nothing; greens are matched by course and hole number only. Greens come from `course_geometry_view` (accepted revisions only), are kept on the phone for no-signal play, and need the server switch `course_intel`, which is off. Guests get none. Math in `v2/src/domain/courses/rangefinder.ts` (hand-worked tests); the walk-through moves a fake phone and checks the numbers change (170 then 109 yards) and that following stops on a hole with no green. Merged on Paul's yes (2026-12-14); Paul then said yes to `course_intel`, switched on 2026-12-14 (`V2 database`, switch mode), so members in a live round see it. No database change. Real iPhone checks (accuracy on the course, battery over a round) still need Paul.

### Greens for all 13 courses (2026-12-13; live: loaded on Paul's yes, 225 accepted greens; job `V2 add courses`, modes greens-check / greens-apply)
Paul approved (2026-12-13) accepting the three pilot courses' greens and adding the other ten "the same way": approximate green middles, not surveyed pins. `data/course-geometry/club-greens.json` has front / middle / back for all 225 holes of the 13 library courses, made by `v2/scripts/greens-from-osm.mjs` from OpenStreetMap (credited: OpenStreetMap contributors, ODbL 1.0). Method: each numbered hole path inside the course's own mapped boundary is matched to the mapped green at its end; where two paths share a number (a second loop, a neighbouring course) the one that fits the card's yardage, the main loop and the par wins; the middle is the centre of the green's outline, and front / back are the outline's nearest and farthest edges along the line of approach. Two holes on one green are dropped rather than guessed. Checks (`tests/unit/greensData.test.ts`): every hole of every course exactly once, every green passes the geometry checks and is 8 to 70 m deep, no two greens within 15 m, and the three pilot courses agree with the earlier independent pilot to within 2 m. Loaded by the `V2 add courses` job, modes `greens-check` (reads only: runs the load and rolls it back) and `greens-apply` (`v2/db/ops/add-greens.sql`): a waiting proposal for the same green (within 5 m) is accepted as it is, the rest are added as accepted revisions with the owner as reviewer, every acceptance is in the audit log, an accepted green is left alone, nothing is removed, a green failing the checks stops the whole load, and running it twice adds nothing (`tests/db/addGreens.test.ts`). Loaded 2026-12-13 with `greens-apply` (run 49142725657): 45 waiting pilot greens accepted as they were, 180 added, 0 failed; the table now holds 225 accepted greens. `course_intel` was switched on 2026-12-14 on Paul's yes, so members see the yardages.

### Round extras rebuilt on today's screens (2026-12-13, revised 2026-12-14; merged in #121 on Paul's yes)
Paul closed #106 and #107 (superseded by #114–#117) and asked for the still-new parts on the current screens, one commit each: (1) Play again: built, then taken out on 2026-12-14 at Paul's request ("not really practical"); not planned. (2) Check before finishing: each missing score or required putt is a link straight to that hole; the button reads "Finish with blanks" when holes are blank. (3) The Games tab opens with a leaderboard with a Gross / Net switch; the Standings tab is gone (old links open Games). (4) Back and Next moved to a bar at the bottom of the Hole screen, with the note button between them. Changed on Paul's review of 2026-12-14 (kept the bottom bar): the Games tab is now called **Competition** ("Compete" is already the bottom bar's name), and there is **no Finish tab while playing**. Finishing starts from Finish on the last hole (in place of Next) or from the back arrow, whose sheet now offers Pause round / Finish round / Delete round (Close keeps playing); both lead to the check before finishing, which has a Keep playing button and no longer carries Delete. A finished round shows a Round tab (summary, recap, review). No database change, no switch.

### The Hole tab no longer pulls the golfer back to a hole left blank (2026-12-15; live: merged in #125 on Paul's yes)
Paul's 2026-12-15 round: the app "kept bringing me back to hole 3". Cause: "the hole you are on" was guessed as the first hole where anyone's score was blank, so a hole left blank (scored later from notes) pulled the Hole tab, Keep playing, the lock-screen card and the hole a spoken note is filed under back to it. Since #124 a spoken score in a note is saved to that note's hole, so it could also put a score on the wrong hole. Fix: `v2/src/domain/round/whereAmI.ts` (hand-worked tests in `tests/unit/whereAmI.test.ts`): the hole after your furthest scored hole, or the hole you last opened on this phone if that is no earlier (`v2/src/data/holeMemory.ts`, kept for this browser session only). The lock-screen card asks for the first hole from there on without your score. `nextHole` (the Card tab's "first blank" rule) is unchanged. No database change.

### Round export for review (2026-12-15; merged in #125)
`V2 import rounds` job, mode `export-latest` (reads only, inside a read-only transaction): the owner's most recent round (`v2/db/ops/export-latest-round.sql`): the round and layout, the owner's own scores, score changes and notes (with their GPS points), and the course's accepted geometry. Other players appear only as a count; guests' names and scores are never exported (`tests/db/exportRound.test.ts`). The job needs a public key from the session (input `key`), encrypts the file before upload, keeps the artifact one day, and prints counts only, so the public log and artifact hold no member content. Used once on 2026-12-15 to rebuild Paul's Brookline round; the download was deleted after use.

### Tee boxes for 12 of the 13 courses (2026-12-15; live: merged and loaded on Paul's yes, 2026-12-15)
Paul asked (2026-12-15) for the app to know where the tee boxes are, from OpenStreetMap. `v2/scripts/greens-from-osm.mjs` now also reads mapped tee boxes (golf=tee). A box belongs to a hole when it is near the start of that hole's path (within 150 m, nearer than to any other hole's start, within 60 m of the path). Its playing length is measured to the path and then along it to the green's middle; each tee on the card takes the box nearest its yardage (within 15 yd or 5%). Tees more than 20 yd apart on the card never share a box: the box keeps the tee it fits best, or none if two fit equally. Unmatched tees are left out, not guessed. Result in `data/course-geometry/club-greens.json`: 936 tee points on 207 of 225 holes; greens unchanged. Black Rock has no tee boxes mapped, so it has none. Checked against the card: median 5 yd off, 90% within 14 yd, worst 26 yd. Tests (`tests/unit/greensData.test.ts`): every tee name is on the card, no tee is farther from its green than its yardage + 20 yd or nearer than 60% of it, no far-apart tees share a box, plus hand-worked matching cases. Loading: `add-greens.sql` (job `V2 add courses`, `greens-check` / `greens-apply`) now gives an accepted green that has no tees a new accepted revision: the same body plus the file's tees, only when it is the same green (middles within 5 m, the rule already used for a waiting proposal). The read-only `greens-check` on 2026-12-15 (after a job fix: the bigger file is now read by psql itself, not passed on the command line) showed 200 greens would get their tees, 25 left as they are (18 with no mapped tees, 7 pilot greens 1–5 m off under the earlier 1 m rule; now 5 m), 0 failed, and the rollback left 225 accepted. Tees someone already set are left alone, the earlier revision stays as history, every new revision is in the audit log, and a second run adds nothing (`tests/db/addGreens.test.ts`). No screen uses tees yet; they are for working out where shots were hit from. **Loaded 2026-12-15 on Paul's yes** (`greens-apply`, run 49677590255): 207 accepted greens given their tees, 18 left alone, 0 failed; the table now holds 432 accepted revisions (225 greens, 207 of them with a newer revision carrying tees). Check my round uses them for its GPS clue.

### Check my round (2026-12-15; live on Paul's yes, 2026-12-15)
Paul asked (2026-12-15) for the app to do what was done by hand for his Brookline round: "look at the notes and the scorecard and flag issues and then offer to fix in the app". A card on the Round tab (under Check before finishing while playing, and on a finished round), for a member who played and has notes on the round. App flag `roundCheck` (on).
- **On the phone, no AI, works with no signal** (`v2/src/domain/round/roundCheck.ts`, hand-worked tests in `tests/unit/roundCheck.test.ts`; checked against Paul's real round in the session, where it found exactly the five misfiled notes found by hand). Notes on the wrong hole: the notes, oldest first, should walk forward through the holes; each note's hole is chosen at the least cost, so a move is offered only when something supports it: a tee-shot note after that hole was finished or past the tee, a note going back to an earlier hole while describing a tee shot or a putt, a note naming its hole ("teed off on six"), or a note recorded with GPS on another hole (only where that hole's tees are known, since a tee often sits beside another hole's green). An afterthought with none of these is left where it is; a note is moved forward more readily than back, because the app files notes behind the golfer. The card, with the notes where they belong: putts the notes state ("2 putts"), a score they state ("tapped in for bogey", "that's a par", "made a 6", a note that is just "Seven"), a penalty they describe with none recorded, zero putts with no chip-in mentioned, and notes on a hole with no score. A sentence naming another player ("Gus made par") is never read as the golfer's own. Two different numbers for one hole: no claim. Score times are not used for rounds on the server (the phone does not receive them).
- **Fixes**, each only when tapped: Move to hole N (the normal note save; the note's GPS point stays), Make it N / N putts / Record 1 penalty (the round's audited score command). On a finished round the scorekeeper's fix reopens the round, makes the change and finishes it again, all in the round's history; anyone else is told to ask the scorekeeper. Fix all applies the on-phone fixes with a single answer. Leave it hides a finding on this phone (cleared on sign-out).
- **Look closer with AI** (server task `review` in `v2/server/ai/tasks.ts`, under the existing switch `ai_notes`, which is on; 10 a day per golfer): counts the strokes the notes describe on each hole (e.g. 3 wood into the water, drop, 8 iron, chip, 2 putts = 6), using the phone's placement of misfiled notes. Every shot must quote the golfer's own words or it is dropped, the total is always the sum of the shots, and a score is offered only for a hole told from tee to holing out (`tests/unit/review.test.ts`). It adds what the phone did not find (`reviewFindings`), never in Fix all, each marked AI, plus "Your shots, from your notes": the clubs hit and where they went, hole by hole. Only the golfer's own notes and own card are sent. Design lab: any round fixture, after a note on a hole.
- Walk-through: a tee-shot note saved on hole 6 after hole 7's tee shot is flagged, one tap moves it, and the check agrees after a reload; at phone width, no sideways scroll.
**Live 2026-12-15, on Paul's yes to all four steps:** merged (pull request #125, which also carried the hole 3 fix, the round export and the tee boxes); tee boxes loaded (above); `compete`, `invite` and `ai` deployed with `with_ai` (run 49677593280, all three answering the address checks); `ai_notes` was already on (run 49678062635 printed on -> on). No database change. Not yet tried against the real model: the first Look closer with AI will be on a real round.

### A ghost is always named as one (2026-12-16; live: merged in #127 on Paul's yes)
Paul's screenshot (2026-12-16): playing his own ghost, the leaderboard read "1. Paul / 2. Paul" and the match "Paul 2 up through 5", so there was no telling which Paul was which. The server stores a ghost under its golfer's name, and only the Hole tab added a label. Now `v2/src/domain/round/names.ts` (`shownNames`, hand-worked tests in `tests/unit/names.test.ts`) gives every round screen one rule: a ghost reads "Ghost Paul", a simulated golfer "Simulated golfer"; two ghosts that would still share a name get the day each was played ("Ghost Paul (Dec 3)"), then a number; live golfers keep their own names. Used by game results (so match, skins, wolf and the other game lines say "Ghost Paul 2 up"), the leaderboard (ghost in italics), the scorecard, the Hole tab ("Ghost Paul · Dec 3, 2026"), Check before finishing, the Feed and the lock-screen card. Nothing stored changes; no database change, no deploy. Design lab: "Ghost: my own round from May, match play, 5 holes in".

### The private recap and Read my notes ran out of room (2026-12-16; live: merged in #127 and `ai` deployed on Paul's yes, run 49706427796)
Paul's screenshot (2026-12-16): Generate personal recap said "The answer did not come back in a form the app can trust". The `V2 database` `list` job (run 49695706041) showed why: all three private recaps stopped at exactly 2000 of 2000 tokens (cut off mid-answer, so rightly refused), and Read my notes on 2026-12-15 stopped at 4000 of 4000 (35 notes). Even uncut, the recap would have passed the 2000-character limit. Fix in `v2/server/ai/tasks.ts`: the private recap is told its length (under 300 words, three or four headings), is given the score against par so it need not work it out, is told not to make new figures (averages, percentages), may be up to 3000 characters (the shared recap stays at 2000), and has 3000 tokens of room; Read my notes lists at most 40 facts with short values and has 8000 tokens and 75 s; Look closer with AI has 9000 tokens and 90 s for an 18-hole round of notes. A made-up number, a cut-off answer or an over-long one is still refused (`tests/db/ai.test.ts`). Measured speed is about 130–155 tokens a second, so each fits its time limit. Deployed 2026-12-16 with `V2 deploy functions` (`with_ai`, run 49706427796; all three functions answering the address checks). No database change, no app change. Not yet tried against the real model with these limits.
