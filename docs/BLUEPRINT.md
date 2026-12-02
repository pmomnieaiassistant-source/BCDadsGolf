# The Press: blueprint

Last updated for version 0.13.0.

This describes what the golf scoring app does today, in plain words. It is read by the idea assistant so it can tell when an idea asks for something that already exists, or clashes with how the app works. It is updated every time an idea is built. It does not describe the Build board where members discuss ideas.

## What the app is

The Press is a phone-first web app for one small group of friends (3 to 10 people). The look is a printed club scorecard (cream paper, black ink rules, serif type). Members open it in their phone browser. It opens instantly and updates itself the next time it is opened. Scores can be entered with no signal (see below); everything else needs a connection.

Everyone joins and signs in with just their email: there is no group code, no code sent by email and no password. Typing an email that has an account signs straight in to it on any phone; a new email asks for the name the group will see, and that person has joined (never as an admin). Admins can see every account, merge a member's duplicate accounts into one, and make other members admins. Paul is an admin.

Four tabs use the original drawings: Feed (fox, recent completed club rounds), Play (flag, start and score rounds), Cup (scallop shell, championship lab) and Home (lighthouse, handicap, stats, rounds, courses and Coach). The ledger is tucked under Home > Club utilities; betting is optional. The Build board is reached from Help build this app on Home.

## Home: your handicap index and stats

- Under the member's name on Home is just their handicap index as a number (entered, or from their latest imported round; "Add your handicap" if neither). Tapping it opens "Update your handicap": the new index and an "As of" date (today, or earlier, never later).
- An index is written like 14.2, or +1.5 for a plus handicap (stored as -1.5). Allowed range: +10 to 54. It can be cleared: that player plays off scratch. Nobody can change someone else's index. Every update is kept with its date. There is no GHIN connection; the index is typed by hand.
- Home also shows the member's latest rounds and simple stats across every round they have (played in the app and imported): rounds, average and best 18-hole gross, fairways hit %, greens in regulation %, and putts per 18. Fairways, greens and putts count only holes where they were recorded.

## Rounds (your round history)

- Opened from "All rounds" next to Your rounds on Home: every round the member has, newest first, played in the app or imported (one member's GHIN history was loaded by the maintainers).
- At the top: the handicap index, then numbers across all of them: rounds, average and best 18-hole score, average and best 9-hole score, putts per 18, fairways %, greens %, and best differential. Averages and best differential count only rounds where every hole was played; fairways, greens and putts count only holes where they were recorded.
- **Import a round:** photo of a filled scorecard (up to two) or manual entry. Review course, tees, date, ratings, hole pars, scores and available stats, or enter total only. Photo is deleted after reading. Differential = 113 / slope × (score − rating). Members can remove their own manual/scanned imports, never GHIN ones.
- Each past round shows the course, date, 9 or 18 holes (or "14 of 18 holes"), tees, differential and score to par; tapping it opens its hole-by-hole card (par, score, and putts, fairways and greens where recorded) with the rating, slope and index going in. A total-only round says so. GHIN scores are adjusted gross, as posted. App rounds open their Standings.

## Courses

- A shared course library: search by name or town, open a course to see its tees (name, course rating, slope, par), each hole's par and stroke index, yardages if entered, and a history of who added, edited, verified or corrected it.
- **Adding a course:** scan the scorecard or type it in. Before a new course is created, look-alike names are checked ("Is this Granite Links?") so the same course is not added twice.
- **Scorecard scan:** the member takes a photo of a blank card or chooses one already saved (front and back, up to 2 photos). The assistant reads it into a draft (name, each hole's par and stroke index, each tee's rating, slope and yardages). The draft always opens on a check-and-edit screen; values it could not read are blank with a note. Nothing is saved until the member taps Save. The photo is deleted after reading. A member can scan up to 10 cards an hour.
- **Checks:** 9 or 18 holes; pars 3–6, unique valid stroke indexes, valid course totals, ratings, slopes, tee names and yardages. Problems are highlighted.
- A scanned course counts as verified; a typed one shows "Not verified yet" until any member checks it against the real card and taps "mark it verified".
- Played courses require a logged reason for corrections; played tees cannot be removed and finished rounds retain their snapshots.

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
- **Hole scoring:** large number, par, stroke index, yardage, hole strip and games box. Tap par or plus/minus; colors indicate relative to par. Players can enter, fix or clear anyone's score; changes are logged.
- **Alternate pars:** 3/4, 4/5 or 5/6 holes can use an alternate rated layout. Setup asks shorter, longer or unknown; unknown is excluded from to-par. Long-press par to change this round's par or stroke index; rating, slope and handicaps recompute (estimate if no alternate rating). Course and finished rounds remain unchanged.
- **Optional stats** for players who track them: putts, tee shot (left, fairway, right; not on par 3s), penalties, and green in regulation. GIR is worked out automatically (on the green in par minus 2 or fewer: strokes minus putts); a player can override it to yes or no, or back to automatic.
- **No signal:** scores entered offline are saved on the phone, shown as entered with no message, and sent automatically when the phone is back online. Finishing the round while some scores are still unsent asks to wait until they are sent.
- **Round Journal:** the small round green pencil at bottom right is the only note-taking launcher in an in-progress round, including the Journal tab. It opens a dictation sheet defaulting to the current hole; select a previous hole or mention another hole while speaking. Browser speech recognition or keyboard dictation supplies text; no audio file is saved. The assistant fills the member's own score only when stated or every shot is described, and reads putts, tee shot, GIR and penalties; Undo is available. Stats said before scoring wait for the score. Notes and extracted facts stay private and queue offline. The Journal tab groups saved descriptions by hole and offers review/copy of structured shot facts, excluding private transcripts and comments. Expanded AI extraction of bunker strokes and shot stages is pending backend deployment.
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

Direct GHIN connection, calculated handicap index, additional side-game formats, Nassau presses, tee times, live shared Cup, conversational AI coaching, automatic match prose, and in-app payments.


## Cup and Coach

- Cup opens a clearly labeled browser-local championship lab: 2–32 seeded players, stage dates, single/best-of-three/best-of-five series, byes, alternating first golfer, course snapshots, same-par-first hole pairing (then stroke index and relative yardage), independent handicaps and net-to-par match scoring. Enter actual hole scores or review a pasted CSV. Optional stats and reviewed journal facts support staged opponent reveals. Results advance the bracket, create local recaps and archives. Lab data is device-local and inspectable; dates are advisory. This custom scoring format is experimental, not official WHS match play.
- Home > Coach shows private journal-derived tee tendencies, putts, GIR, penalties, club distances and course memories, with recorded sample sizes. Overlapping notes are not summed; the most detailed single shot description per hole is used. It is descriptive analysis, not conversational AI.
- Shared Cup frontend and server code exist but are disabled pending storage approval, backend integration and testing. Existing email-only sign-in remains by owner's decision. No existing scores or account settings are changed.
