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
  newGames: false, // four-ball and Sixes: needs migration 20270101110000 and the owner's yes (the server has its own switch)
  feed: false,
  journalAI: false,
  wagering: false, // never on without explicit owner approval and a legal review
  designLab: import.meta.env.DEV,
} as const;
export type Flag = keyof typeof FLAGS;
