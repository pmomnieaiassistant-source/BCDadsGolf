// The game rows on the scorecard, worked by hand on the Harbor Links card. Made-up golfers only.
import { describe, expect, it } from 'vitest';
import { harborHoles } from '../../src/domain/fixtures/courses';
import { cardRow, pointsLine, sideTags } from '../../src/domain/games/cardRow';
import { matchPlay, skins } from '../../src/domain/games/formats';
import { fourball } from '../../src/domain/games/teamFormats';
import type { GameContext, GamePlayer } from '../../src/domain/games/types';

const NAMES: Record<string, string> = { a: 'Ann', b: 'Bob', c: 'Cal', d: 'Dee' };
const name = (id: string) => NAMES[id]!;
const P = (id: string): GamePlayer => ({ id, name: name(id), kind: 'member', courseHandicap: 0 });
const ctx = (ids: string[]): GameContext => ({ holes: harborHoles, players: ids.map(P), mode: { asynchronous: false, crossCourse: false } });
const card = (f: (par: number, i: number) => number | null) => Object.fromEntries(harborHoles.map((h, i) => [h.id, f(h.par, i)]));
const h = (n: number) => harborHoles[n - 1]!.id;

describe('scorecard game rows', () => {
  it('match play: who leads after each hole, all square shown as AS, only holes played', () => {
    const c = ctx(['a', 'b']);
    // Ann birdies 1 (Ann 1 up), Bob birdies 2 (all square), Ann birdies 3 (Ann 1 up); 4 not played yet.
    const res = matchPlay.compute({ ctx: c, settings: matchPlay.validateSettings({ net: false }, c), events: [],
      gross: { a: card((p, i) => (i === 0 || i === 2 ? p - 1 : i < 3 ? p : null)), b: card((p, i) => (i === 1 ? p - 1 : i < 3 ? p : null)) } });
    const row = cardRow('match', res, ['a', 'b'], name)!;
    expect(row.marks).toEqual({ [h(1)]: '↑1', [h(2)]: 'AS', [h(3)]: '↑1' });
    expect(row.key).toBe('↑ Ann, ↓ Bob; AS = all square');
    expect(pointsLine(res, ['a', 'b'], name)).toBeNull(); // nobody has a point until the match is decided
  });

  it('match play points down when the second player leads',()=>{
    const c=ctx(['a','b']);
    const res=matchPlay.compute({ctx:c,settings:matchPlay.validateSettings({net:false},c),events:[],gross:{a:card((p,i)=>i<2?p:null),b:card((p,i)=>i<2?p-1:null)}});
    expect(cardRow('match',res,['a','b'],name)?.marks).toEqual({[h(1)]:'↓1',[h(2)]:'↓2'});
  });
  it('four-ball: the leading pair by initials', () => {
    const c = ctx(['a', 'b', 'c', 'd']);
    const pars = card((p) => p);
    // Dee birdies 1: Cal & Dee 1 up after 1, the rest halved.
    const res = fourball.compute({ ctx: c, settings: fourball.validateSettings({ teams: [['a', 'b'], ['c', 'd']], net: false }, c), events: [],
      gross: { a: pars, b: pars, c: pars, d: card((p, i) => (i === 0 ? p - 1 : p)) } });
    const row = cardRow('fourball', res, ['a', 'b', 'c', 'd'], name)!;
    expect(row.marks[h(1)]).toBe('CD1');
    expect(row.marks[h(18)]).toBe('CD1');
    expect(row.key).toBe('AB = Ann & Bob, CD = Cal & Dee');
  });

  it('games without a match have no row, but show their points', () => {
    const c = ctx(['a', 'b', 'c']);
    const res = skins.compute({ ctx: c, settings: skins.validateSettings({ net: false }, c), events: [],
      gross: { a: card((p, i) => (i === 2 ? p - 1 : p)), b: card((p) => p), c: card((p, i) => (i === 0 ? p + 1 : p)) } });
    expect(cardRow('skins', res, ['a', 'b', 'c'], name)).toBeNull();
    expect(pointsLine(res, ['a', 'b', 'c'], name)).toMatch(/^Ann 3 · Bob \d+ · Cal \d+$/);
  });

  it('short names: first letters, else three letters, else A and B', () => {
    expect(sideTags('Ann', 'Bob')).toEqual(['A', 'B']);
    expect(sideTags('Bob', 'Ben')).toEqual(['BOB', 'BEN']);
    expect(sideTags('You', 'You · Nov 2')).toEqual(['A', 'B']);
  });
});
