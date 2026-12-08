// Game formats, worked by hand. Uses the Harbor Links card (fixtures/courses.ts).
import { describe, expect, it } from 'vitest';
import { harborHoles } from '../../src/domain/fixtures/courses';
import { selectScope } from '../../src/domain/golf/layout';
import { catalog } from '../../src/domain/games/registry';
import { gameCardRows, gameRowTotal } from '../../src/domain/games/cardRow';
import { fourball, sixes } from '../../src/domain/games/teamFormats';
import { matchPlay, nassau, skins, snake, stableford, strokePlay, vegas, vegasNumber, wolf, wolfForHole } from '../../src/domain/games/formats';
import type { GameContext, GameEvent, GamePlayer } from '../../src/domain/games/types';

const P = (id: string, ch: number | null = 0, kind: GamePlayer['kind'] = 'member'): GamePlayer => ({ id, name: id.toUpperCase(), kind, courseHandicap: ch });
const ctx = (players: GamePlayer[], holes = harborHoles): GameContext => ({ holes, players, mode: { asynchronous: false, crossCourse: false } });
const card = (holes: typeof harborHoles, f: (par: number, i: number) => number | null) => Object.fromEntries(holes.map((h, i) => [h.id, f(h.par, i)]));
const pars = (holes = harborHoles) => card(holes, (p) => p);
const ev = (e: Omit<GameEvent, 'at' | 'by'> & Record<string, unknown>) => ({ at: 't', by: 'x', ...e } as GameEvent);

describe('match play', () => {
  it('straight up: one birdie wins 1 up; early clinch reports 3 & 2', () => {
    const c = ctx([P('a'), P('b')]);
    const s = matchPlay.validateSettings({ net: false }, c);
    const r = matchPlay.compute({ ctx: c, settings: s, gross: { a: card(harborHoles, (p, i) => (i === 17 ? p - 1 : p)), b: pars() }, events: [] });
    expect([r.status, r.headline, r.points.a]).toEqual(['complete', 'A wins 1 up', 1]);
    const r2 = matchPlay.compute({ ctx: c, settings: s, gross: { a: card(harborHoles, (p, i) => (i < 4 ? p - 1 : p)), b: card(harborHoles, (p, i) => (i < 13 ? p : null)) }, events: [] });
    expect(r2.status).toBe('in_progress'); // 4 up after 13 with 5 left: not yet decided
    const r3 = matchPlay.compute({ ctx: c, settings: s, gross: { a: card(harborHoles, (p, i) => (i < 4 ? p - 1 : p)), b: pars() }, events: [] });
    expect(r3.headline).toBe('A wins 4 & 3'); // 4 up after 15 holes with 3 to play
  });
  it('net: the higher handicap gets strokes on the hardest holes', () => {
    const c = ctx([P('a', 4), P('b', 6)]);
    const s = matchPlay.validateSettings({}, c);
    // all pars: B gets 2 strokes (SI 1 and 2 = holes 5 and 12), wins both and is 2 up with 1 to play after 17
    const r = matchPlay.compute({ ctx: c, settings: s, gross: { a: pars(), b: pars() }, events: [] });
    expect(r.headline).toBe('B wins 2 & 1');
  });
  it('a back-nine game scored from hole 10', () => {
    const back = selectScope(harborHoles, 'back');
    const c = ctx([P('a'), P('b')], back);
    const r = matchPlay.compute({ ctx: c, settings: matchPlay.validateSettings({ net: false }, c), gross: { a: pars(back), b: card(back, (p, i) => (i === 0 ? p + 1 : p)) }, events: [] });
    expect(r.lines[0]).toMatchObject({ number: 10, text: 'A wins' });
    expect(r.headline).toBe('A wins 1 up');
  });
});

