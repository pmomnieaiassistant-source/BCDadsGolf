# Notes (built) and Coach (later), Paul, 30 Nov 2026

**Names (Paul's call):** the feature built in 0.11.0 is called **Notes**. **Coach** is a different, later feature built on top of it. Keep the two names apart in the app, the database and the code (the table is `round_notes`, the assistant request is `round_note`).

## Notes: built in 0.11.0

During a round, on every Hole, Card and Standings screen, a pencil button at the bottom right opens a note sheet. The sheet says "Unless you say otherwise, these notes are for hole N" (the hole on screen) and starts listening if the phone allows it; otherwise the keyboard's microphone does the same job. Save sends the note to the assistant, which reads it as golf talk (fixing dictation slips) and fills in the member's own card.

- **Which hole:** the hole on screen, unless the golfer names another ("on hole 3 I actually three-putted"). One note can cover several holes.
- **Save first, interpret after.** A note waits on the phone when there is no signal, and goes when there is. A tiny dot shows on the pencil once anything has waited 15 seconds. There is no "waiting for signal" message (it made the page jump).
- **Scoring from a note (Paul's call):** the score is set only when stated outright ("I made a 5", par, bogey, double...) or when every shot is described so they can be counted. Otherwise it is left empty. An Undo line always shows what was filled in, and everything stays editable by hand.
- **Stats:** putts, tee shot (par 4s and 5s), green in regulation and penalties are filled in when said. Stats said before the hole has a score wait and go on the card when it is scored. Green in regulation is only set by hand when the note says something different from what the score and putts already say.
- **Levels of detail:** "I got a 4 with a 2 putt" and a full shot-by-shot narration are both fine. Everything said is kept; nothing is invented. Shots (club, distance aimed for, how far it went, what happened) are saved when described.
- **Private:** a member reads only their own notes (not even an admin). Notes are about the speaker's own shots; the assistant never touches other players' cards.
- Saved in `public.round_notes` with what the assistant read from each note; runs are `ai_runs.kind = 'notes'` (1 per 3 seconds, 60 an hour).

### Voice input
- Claude cannot take audio (checked in the Anthropic docs on 30 Nov 2026), so speech-to-text has to come from the phone. Today that is the browser's speech recognition if it exists, else the iPhone keyboard's microphone.
- Real audio recording (Paul prefers it, but dictation is fine) would need a speech-to-text provider that receives the audio: a new outside company, its key stored once in GitHub secrets, a cost estimate, the audio deleted after transcription, and a test on a real iPhone. Not built.

## Coach: later (Paul, 30 Nov 2026)

Coach will turn on later. What Paul described:
- **Read back and summarize** the notes from prior rounds ("on this hole last time you...").
- **Course notes:** the member can enter notes about a course up front (course strategy, the starting line off a tee, where to miss, and so on), and those show up in Coach mode while playing.
- Built from the Notes data and the course notes together.

- **Guidance while playing (Paul, 30 Nov 2026):** Coach can also give situational advice, not only read back notes. For example: "120 out and the pin is up front: you're better off going a little long." It can also hold shot tips, such as "if you're in the bunker, here's your bunker shot", and the member's own **swing thoughts**.

Ideas that fit Coach (from the strategy chat, nothing built):
- A written hole-by-hole summary of each round, as detailed as the notes were.
- Coaching analysis across rounds: code counts the patterns, the assistant explains them and states its basis ("based on the 14 holes where you noted distance"). Needs many rounds; the 12 GHIN rounds with fairways and greens are a baseline. Example finding: "big holes happen when you go for the green from over 180, so lay up".
- A personal yardage chart from notes like "8 iron, aimed 140, went 132".
- "Last time on this hole" before teeing off. Needs imported rounds linked to library course holes (today GHIN rounds are text course names).
- **Ghost mode** (not built; Paul mentioned it): scores first ("you're 2 up on your Oct 10 round"), notes layered on top. A ghost of someone else uses scores only unless they share notes.

## Open questions for Coach (when it is time)

- Where does the guidance come from: written by Paul (and other members) as their own playbook entries, suggested by the assistant from the notes and approved by the member, or general golf advice the assistant writes? A mix is likely; the member's own words should win.
- What triggers it: the hole on screen (course notes), the distance and pin position when the member says them ("120 out, pin up front"), the lie ("in the bunker"), or a button to ask for it.
- Is guidance personal (this member's swing thoughts and yardages) or shared by the group (course strategy)?

## Cautions

- Never rewrite existing scoring data silently (see Boundaries in CLAUDE.md).
- The note text goes to Anthropic, as the assistant's calls already do.
- Open: should a member's notes ever be shareable (for someone else's ghost)? Default is private.
