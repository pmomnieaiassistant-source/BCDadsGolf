# In-round notes, agent and coach: design plan (Paul, 2026-12-10)

Agreed with Paul by voice on 2026-12-10. A plan only: nothing here is built or switched on. Server and AI parts need
Paul's yes, one change at a time.

## 1. Quick-start note button (iPhone app)
- Long-press the live round bubble (Dynamic Island / lock-screen card), tap **Note**, talk. No unlocking, no opening
  the app.
- The phone's own speech-to-text (works with no signal), a buzz on start, words shown as they are heard.
- Later: the same note from the Action button, Control Center, and "Hey Siri, Press note".

## 2. Every note is saved to the round
- Each note is saved to the hole being played, with the time, in the golfer's exact words.
- With no signal, notes wait on the phone and send when back online.

## 3. Instant pass: fills in at once, marked with a light ring
- When the golfer stops talking, what was heard goes straight onto the card ("two-putted on four" puts 2 in hole
  4's putts; also fairways, greens in regulation, penalties, sand saves, up-and-downs).
- Simple phrases are read on the phone with no AI; anything else goes to the AI service (extends "Say the scores").
- **No undo.** A value the AI filled in shows a thin ring in a muted accent from the app's own palette (not a loud
  highlight; must fit the visual design). If it is wrong, tap the right number: it moves and the ring goes, looking
  like any value entered by hand. Tapping a ringed value accepts it and clears the ring.
- Guardrail kept from the scan rules: the AI fills the golfer's **own** empty fields at once; a change to **someone
  else's** card, or overwriting a number already there, waits for a tap.

## 4. End-of-round check: questions about things that don't add up
- When the round finishes (and optionally at the turn), the app checks each hole's notes against its numbers and
  asks short questions, e.g. "On 5 you said right rough, then on the green, then three putts, but the score is 4.
  Which is right?" with one-tap answers (fix the score, fix the stat, or leave it).
- Pure checks first (golf math in `src/domain`, hand-worked tests: strokes can't be fewer than shots described,
  putts can't exceed strokes, GIR needs strokes-to-green ≤ par − 2, and so on). The AI only adds questions for
  things the rules can't see, and builds on the "questions worth checking" that Read my notes already produces.
- **Cross-check other golfers' cards:** if a note says "Gus made a four on 7" but Gus (or his scorekeeper) entered 5,
  flag it to the golfer who said it, for a friendly check before the round is finished. Only scores that golfer may
  already see are compared, so sealed opponents stay sealed; the flag never changes anyone's card on its own.
- Nothing changes without the golfer's tap.

## 5. Agent pass at the turn and after the round
- Reads all the golfer's notes for the round together, fills what the instant pass missed (e.g. "the bet with Dave
  on the back", "lost one right on 12"), then writes the recap (Write a recap is already built, waiting).
- Acts only through the existing checked `press.*` commands; every change is shown for a tap. Sealed opponents stay
  sealed (data is read as the golfer).

## 6. Coaching log, in the background
- Each round adds to the golfer's own running log of patterns ("three-putts up on fast greens", "driver leaking
  right three rounds running"). Built on the planned coach task.
- The game stays first: a short insight after the round and a page to open when wanted; never interrupts play.

## Build order
1. Fix TestFlight signing for the iPhone app (Xcode Cloud).
2. Note button on the bubble; notes saved per hole.
3. Instant parsing with the AI ring.
4. End-of-round consistency questions.
5. Agent pass at the turn and the recap.
6. Coaching log.
Steps 3 (AI part) to 6 change the server or switch on AI tasks: each needs Paul's yes.