describe('stroke play and stableford', () => {
  it('stroke play only ranks complete cards; net uses full strokes', () => {
    const c = ctx([P('a', 0), P('b', 18)]);
    const s = strokePlay.validateSettings({}, c);
    const partial = strokePlay.compute({ ctx: c, settings: s, gross: { a: pars(), b: card(harborHoles, (p, i) => (i < 17 ? p + 1 : null)) }, events: [] });
    expect(partial.status).toBe('in_progress');
    const r = strokePlay.compute({ ctx: c, settings: s, gross: { a: pars(), b: card(harborHoles, (p) => p + 1) }, events: [] });
    expect(r.headline).toBe('Tied at 72: A, B'); // 90 - 18 = 72
  });
  it('stableford: bogey 1, par 2, birdie 3; a pickup scores 0 and counts as played', () => {
    const c = ctx([P('a', 0)]);
    const s = stableford.validateSettings({}, c);
    const g = card(harborHoles, (p, i) => (i === 0 ? p - 1 : i === 1 ? p + 1 : i === 2 ? null : p));
    const r = stableford.compute({ ctx: c, settings: s, gross: { a: g }, events: [ev({ type: 'pickup', holeId: harborHoles[2]!.id, player: 'a' })] });
    // 3 + 1 + 0 + 15 x 2 = 34
    expect([r.points.a, r.status]).toEqual([34, 'complete']);
    const net = stableford.compute({ ctx: ctx([P('a', 18)]), settings: s, gross: { a: card(harborHoles, (p) => p + 1) }, events: [] });
    expect(net.points.a).toBe(36); // bogey golf with a stroke a hole = net par everywhere
  });
});

describe('skins', () => {
  it('carry-overs and pending holes', () => {
    const c = ctx([P('a'), P('b'), P('c')]);
    const s = skins.validateSettings({ net: false }, c);
    const g = { a: card(harborHoles, (p, i) => (i === 2 ? p - 1 : p)), b: pars(), c: card(harborHoles, (p, i) => (i === 0 ? p + 1 : p)) };
    // hole 1: a=b tie (c worse) -> carry; hole 2: all tie -> carry; hole 3: a birdie -> wins 3
    const r = skins.compute({ ctx: c, settings: s, gross: g, events: [] });
    expect(r.points.a).toBe(3);
    expect(r.headline).toContain('A has 3 skins');
    expect(r.headline).toContain('15 unclaimed');
    const pend = skins.compute({ ctx: c, settings: s, gross: { ...g, c: card(harborHoles, (p, i) => (i < 1 ? p : null)) }, events: [] });
    expect([pend.status, pend.lines.length]).toEqual(['in_progress', 1]);
  });
});

describe('nassau and presses', () => {
  const c = ctx([P('a'), P('b')]);
  it('three bets with points; no presses by default', () => {
    const s = nassau.validateSettings({ net: false }, c);
    const r = nassau.compute({ ctx: c, settings: s, gross: { a: card(harborHoles, (p, i) => (i === 0 ? p - 1 : p)), b: pars() }, events: [] });
    expect(r.points).toEqual({ a: 2, b: 0 }); // front and overall, back halved
    expect(r.headline).toBe('Overall: A wins 1 up');
  });
  it('an automatic press at 2 down starts once, from the next hole to the end of that nine', () => {
    const s = nassau.validateSettings({ net: false, autoPressAt: 2, maxPresses: 1 }, c);
    // B wins holes 1 and 2 -> A 2 down after 2: press from hole 3 to 9. A wins 3,4,5 -> press to A.
    const a = card(harborHoles, (p, i) => (i < 2 ? p + 1 : i < 5 ? p - 1 : p));
    const r = nassau.compute({ ctx: c, settings: s, gross: { a, b: pars() }, events: [] });
    const bets = (r.detail as { bets: Array<{ label: string; text: string }> }).bets;
    expect(bets.map((b) => b.label)).toEqual(['Front nine', 'Back nine', 'Overall', 'Front press 1 (from 3)']);
    expect(bets[3]!.text).toBe('A wins 3 up');
    expect(bets[0]!.text).toBe('A wins 1 up');
    // recomputing gives the same presses (idempotent)
    expect(nassau.compute({ ctx: c, settings: s, gross: { a, b: pars() }, events: [] })).toEqual(r);
  });
  it('a manual press is a press event', () => {
    const s = nassau.validateSettings({ net: false }, c);
    const r = nassau.compute({ ctx: c, settings: s, gross: { a: pars(), b: pars() }, events: [ev({ type: 'press', holeId: harborHoles[14]!.id, segment: 'back' })] });
    expect((r.detail as { bets: Array<{ label: string }> }).bets[3]!.label).toBe('Back press 1 (from 15)');
  });
});

describe('vegas', () => {
  it('lower digit first; 10+ written in full; birdie flip', () => {
    expect([vegasNumber(5, 4), vegasNumber(4, 10)]).toEqual([45, 410]);
    const c = ctx([P('a'), P('b'), P('c'), P('d')], harborHoles.slice(0, 1));
    const g = { a: { 'harbor-h1': 3 }, b: { 'harbor-h1': 5 }, c: { 'harbor-h1': 4 }, d: { 'harbor-h1': 6 } };
    const plain = vegas.compute({ ctx: c, settings: vegas.validateSettings({}, c), gross: g, events: [] });
    expect(plain.points).toEqual({ a: 11, b: 11, c: -11, d: -11 }); // 35 v 46
    const flip = vegas.compute({ ctx: c, settings: vegas.validateSettings({ birdieFlip: true }, c), gross: g, events: [] });
    expect(flip.points.a).toBe(29); // 35 v 64
  });
});

