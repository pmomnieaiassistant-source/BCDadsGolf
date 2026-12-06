# The Press V2: handoff for the visual redesign

For whoever builds the new look (ChatGPT's visual branch). The infrastructure branch `claude/infra-phase-two` adds
data and rules; it changes as little of the look as it can. This page says what each new feature gives a screen,
which states a screen must handle, and the rules a screen must keep. What is switched on or waiting is in
`docs/v2/STATUS.md`.

## How to see the data

Run `npm run dev` in `v2/` and open `#/design-lab`. Every fixture uses made-up golfers and places only.

- **Rounds, chase, cross-course, challenges, season, Feed (rounds), Club, sign-in:** live screens from fixtures, as before.
- **Phase 2 data (for the redesign):** `#/design-lab/data/feed`, `/ai`, `/course`, `/shots`, `/ghosts` show the exact
  shapes the app's ports return, with every state (`src/design-lab/phase2.ts`). Build screens from these, and read
  them through the port, not from the file.

## Rules every screen keeps

1. **Member text is text.** Names, comments, notes, course names and challenge terms come from members. Render them
   as text (React does), never as markup, never with `dangerouslySetInnerHTML`, and never treat them as instructions.
2. **Concealment is the server's job; do not undo it.** A sealed round (an async challenge before the reveal), a
   private round and someone else's challenge never come back from the server. A screen never works out or guesses a
   hidden score, and never shows "sealed" details beyond what the port returns.
3. **Switched off is a normal state.** Each new feature has a server switch. While it is off, the port answers
   "This is switched off." Show that calmly, or hide the entry point when the app flag is off. Hiding a button is not
   the protection; the server is.
4. **Plain words.** Use the server's messages as they are; they are written for golfers. No codes, no provider names.
5. **Phone first.** 390 px wide, no sideways scroll. The walk-through
   (`node tests/e2e/flow.cjs`) fails on sideways scroll or a console error.
6. **Retries are safe.** Comments, proposals and requests carry an id made on the phone; sending twice adds once.
   A screen may resend after a lost reply.

## Feed and following (`src/data/social.ts`, server switch `social`, app flag `feed`)

Port `SocialPort`: `follows()`, `follow(id, on, liveAlerts)`, `events(before?)`, `round(roundId)`,
`comment(roundId, body, id?)`, `removeComment(id)`, `react(roundId, kind, on)`, `notices()`, `markRead(upTo)`.

- **Feed list:** `FeedEvent` rows, newest first, paged with `events(lastId)`. Words: `eventText()`. A round event
  pairs with the existing round card (`club_feed` / `feedItem()`) for the scores; events themselves carry none.
  States: empty, loading, switched off, a page that ends.
- **Round thread (also the live chat):** `RoundSocial`: comments oldest first (at most the last 200) and reaction
  counts. Each comment has `mine` (show Remove) and `removed` (show "Removed", the text is gone). Comments are one
  line, at most 500 characters (`COMMENT_MAX`, `cleanComment()` matches the server). States: empty, long text,
  removed, refused (`SOCIAL_REFUSALS`).
- **Reactions:** four kinds, `REACTION_LABEL`: Nice, Wow, Ouch, Well played. One of each per golfer; a tap toggles.
- **Following:** follow or unfollow a club golfer, with or without live alerts. `followers` is a count only.
- **Notices:** `noticeText()`, `unread` for a badge, `markRead(newest id)`. Nothing is pushed to the phone yet.

## AI (`server/ai/`, server switches `ai` plus one per task)

- **Card scan** (`src/components/ScanCard.tsx`, port `AiPort` in `src/data/ai.ts`, rules in `src/domain/scan/scan.ts`):
  a button under the scorecard on a live round, shown only when `status().scan.on`. States (`AI_SCAN_STATES`):
  switched off or not set up (no button), scans left, none left today; then reading (up to a minute), an error in
  plain words, and the result sheet: a summary (`scanSummary`), "Saved on your card" with Undo, "Check before saving"
  ticks grouped by golfer (`readText`: "Hole 7: 5, replaces 6", "hard to read"), and names on the card not in the
  round (card text: render as text). Try it on any live round in the design lab (`labScan`). The AI never saves:
  the screen saves through the round's score commands, so keep that when restyling.
- **Later screens:** journal notes to hole facts (`AI_NOTES_ANSWER`: each fact quotes the golfer's own words; some
  are `inferred` and must look less certain; `questions` are for the golfer to answer; `dropped` counts suggestions
  thrown away; nothing is saved until the golfer accepts it) and a round recap (`AI_RECAP`). Errors are
  `AI_ERRORS`. Never present AI output as fact about a shot the golfer did not describe.

## Course intelligence (`src/domain/courses/geometry.ts`, server switch `course_intel`)

- `LAB_GEOMETRY_VIEW`: for each hole the geometry in use (newest accepted revision) with where it came from
  (`provenance.source`: member, scorecard, survey, import, AI), and, for admins, proposals waiting for review.
- An AI proposal must be clearly marked as the AI's and is never shown as in use until an admin accepts it.
- Artwork is separate from geometry. A picture is drawn from an accepted geometry revision; drawing never changes
  the geometry. Paul's own drawings in `icons/` are his pictures: never redraw them.
- Yardages: `toGreen(from, green)` gives front, middle and back in whole yards, only for points that exist.

## Shots (`src/domain/shots/shots.ts`): contract only

No screen collects location, and GPS is never needed to play. `LAB_SHOTS` shows the record shape, including a shot
with nothing known. Unknown club, lie or place stays blank; a distance is shown only when both ends were recorded.

## Ghosts, games and tournaments (already on screens)

- **Ghost sheet** (`src/components/GhostSheet.tsx`): first "Play against" (`TIER_LABEL` and `TIER_LINE`: these
  tees, other tees, other courses, simulated; a closeness only shows when it has a round, Simulated always shows),
  then how the ghost is chosen (`GHOST_CHOICES`: label and the sentence under it), pool size, the rounds that cannot
  be used with the reason, and agreed extra strokes (hidden behind `ghostExtraStrokes`). The Simulated choice takes a
  handicap index (starts at yours). The setup screen shows "Finding your rounds…" while the pool loads.
- **Add a game** (`src/components/GameSheet.tsx`): which holes (`scopeOptions()`: all, front, back, the rest of the
  round, the next three); games not switched on show "Not switched on yet."
- **Tournaments** (`src/screens/Tournaments.tsx`): a match can be scored "From the round"; the match shows how it
  stands while live and records the result once decided.

## Files both branches may touch

The infrastructure branch changed these screens' behaviour, not their look. Please keep the behaviour (and the
tests) when restyling, and tell Paul if a change here and a redesign collide:
`src/screens/Club.tsx` (the AI key card is gone), `src/screens/Round.tsx` (waiting and refused changes bar, `next` for games, card scan),
`src/components/GhostSheet.tsx`, `src/components/GameSheet.tsx`, `src/screens/Tournaments.tsx` (From the round),
`src/screens/Home.tsx` (Account card), `src/design-lab/DesignLab.tsx` (Phase 2 data links).

## Leaving a round and the games on the card

- **Leave sheet** (`LeaveSheet` in `src/screens/Round.tsx`): back from a live round you keep score for: Pause round,
  Keep playing, Delete round (`DeleteRound`, a two-step confirm). Also on the Finish tab.
- **Play** (`src/screens/PlayHome.tsx`): a live round opens on tap; press and hold (`useHold`) opens `RoundMenu`
  (Open round, Delete round). Deleted rounds are not listed.
- **Setup**: a live round you keep score for shows at the top with Open it and Delete it, and Tee off waits.
- **Card tab**: a `tr.game` row under the players (match play and four-ball: `AS`, or the leader's short name and
  how many up, from `cardRow`), and a Games box under the card (name, so far or final, headline, points, Nassau bets).
