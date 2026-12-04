// Feature flags (spec §19.1). Everything that is not core solo/casual play starts OFF and is turned on only by the owner.
export const FLAGS = {
  ghostPlay: false,
  challenges: false,
  sealedAsync: false,
  crossCourse: false,
  tournaments: false,
  championships: false,
  feed: false,
  journalAI: false,
  wagering: false, // never on without explicit owner approval and a legal review
  designLab: import.meta.env.DEV,
} as const;
export type Flag = keyof typeof FLAGS;
