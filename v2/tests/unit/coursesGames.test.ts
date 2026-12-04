// Finding a course and the plain facts shown for each game.
import { describe, expect, it } from 'vitest';
import type { Course } from '../../src/data/backend';
import { FORMATS } from '../../src/domain/games/registry';
import { findCourses } from '../../src/screens/Courses';
import { gameFacts } from '../../src/screens/GamesGuide';

const c = (id: string, name: string, place: string): Course => ({ id, name, place, tees: [], verified: false });
const all = [c('1', 'Harbor Links', 'Port Town'), c('2', 'Pine Ridge Golf Club', 'Hill Village'), c('3', 'Bayside Nine', 'Port Town')];

describe('finding a course', () => {
  it('matches every word in the name or the town, ignoring case and accents, in name order', () => {
    expect(findCourses(all, '').map((x) => x.id)).toEqual(['3', '1', '2']);
    expect(findCourses(all, 'port').map((x) => x.id)).toEqual(['3', '1']);
    expect(findCourses(all, 'PINE club').map((x) => x.id)).toEqual(['2']);
    expect(findCourses(all, 'harbor village')).toEqual([]);
    expect(findCourses([c('4', 'Côte Links', '')], 'cote').map((x) => x.id)).toEqual(['4']);
  });
});

describe('the games guide', () => {
  it('lists every game with who can play it', () => {
    expect(FORMATS.length).toBeGreaterThanOrEqual(8);
    const byId = Object.fromEntries(FORMATS.map((f) => [f.id, gameFacts(f)]));
    expect(byId.match).toEqual(['2 players', 'can be played on different days', 'works with a ghost']);
    expect(byId.nassau).toContain('all 18 holes');
    expect(byId.wolf).toEqual(['3 to 4 players', 'same group, same day', 'needs live calls, so no ghost']);
    expect(byId.stableford).toContain('can be played on different courses');
    expect(byId.snake).toContain('needs putts each hole');
  });
});
