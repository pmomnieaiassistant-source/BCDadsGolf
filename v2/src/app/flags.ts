// Feature flags (spec §19.1). Everything that is not core solo/casual play starts OFF and is turned on only by the owner.
export const FLAGS = {
  ghostPlay: true, // switched on by the owner, 2026-12-04
  challenges: true, // switched on by the owner, 2026-12-04
  sealedAsync: true, // switched on by the owner, 2026-12-04
  crossCourse: true, // switched on by the owner, 2026-12-04
  crossCourseOffers: true, // the compete function that accepts "any course" is deployed (2026-12-04)
  tournaments: true, // switched on by the owner, 2026-12-04 (table added, compete deployed)
  championships: true, // switched on by the owner, 2026-12-04
  ghostExtraStrokes: false, // agreed extra strokes for a ghost: needs migration 20270101100000 on the live database first
  classicGames: true, // owner approved coordinated round release 2026-12-08; requires server registry and compatible compete deployment
  newGames: true, // four-ball and Sixes: switched on by the owner, 2026-12-06 (the server's switch: 20270101203000)
  feed: true, // the club's rounds, live and finished, with Follow live: switched on by the owner, 2026-12-06
  journalAI: true, // Read my notes on the Notes tab; shows only while the server switch ai_notes is on for the golfer
  dictation: true, // switched on by the owner, 2026-12-06. The Speak button on notes (the phone's own speech-to-text); scores by voice have the server switch ai_voice
  roundCheck: true, // Check my round on the Round tab: notes read against the card on the phone, one-tap fixes (built 2026-12-15 at Paul's request; live only once he approves the merge)
  designLab: import.meta.env.DEV,
} as const;
export type Flag = keyof typeof FLAGS;
