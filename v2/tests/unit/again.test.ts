import { describe, expect, it } from 'vitest';
import type { Course } from '../../src/data/backend';
import { harbor, harborBlue, harborHoles, pineHoles, pineWhite } from '../../src/domain/fixtures/courses';
import { againDraft } from '../../src/domain/round/again';
import { startRound, type RoundDraft } from '../../src/domain/round/round';

const at = '2026-12-04T15:00:00Z';
const library: Course[] = [
  { id: 'c-pine', name: 'Pine Ridge', place: '', verified: true, tees: [{ tee: pineWhite, holes: pineHoles, layoutId: 'pine' }] },
  { id: 'c-harbor', name: 'Harbor Links', place: '', verified: true, tees: [{ tee: harborBlue, holes: harborHoles, layoutId: 'harbor' }] },
];
const draft = (over: Partial<RoundDraft> = {}): RoundDraft => ({
  id: 'r', createdBy: 'me', createdAt: at, playDate: '2026-12-04', timeZone: 'America/New_York', layout: harbor, scope: 'all',
  players: [
    { id: 'p1', kind: 'member', name: 'Paul', memberId: 'me', index: 18 },
    { id: 'p2', kind: 'member', name: 'Kevin', memberId: 'kevin', index: 12 },
    { id: 'p3', kind: 'guest', name: 'Gus', memberId: null, index: 9.4 },
  ],
  ...over,
});
const ids = () => { let n = 0; return () => `n${++n}`; };
const me = { id: 'me', name: 'Paul', index: 17.9 };

describe('play again', () => {
  it('keeps the course, tees, holes and golfers, with my index as it is now', () => {
    const d = againDraft(startRound(draft()), library, me, ids());
    expect(d.courseId).toBe('c-harbor');
    expect(d.teeId).toBe('harbor-blue');
    expect(d.scope).toBe('all');
    expect(d.players).toEqual([
      { id: 'n1', kind: 'member', name: 'Paul', memberId: 'me', index: 17.9 },
      { id: 'n2', kind: 'member', name: 'Kevin', memberId: 'kevin', index: null }, // filled from the club list
      { id: 'n3', kind: 'guest', name: 'Gus', memberId: null, index: 9.4 },
    ]);
  });

  it('brings the games with the new golfer ids, including teams in the settings', () => {
    const src = startRound(draft({
      games: [
        { id: 'g1', formatId: 'match', playerIds: ['p1', 'p2'] },
        { id: 'g2', formatId: 'skins', playerIds: ['p1', 'p2', 'p3'] },
      ],
    }));
    const d = againDraft(src, library, me, ids());
    expect(d.games.map((g) => [g.formatId, g.playerIds])).toEqual([['match', ['n1', 'n2']], ['skins', ['n1', 'n2', 'n3']]]);
    expect(d.games[0]!.holeIds).toEqual(harborHoles.map((h) => h.id));
    // Teams written in settings are swapped too, and nothing else in the settings changes.
    const withTeams = { ...src, games: [{ ...src.games[0]!, settings: { allowancePct: 90, teams: [['p1'], ['p2']] } }] };
    expect(againDraft(withTeams, library, me, ids()).games[0]!.settings).toEqual({ allowancePct: 90, teams: [['n1'], ['n2']] });
  });

  it('keeps a back nine and a game over part of it, matched by hole number', () => {
    const src = startRound(draft({ scope: 'back', games: [{ id: 'g', formatId: 'match', playerIds: ['p1', 'p2'], holeIds: harborHoles.slice(12, 15).map((h) => h.id) }] }));
    const d = againDraft(src, library, me, ids());
    expect(d.scope).toBe('back');
    expect(d.games[0]!.holeIds).toEqual(['harbor-h13', 'harbor-h14', 'harbor-h15']);
  });

  it('leaves ghosts out, and any game a ghost was in', () => {
    const src = startRound(draft());
    const ghosted = { ...src, participants: src.participants.map((p) => (p.id === 'p3' ? { ...p, kind: 'ghost' as const } : p)),
      games: [{ id: 'g', formatId: 'match', rulesetVersion: 'match-1', settings: {}, playerIds: ['p1', 'p3'], holeIds: src.holes.map((h) => h.id), events: [], createdAt: at }] };
    const d = againDraft(ghosted, library, me, ids());
    expect(d.players.map((p) => p.name)).toEqual(['Paul', 'Kevin']);
    expect(d.games).toEqual([]);
  });

  it('finds the course by name and tee when the card has a newer version, and has no course when it is gone', () => {
    const src = startRound(draft());
    const moved: Course[] = [{ ...library[1]!, tees: [{ tee: harborBlue, holes: harborHoles, layoutId: 'harbor-v2' }] }];
    expect(againDraft(src, moved, me, ids()).courseId).toBe('c-harbor');
    const gone = againDraft(src, [library[0]!], me, ids());
    expect(gone.courseId).toBeNull();
    expect(gone.games).toEqual([]);
    expect(gone.players).toHaveLength(3);
  });

  it('puts me first even when someone else kept score', () => {
    const src = startRound(draft({ createdBy: 'kevin', players: [
      { id: 'k', kind: 'member', name: 'Kevin', memberId: 'kevin', index: 12 },
      { id: 'm', kind: 'member', name: 'Paul', memberId: 'me', index: 18 },
    ] }));
    expect(againDraft(src, library, me, ids()).players.map((p) => p.name)).toEqual(['Paul', 'Kevin']);
  });
});
