# Coach mode (parked idea, Paul, 30 Nov 2026)

**Status: phase 1 built in 0.11.0** (the pencil button, the note sheet with listening or keyboard dictation, the assistant filling the card with an Undo, private saved notes, the offline marker). Still to do, only when Paul says so: the written round summary, coaching analysis, "last time on this hole", ghost mode, and real audio recording if dictation is not enough.

## The idea

During a round, on the scorecard (hole) screen, a **Coach** button opens a quick voice memo. Paul talks about the hole he is on; the app turns it into data, scores the hole from it, and keeps everything for a hole-by-hole round summary. That data later powers coaching analysis and richer ghost mode.

## How it should work

- **Always about the current hole:** the hole on screen, which starts on the first unscored hole. The sheet shows the hole number, par and yardage so it is clear where the note goes. "Back on 6, I three-putted" may move a note to hole 6.
- **Save first, interpret after.** The note is saved instantly (offline too, like scores), then the AI reads it when there is signal. Several notes on one hole stack up; later ones refine earlier ones.
- **If the memo has info about the hole, it scores it.** Paul's call. Guards: set the stroke score only when it is stated outright ("I made a 5") or every shot is accounted for (drive, 8 iron on, two putts = 4). If vague, leave the score empty and show the stats it did catch. Always show a short line afterwards ("Hole 7: 5, 2 putts, fairway missed right, **Undo**"); anything stays editable by hand. Scores feed skins, Wolf and the ledger, so a misheard score must be easy to catch.
- **Levels of detail:** "I got a 4 with a 2 putt" and a full shot-by-shot narration are both fine. Everything said is saved; the round summary is as detailed as the notes were. Never invent what was not said. GIR is worked out by the existing rule from score and putts.
- Notes are about the speaker's own shots. Other players' scores are still entered by hand.

## What gets saved (layers)

1. **Raw note:** text, hole, time. Always kept; the source of truth.
2. **Hole facts:** score, putts, fairway hit or missed (and side), penalties, OB. Blank when not said. (`hole_scores` already has putts, tee_result, strokes_to_green, penalties, gir_override.)
3. **Shots (optional):** club, the distance aimed for (goal yardage), how far it actually went, result (fairway, left, right, short, long, green, bunker, OB). Every field optional.
4. **AI-written summary** of each hole and of the round, at the level of detail available. Saved with the round.

## Later uses

- **Coaching analysis:** code counts the patterns (reliable), the AI explains them (coach voice) and states its basis ("based on the 14 holes where you noted distance"). Needs many rounds; the 12 GHIN rounds with fairways and greens are a baseline. Example finding: "big holes happen when you go for the green from over 180, so lay up".
- **Personal yardage chart** from notes like "8 iron, aimed 140, went 132".
- **"Last time on this hole"** reminder before teeing off. Needs imported rounds linked to library course holes (today GHIN rounds are text course names).
- **Ghost mode** (not built yet; Paul mentioned it): scores first ("you're 2 up on your Oct 10 round"), notes layered on top. A ghost of someone else uses scores only unless they share notes.

## Voice input decision

- Claude cannot take audio: checked the Anthropic docs on 30 Nov 2026 (features list has text, images, PDFs and files; the only audio mention is audio files Claude produces). So speech-to-text must come from elsewhere.
- **Dictation first (recommended):** a note box with the iPhone keyboard's microphone. No new service, nothing sent anywhere but the text.
- **Real recording second (Paul prefers it):** a record button that sends audio to a speech-to-text provider and fills the same note box so mistakes can be fixed before saving. Needs a provider (new outside company that receives the audio: Paul must approve it), its key stored once in GitHub secrets (never given to Claude), a cost estimate (expected pennies a round, to confirm), the audio deleted after transcription, and a test on a real iPhone (microphone in the home-screen app, spotty signal).
- Both produce text, so the hard part (turning text into a scored hole) is identical.

## Constraints and cautions

- Coach notes should have their own AI limits: the assistant allows 30 runs per member per hour, which one note per AI call would exceed. Plan one AI pass per hole (or on tapping to the next hole), and measure cost.
- Never rewrite existing scoring data silently (see Boundaries in CLAUDE.md).
- Notes are private to the member by default. The text goes to Anthropic, as the assistant's calls already do.

## Suggested order

1. Coach note box with dictation on the hole screen; notes saved with hole and time; stats and score applied with the Undo line.
2. End-of-round hole-by-hole story, saved with the round and shown on the Rounds page.
3. Record button (speech-to-text provider), if dictation feels clumsy.
4. Cross-round coaching and "last time on this hole".
5. Ghost mode.

## Still open

- Dictation first, or real recording from the start (and which provider)?
- Notes private to the member (suggested: yes)?
