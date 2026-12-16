// Deterministic synthetic fixtures for the design lab and screen tests. Made-up people and courses only.
import { harbor } from '../domain/fixtures/courses';
import { applyCommand } from '../data/local';
import { startRound, type Round } from '../domain/round/round';
import { chooseGhost } from '../domain/ghost/ghost';
import { harborHoles } from '../domain/fixtures/courses';

export const LAB_ME = { id: 'lab-me', name: 'Alex Fairway', index: 12.4 };
const T = '2026-06-01T14:00:00Z';
const base = (games: Array<{ id: string; formatId: string; playerIds: string[]; settings?: unknown }> = [], players = 2) => startRound({
  id: 'lab-round', createdBy: LAB_ME.id, createdAt: T, playDate: '2026-06-01', timeZone: 'America/New_York', layout: harbor, scope: 'all',
  players: [
    { id: 'p1', kind: 'member', name: LAB_ME.name, memberId: LAB_ME.id, index: LAB_ME.index },
    { id: 'p2', kind: 'guest', name: 'Sam Bunker', index: 18.0 },
    { id: 'p3', kind: 'guest', name: 'Robin Green', index: 6.1 },
    { id: 'p4', kind: 'guest', name: 'Kit Divot', index: null },
  ].slice(0, players) as Array<{ id: string; kind: 'member' | 'guest'; name: string; memberId?: string; index: number | null }>,
  games,
});
const play = (r: Round, upTo: number, f: (pid: string, par: number, i: number) => number) => {
  let x = r, n = 0;
  r.holes.slice(0, upTo).forEach((h, i) => r.participants.filter((p) => p.canScore).forEach((p) => { x = applyCommand(x, LAB_ME.id, { type: 'score', requestId: `f${n++}`, participantId: p.id, holeId: h.id, patch: { gross: f(p.id, h.par, i) }, at: T }); }));
  return x;
};
const wiggle = (pid: string, par: number, i: number) => par + ((i * 7 + pid.charCodeAt(1)) % 4 === 0 ? -1 : (i + pid.charCodeAt(1)) % 3 === 0 ? 1 : (i * 5) % 11 === 0 ? 2 : 0);

const kev = chooseGhost([{ id: 'past-kev', ownerId: 'kev', ownerName: 'Kev', playDate: '2025-07-17', layoutId: 'harbor', tee: harbor.tee, holes: harborHoles, indexAtPlay: 9.8,
  gross: Object.fromEntries(harborHoles.map((h, i) => [h.id, h.par + (i % 4 === 1 ? 1 : i % 7 === 3 ? -1 : 0)])), statsCoverage: 0.5, source: 'app', shareable: true }], { kind: 'specific', roundId: 'past-kev' }, 'lab', harborHoles);
const ghostRound = () => startRound({
  id: 'lab-round', createdBy: LAB_ME.id, createdAt: T, playDate: '2026-06-01', timeZone: 'America/New_York', layout: harbor, scope: 'all',
  players: [{ id: 'p1', kind: 'member', name: LAB_ME.name, memberId: LAB_ME.id, index: LAB_ME.index }, { id: 'g1', kind: 'ghost', name: 'Kev', index: 9.8, ghost: kev }],
  games: [{ id: 'g', formatId: 'match', playerIds: ['p1', 'g1'] }],
});

// The golfer against their own past round: both would read the same name without the ghost label.
const selfGhost = () => startRound({
  id: 'lab-round', createdBy: LAB_ME.id, createdAt: T, playDate: '2026-06-01', timeZone: 'America/New_York', layout: harbor, scope: 'all',
  players: [{ id: 'p1', kind: 'member', name: LAB_ME.name, memberId: LAB_ME.id, index: LAB_ME.index },
    { id: 'g1', kind: 'ghost', name: LAB_ME.name, index: 11.2, ghost: chooseGhost([{ id: 'past-me', ownerId: LAB_ME.id, ownerName: LAB_ME.name, playDate: '2026-05-03', layoutId: 'harbor', tee: harbor.tee, holes: harborHoles, indexAtPlay: 11.2,
      gross: Object.fromEntries(harborHoles.map((h, i) => [h.id, h.par + (i % 3 === 0 ? 1 : 0)])), statsCoverage: 0.5, source: 'app', shareable: true }], { kind: 'specific', roundId: 'past-me' }, 'lab', harborHoles) }],
  games: [{ id: 'g', formatId: 'match', playerIds: ['p1', 'g1'] }],
});

export const FIXTURES: Record<string, { label: string; round: () => Round; tab: string }> = {
  empty: { label: 'New round, nothing scored', round: () => base(), tab: 'hole' },
  live: { label: 'Live: match play, 6 holes in', round: () => play(base([{ id: 'g1', formatId: 'match', playerIds: ['p1', 'p2'] }]), 6, wiggle), tab: 'hole' },
  card: { label: 'Card: 13 holes, marks', round: () => play(base([], 3), 13, wiggle), tab: 'card' },
  final: { label: 'Final: full round with skins', round: () => applyCommand(play(base([{ id: 'g1', formatId: 'skins', playerIds: ['p1', 'p2', 'p3'] }], 3), 18, wiggle), LAB_ME.id, { type: 'status', requestId: 'fin', status: 'finished', at: T }), tab: 'games' },
  wolf: { label: 'Wolf call waiting', round: () => base([{ id: 'g1', formatId: 'wolf', playerIds: ['p1', 'p2', 'p3', 'p4'] }], 4), tab: 'hole' },
  ghost: { label: 'Ghost: Kev’s round from last July, 5 holes in', round: () => play(ghostRound(), 5, (pid, par, i) => (pid === 'p1' ? par + (i % 2) : par)), tab: 'hole' },
  selfghost: { label: 'Ghost: my own round from May, match play, 5 holes in', round: () => play(selfGhost(), 5, (pid, par, i) => (pid === 'p1' ? par + (i % 4 === 2 ? 1 : 0) : par)), tab: 'games' },
  partial: { label: 'Finish with missing holes', round: () => play(base([{ id: 'g1', formatId: 'stableford', playerIds: ['p1', 'p2'] }]), 11, wiggle), tab: 'finish' },
};