describe('wolf', () => {
  const c = ctx([P('a'), P('b'), P('c'), P('d')], harborHoles.slice(0, 2));
  const s = wolf.validateSettings({ net: false }, c);
  it('waits for the Wolf’s call, then scores partner and lone results', () => {
    const g = { a: { 'harbor-h1': 3, 'harbor-h2': 5 }, b: { 'harbor-h1': 4, 'harbor-h2': 3 }, c: { 'harbor-h1': 4, 'harbor-h2': 4 }, d: { 'harbor-h1': 5, 'harbor-h2': 4 } };
    const waiting = wolf.compute({ ctx: c, settings: s, gross: g, events: [] });
    expect(waiting.needs).toMatchObject({ holeId: 'harbor-h1', from: 'a' });
    const r = wolf.compute({ ctx: c, settings: s, gross: g, events: [ev({ type: 'wolf', holeId: 'harbor-h1', wolf: 'a', choice: 'partner', partner: 'c' }), ev({ type: 'wolf', holeId: 'harbor-h2', wolf: 'b', choice: 'lone' })] });
    // h1: a+c best 3 v b+d best 4 -> a,c +1. h2: lone b 3 v best 4 -> b +2
    expect(r.points).toEqual({ a: 1, b: 2, c: 1, d: 0 });
    expect(r.status).toBe('complete');
  });
  it('is not offered with a ghost', () => {
    const list = catalog(ctx([P('a'), P('b'), P('g', 0, 'ghost')]));
    expect(list.find((x) => x.format.id === 'wolf')!.reasons).toContain('A ghost cannot make live decisions in this game.');
    expect(list.find((x) => x.format.id === 'nassau')!.reasons[0]).toBe('Needs exactly 2 players.');
  });
});

describe('snake', () => {
  const c = ctx([P('a'), P('b'), P('c')], harborHoles.slice(0, 3));
  const s = snake.validateSettings({}, c);
  it('last three-putt holds it; unknown putts keep it unresolved; same-hole ties need an order', () => {
    const putts = { a: { 'harbor-h1': 3, 'harbor-h2': 2, 'harbor-h3': 2 }, b: { 'harbor-h1': 2, 'harbor-h2': 3, 'harbor-h3': 1 }, c: { 'harbor-h1': 2, 'harbor-h2': 2, 'harbor-h3': 2 } };
    const r = snake.compute({ ctx: c, settings: s, gross: {}, putts, events: [] });
    expect(r.points).toEqual({ a: 1, b: -2, c: 1 });
    const unknown = snake.compute({ ctx: c, settings: s, gross: {}, putts: { ...putts, c: { 'harbor-h1': 2 } }, events: [] });
    expect(unknown.status).toBe('in_progress');
    const tie = { ...putts, c: { ...putts.c, 'harbor-h3': 3 }, a: { ...putts.a, 'harbor-h3': 3 } };
    const t = snake.compute({ ctx: c, settings: s, gross: {}, putts: tie, events: [] });
    expect(t.needs).toMatchObject({ kind: 'snakeOrder', options: ['a', 'c'] });
    const t2 = snake.compute({ ctx: c, settings: s, gross: {}, putts: tie, events: [ev({ type: 'snakeOrder', holeId: 'harbor-h3', holder: 'c' })] });
    expect(t2.points.c).toBe(-2);
  });
});

describe('two games on the same scores', () => {
  it('reading the same gross never changes it', () => {
    const c = ctx([P('a', 3), P('b', 9)]);
    const gross = { a: pars(), b: card(harborHoles, (p) => p + 1) };
    const frozen = JSON.stringify(gross);
    matchPlay.compute({ ctx: c, settings: matchPlay.validateSettings({}, c), gross, events: [] });
    skins.compute({ ctx: c, settings: skins.validateSettings({}, c), gross, events: [] });
    expect(JSON.stringify(gross)).toBe(frozen);
  });
});

