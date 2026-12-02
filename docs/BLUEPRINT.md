# The Press: blueprint

Last updated for version 0.12.2.

This describes what the golf scoring app does today, in plain words. It is read by the idea assistant so it can tell when an idea asks for something that already exists, or clashes with how the app works. It is updated every time an idea is built. It does not describe the Build board where members discuss ideas.

## What the app is

The Press is a phone-first web app for one small group of friends (3 to 10 people). The look is a printed club scorecard (cream paper, black ink rules, serif type). Members open it in their phone browser. It opens instantly and updates itself the next time it is opened. Scores can be entered with no signal (see below); everything else needs a connection.

Everyone joins and signs in with just their email: there is no group code, no code sent by email and no password. Typing an email that has an account signs straight in to it on any phone; a new email asks for the name the group will see, and that person has joined (never as an admin). Admins can see every account, merge a member's duplicate accounts into one, and make other members admins. Paul is an admin.

The app is the golf app (the Use side), with four tabs at the bottom: Feed, Play, Book and Home. Feed and Book only say "coming soon" when tapped (Book will be the ledger, who owes whom). Home is your own page (handicap, stats, your rounds) with links to Rounds and Courses. The build board, where the group discusses ideas for the app, is reached only from a small "Help build this app" link at the bottom of Home; it is not described here.

## Home: your handicap index and stats

- Under the member's name on Home is just their handicap index as a number (entered, or from their latest imported round; "Add your handicap" if neither). Tapping it opens "Update your handicap": the new index and an "As of" date (today, or earlier, never later).
- An index is written like 14.2, or +1.5 for a plus handicap (stored as -1.5). Allowed range: +10 to 54. It can be cleared: that player plays off scratch. Nobody can change someone else's index. Every update is kept with its date. There is no GHIN connection; the index is typed by hand.
- Home also shows the member's latest rounds and simple stats across every round they have (played in the app and imported): rounds, average and best 18-hole gross, fairways hit %, greens in regulation %, and putts per 18. Fairways, greens and putts count only holes where they were recorded.

## Rounds (your round history)

- Opened from "All rounds" next to Your rounds on Home: every round the member has, newest first, played in the app or imported (one member's GHIN history was loaded by the maintainers).
- At the top: the handicap index, then numbers across all of them: rounds, average and best 18-hole score, average and best 9-hole score, putts per 18, fairways %, greens %, and best differential. Averages and best differential count only rounds where every hole was played; fairways, greens and putts count only holes where they were recorded.
- **Import a round** (button on the Rounds page): add a round played elsewhere, from a **photo of the scorecard** (taken or already saved, up to 2; the assistant reads course, date, tees, rating and slope, pars, stroke indexes and every player's scores and fairways; the member picks their row, checks every value and saves; the photo is then deleted) or **typed in** (date, course, tees, optional rating and slope, 18 holes or a nine, then par, score, optional putts and fairway per hole, or just the total). A running total shows score, to par and differential ((113 / slope) x (score - rating)). Scores are as entered. A member can remove a round they imported, never GHIN ones.
- Each past round shows the course, date, 9 or 18 holes (or "14 of 18 holes"), tees, differential and score to par; tapping it opens its hole-by-hole card (par, score, and putts, fairways and greens where recorded) with the rating, slope and index going in. A total-only round says so. GHIN scores are adjusted gross, as posted. App rounds open their Standings.

## Courses

- A shared course library: search by name or town, open a course to see its tees (name, course rating, slope, par), each hole's par and stroke index, yardages if entered, and a history of who added, edited, verified or corrected it.
- **Adding a course:** scan the scorecard or type it in. Before a new course is created, look-alike names are checked ("Is this Granite Links?") so the same course is not added twice.
- **Scorecard scan:** the member takes a photo of a blank card or chooses one already saved (front and back, up to 2 photos). The assistant reads it into a draft (name, each hole's par and stroke index, each tee's rating, slope and yardages). The draft always opens on a check-and-edit screen; values it could not read are blank with a note. Nothing is saved until the member taps Save. The photo is deleted after reading. A member can scan up to 10 cards an hour.
- **Checks (as you type, and again when saving):** 9 or 18 holes; every hole has a par of 3 to 6; stroke indexes are all different, 1 to 18 on 18 holes, or on 9 holes 1 to 9, all odd or all even; pars add up to 60 to 74 (27 to 37 for 9 holes); slope 55 to 155; course rating 55 to 80 (27 to 40 for 9 holes); each tee's par equals the sum of the hole pars; yardages 30 to 800; tee names differ. Problems are highlighted on the field.
- A scanned course counts as verified; a typed one shows "Not verified yet" until any member checks it against the real card and taps "mark it verified".
- **Corrections:** a course can be edited freely until a round is played on it. After that, a change needs a reason and is logged as a flagged correction. A set of tees that has been played cannot be removed, and the number of holes cannot change. Finished rounds keep their own handicap snapshots.

## Play: rounds

- **Start a round** takes four steps, and nothing is saved until Tee off:
  1. Course and tees: search the library, pick the course, its tees (each showing rating and slope), 18 holes, front 9 or back 9 (a 9-hole course is 9), and the date (today or earlier).
  2. Who's playing: 1 to 8 players from the group in tee order (move up, remove, add), each showing index and course handicap. There is no switch for stats: putts, fairways and greens are always tracked for you (the member starting the round) and never for the other players. The tee order also sets the Wolf rotation.
  3. Games: switch on Skins, Wolf, Nassau or Match play and set each one's handicap %, money value and options (skins carry-over, Wolf points, the two players for Nassau and Match). A game that does not fit (wrong number of players, Nassau on 9 holes) cannot be switched on.
  4. Review: a starter's sheet with the course, tees, date, each player's course handicap and the strokes each gets in each game, then Tee off. Tee off starts the round and adds the chosen games.
- **Course handicap** = index x slope / 113 + (course rating - par), rounded to the nearest whole number (.5 rounds up). On 9 holes of an 18-hole course it is half the 18-hole figure (before rounding). On a 9-hole course the index is halved. No index means no handicap.
- **Snapshots:** when a round starts, each player's index and course handicap are saved with the round, so later index or course changes never change an old round.
- **Handicap strokes** go to holes by stroke index, hardest (1) first; more strokes than holes wraps round, so some holes get two. Dots by a player's name on the hole screen show their strokes on that hole.
- **A round has three views:** Hole, Card and Standings.
- **Hole-by-hole scoring:** one hole at a time: a large hole number with par, stroke index and yardage (no picture), and a strip of hole numbers to jump around. A games box shows each game on this hole: skins riding (and carried over) or won, who is the Wolf with the call buttons, how any match or Nassau stands. Each player has a big number showing par to start; tap it to give that score, or use minus and plus. Scores are coloured (under par green, over par orange/red). Anyone in the round can enter, fix or clear anyone's score; every change is kept in a history.
- **Holes that play two ways:** a card can give a hole two pars (3/4, 4/5 or 5/6, when the tee is sometimes moved), and each tee can record the rating and slope with those holes at the longer par. Starting a round on such a course asks for each one: the shorter par, the longer, or Don't know (shown as 4/5 everywhere, left out of to-par, and asked again when the hole comes up). Pressing and holding the par on the Hole screen lets any player change that hole for this round only: its par, and optionally its handicap ranking (the holes in between move by one). The rating and slope follow: the recorded layout, or an estimate of 0.2 rating and 1 slope per stroke of par; every player's course handicap for the round is worked out again. The course itself never changes.
- **Optional stats** for players who track them: putts, tee shot (left, fairway, right; not on par 3s), penalties, and green in regulation. GIR is worked out automatically (on the green in par minus 2 or fewer: strokes minus putts); a player can override it to yes or no, or back to automatic.
- **No signal:** scores entered offline are saved on the phone, shown as entered with no message, and sent automatically when the phone is back online. Finishing the round while some scores are still unsent asks to wait until they are sent.
- **Notes:** in a round in progress, a pencil button (bottom right of Hole, Card and Standings) opens a note sheet ("these notes are for hole N") and starts listening if the phone allows it (else the keyboard's microphone). The assistant reads the note as golf talk and fills in the member's own card: the score only when stated or every shot is described, plus putts, tee shot, green in regulation and penalties; naming another hole fills that hole. An Undo line shows what was filled in; stats said before a hole is scored wait for it. A fourth round tab, Notes, lists everything said about the round, newest first, with a big box to add more. Notes are private and wait on the phone with no signal.
- **Live:** scores entered on other phones appear on everyone's screen within seconds.
- **Card:** the full scorecard, every player and hole with out, in and total, par and stroke index rows, course handicaps, and net total.
- **Standings:** a leaderboard by net to par over the holes each player has scored (gross, holes played, course handicap and any stats), what would change hands across all games if the round ended now, each game's table with its settings, remove and settle buttons, Add a game, and Finish the round. A finished round can be reopened to fix a score. An unscored round can be deleted.
- **Play home:** rounds being played now (yours first) and recent finished rounds.

## Games (side games inside a round)

Games are added to a round at any time, even after it is finished, because they all read the same hole scores. Up to 6 games per round. Each game has its own players, a handicap allowance (0 to 100% of each course handicap; the lowest player plays off zero and gives the difference to the others on the hardest holes first) and an optional money value. A hole counts in a game once every player in it has a score.

- **Skins** (2 to 8 players): lowest net score on a hole wins a skin. A tie carries the skin to the next hole (carry-over can be turned off). Skins are counted in hole order and stop at the first unfinished hole. Each skin is paid by every other player (value per skin).
- **Match play** (2 players): lower net wins the hole; ends when one player is more holes up than holes left ("3 and 2"), or after the last hole ("1 up", or "Halved"). Value goes to the winner.
- **Nassau** (2 players, 18-hole rounds only): three match-play bets, front nine, back nine and overall, each worth the value; strokes come from the whole round; a tied bet is a push. No presses.
- **Wolf** (3 or 4 players): the Wolf rotates through the tee order (hole 1 the first player, and so on). On each hole the Wolf picks a partner, goes Lone Wolf, or calls Blind Wolf; the calls are tapped on the hole screen by any player. The side with the lowest best net ball wins the hole. Points (adjustable): partners win 1 each; Lone Wolf wins 2, loses 1 to each other player; Blind Wolf wins 4, loses 2; tied hole 0. Money: each pair settles the difference in points times the value.
- Each game shows live standings: points, strokes received, and money.
- **Settling a game:** once the round is finished, a player taps Settle up; the app shows who pays whom (the fewest payments) and, when confirmed, adds them to the ledger. A settled game is locked.

## The ledger (who owes whom)

- A running ledger for the group, settled outside the app: no payments go through it.
- Entries come from settled games or are added by hand ("I owe" or "owes me", amount, optional note). You can only add entries you are part of.
- Shows your balance, what each person and you owe each other (with Settle up to mark it all paid), the simplest set of payments to square the whole group, unpaid entries, and paid or voided ones.
- Either person on an entry (or the admin) can mark it paid or not paid. Mistakes are voided, never deleted.

## App-wide features that exist

- **How-it-works guide.** A short swipeable guide that can appear when the app opens, with a close button and a "Don't show this again" box. It is switched off for now (since 0.7.5): no splash screen shows at launch.

## Not built yet

A live GHIN connection or any outside handicap service; handicap index calculated from rounds; stableford and other formats beyond the games above; Nassau presses; teams other than Wolf partners; tee times; season leaderboards; challenges between members; Coach (notes read back, round summaries, course notes); payments inside the app.


## Development branch: Championship and Round Journal (not deployed)

The championship lab is linked from Play on this branch. It is an isolated browser-local experience, not the live shared tournament. It supports manual seeding (2–32), adjustable stage dates and best-of-1/3/5, byes, alternate first golfer, custom rated scorecards, same-par-first deterministic hole optimization, independent handicap allocation, net-to-par scoring, partial statistics, progressive reveals, archive, and local results feed. Raw data in the lab is inspectable by the browser owner and the dates are advisory. The lab is for testing, not official competition.

The proposed shared championship backend stores an authoritative state privately and returns actor-specific projections; players must lock their course and handicap before posting, the first card stays sealed, only the current chasing hole is available to reveal, and submitted scores are immutable. The draft SQL is in docs/championship-storage-proposal.sql and must not be run without approval. The edge endpoint is disabled by default. A live integration, verified sign-in, tested storage/RLS deployment, approved course/handicap snapshots, and source-round imports remain prerequisites. The pairing and handicap rules are experimental, not an officially validated WHS format.

### Round Journal

The existing notes capability is extended, not replaced. Current/previous-hole buttons open the existing voice dictation sheet with a selectable hole, and the golfer may speak during play or recap the whole hole. The original transcript and parsed result remain in the private round_notes record. The journal shows entries grouped by their selected hole and the extracted facts and shot descriptions (including references to other holes); multiple entries remain separate. No audio file is saved; the browser's speech recognizer or keyboard dictation supplies text. Unavailable statistics stay unknown. Structured extraction adds optional bunker stroke count and explicit shot stage, starting lie and finishing position; the assistant never assumes a partial note begins with a tee shot or converts an intended shot into an actual shot. Bunker count lives in the private journal result, not yet in the native hole_scores table. Existing scorecard updates/undo continue for previously supported fields.

Three future consumers use the same journal:
- Match summaries: derive factual recaps from completed, approved shareable facts and actual competitive results, never disclose the raw private transcript.
- Progressive replay: copy only explicitly approved structured golf events into a sealed competition snapshot; gate by current paired hole and recorded stage; do not expose raw note text, score or later stages early. Do not infer exact chronology from aggregate stats or automatically combine overlapping descriptions. Missing events are unknown.
- Coach: private player-only retrieval of raw notes and structured facts across prior holes, rounds and courses; distinguish observation, intention and outcome, and cite the originating hole/round.

The match service presently supports stage-gated aggregate statistics; journal-to-match consent and sharing, generated recaps, and longitudinal Coach are not connected yet. Existing notes privacy and authentication are unchanged. No new deployment or database change has been performed.

### Primary navigation and club identity

On this branch, Feed (fox), Play (flag), Cup (original scallop shell) and Home (lighthouse) are the four primary tabs. The Press Cup is the season-long championship, with its bracket, matches, title and historical records. No stakes are required for the Cup. The existing ledger is retained under Home > Club utilities; optional stakes in ordinary games are collapsed by default when zero. Existing balances and games are not removed. The local Cup lab uses the same four labels and shell emblem. The championship backend remains disabled and must not be considered production-ready.