it('Wolf marker follows scoped game order and recorded call, never appears outside scope', () => {
  const ids=['a','b','c','d'], holes=['h10','h11','h12'];
  expect(wolfForHole(ids,holes,[],'h1')).toBeNull();
  expect(wolfForHole(ids,holes,[],'h10')).toBe('a');
  expect(wolfForHole(ids,holes,[],'h11')).toBe('b');
  expect(wolfForHole(ids,holes,[ev({type:'wolf',holeId:'h11',wolf:'c',choice:'lone'})],'h11')).toBe('c');
});


describe('game annotations on the scorecard',()=>{
  const names=(id:string)=>id.toUpperCase(), ids=['a','b','c','d'];
  const h=harborHoles.map(x=>x.id);
  const cards={a:card(harborHoles,(p,i)=>i===2?p-1:p),b:pars(),c:pars(),d:pars()};
  it('Nassau includes front, back, overall and press running leads, with no marks before press',()=>{
    const c=ctx([P('a'),P('b')]);
    const r=nassau.compute({ctx:c,settings:nassau.validateSettings({net:false,autoPressAt:2,maxPresses:1},c),gross:{a:card(harborHoles,(p,i)=>i<2?p+1:p),b:pars()},events:[]});
    const rows=gameCardRows('nassau',r,ids.slice(0,2),names);
    expect(rows.map(x=>x.label)).toEqual(['Nassau F','Nassau B','Nassau All','F press 1']);
    expect(rows[0]!.marks[h[1]!]).toBe('B2');
    expect(rows[3]!.marks[h[1]!]).toBeUndefined();
    expect(rows[3]!.marks[h[2]!]).toBe('AS');
  });
  it('Skins shows carryover winner, sums awarded skins, leaves unplayed blank',()=>{
    const c=ctx([P('a'),P('b'),P('c')]);
    const r=skins.compute({ctx:c,settings:skins.validateSettings({net:false},c),gross:{...cards,c:card(harborHoles,(p,i)=>i<3?p:null)},events:[]});
    const row=gameCardRows('skins',r,ids.slice(0,3),names)[0]!;
    expect(row.marks[h[0]!]).toBe('–');
    expect(row.marks[h[2]!]).toBe('A3');
    expect(gameRowTotal(row,h.slice(0,9))).toBe('3');
    expect(gameRowTotal(row,h.slice(9))).toBe('');
  });
  it('Snake holder carries forward only across holes with known putts',()=>{
    const c=ctx([P('a'),P('b')]);
    const r=snake.compute({ctx:c,settings:snake.validateSettings({},c),gross:{},putts:{a:{[h[0]!]:3,[h[1]!]:2},b:{[h[0]!]:2,[h[1]!]:2}},events:[]});
    const row=gameCardRows('snake',r,ids.slice(0,2),names)[0]!;
    expect(row.marks).toEqual({[h[0]!]: 'A',[h[1]!]: 'A'});
    expect(gameRowTotal(row,h)).toBe('A');
  });
  it('Stroke and Stableford row totals match their own engine results',()=>{
    const c=ctx([P('a'),P('b')]);
    const r=strokePlay.compute({ctx:c,settings:strokePlay.validateSettings({net:false},c),gross:cards,events:[]});
    expect(gameRowTotal(gameCardRows('stroke',r,ids.slice(0,2),names)[0]!,h)).toBe('71');
    const st=stableford.compute({ctx:c,settings:stableford.validateSettings({net:false},c),gross:cards,events:[]});
    expect(gameRowTotal(gameCardRows('stableford',st,ids.slice(0,2),names)[0]!,h)).toBe(String(st.points.a));
  });
  it('Vegas points, Four-ball and rotating Sixes use the actual teams',()=>{
    const c=ctx(ids.map(id=>P(id)));
    const vg=vegas.compute({ctx:c,settings:vegas.validateSettings({},c),gross:cards,events:[]});
    expect(gameRowTotal(gameCardRows('vegas',vg,ids,names)[0]!,h)).toBe(String(vg.points.a));
    const fb=fourball.compute({ctx:c,settings:fourball.validateSettings({net:false},c),gross:cards,events:[]});
    expect(gameCardRows('fourball',fb,ids,names)[0]!.marks[h[2]!]).toBe('AB1');
    const sx=sixes.compute({ctx:c,settings:sixes.validateSettings({net:false},c),gross:cards,events:[]});
    const rows=gameCardRows('sixes',sx,ids,names);
    expect(rows).toHaveLength(3);
    expect(rows[0]!.marks[h[6]!]).toBeUndefined();
    expect(rows[1]!.marks[h[6]!]).toBe('AS');
  });
});
