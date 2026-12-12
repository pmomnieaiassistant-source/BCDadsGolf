import { describe, expect, it } from 'vitest';
import { harbor } from '../../src/domain/fixtures/courses';
import { startRound, type RoundDraft } from '../../src/domain/round/round';
import { liveStatus, toParText } from '../../src/domain/round/liveStatus';
import { applyCommand } from '../../src/data/local';

const T = '2026-12-10T15:00:00Z';
const draft = (over: Partial<RoundDraft> = {}): RoundDraft => ({
  id: 'r1', createdBy: 'me', createdAt: T, playDate: '2026-12-10', timeZone: 'America/New_York', layout: harbor, scope: 'all',
  players: [{ id: 'p1', kind: 'member', name: 'Ann', memberId: 'me', index: 14.2 }, { id: 'p2', kind: 'guest', name: 'Gus', index: null }],
  ...over,
});
let n = 0;
const sc = (participantId: string, holeId: string, gross: number) => ({ type: 'score' as const, requestId: `q${n++}`, participantId, holeId, patch: { gross }, at: T });

describe('lock-screen card for a live round', () => {
  it('writes score against par the way golfers say it', () => {
    expect([toParText(null), toParText(0), toParText(3), toParText(-2)]).toEqual(['–', 'E', '+3', '-2']);
  });

  it('before any score: first hole, nothing played', () => {
    const s = liveStatus(startRound(draft()), 'me')!;
    expect(s).toMatchObject({ roundId: 'r1', course: 'Harbor Links', hole: 1, holes: 18, thru: 0, toPar: '–', gross: null, match: null, path: '/play/round/r1/hole/1' });
  });

  it('after two holes (Ann 5 on a par 4, 4 on a par 4): +1 through 2, on to hole 3', () => {
    let r = startRound(draft());
    for (const c of [sc('p1', 'harbor-h1', 5), sc('p2', 'harbor-h1', 4), sc('p1', 'harbor-h2', 4), sc('p2', 'harbor-h2', 4)]) r = applyCommand(r, 'me', c);
    expect(liveStatus(r, 'me')).toMatchObject({ hole: 3, thru: 2, gross: 9, toPar: '+1', path: '/play/round/r1/hole/3' });
  });

  it('gives the phone your own card, so it can enter a hole from the lock screen', () => {
    let r = startRound(draft());
    for (const c of [sc('p1', 'harbor-h1', 5), sc('p1', 'harbor-h2', 4)]) r = applyCommand(r, 'me', c);
    const s = liveStatus(r, 'me')!;
    // Gus has not scored, but the card follows your own next hole.
    expect(s).toMatchObject({ me: 'p1', hole: 3, holeId: 'harbor-h3', thru: 2 });
    expect(s.par).toBe(s.card[2]!.par);
    expect(s.card).toHaveLength(18);
    expect(s.card[0]).toMatchObject({ id: 'harbor-h1', n: 1, g: 5, p: null });
    expect(s.card[1]).toMatchObject({ g: 4 });
    expect(s.card[2]).toMatchObject({ g: null, p: null });
  });

  it('includes every golfer and only allows the current actor to edit their authorized cards',()=>{
    const r=startRound(draft({players:[{id:'p1',kind:'member',name:'Ann',memberId:'me',index:14},{id:'p2',kind:'member',name:'Bob',memberId:'bob',index:12},{id:'p3',kind:'guest',name:'Gus',index:null}]}));
    expect(liveStatus(r,'me')!.players.map(p=>[p.id,p.writable])).toEqual([['p1',true],['p2',true],['p3',true]]);
    const other=liveStatus(r,'bob')!;
    expect(other.players.map(p=>[p.id,p.writable])).toEqual([['p1',false],['p2',true],['p3',false]]);
    expect(other.players[2]!.card[0]).toMatchObject({g:null,p:null});
  });
  it('a back nine starts on hole 10 and counts 9 holes', () => {
    expect(liveStatus(startRound(draft({ scope: 'back' })), 'me')).toMatchObject({ hole: 10, holes: 9, path: '/play/round/r1/hole/10' });
  });

  it('shows a game once it has started', () => {
    let r = startRound(draft({ games: [{ id: 'g', formatId: 'match', playerIds: ['p1', 'p2'] }] }));
    expect(liveStatus(r, 'me')!.match).toBeNull();
    for (const c of [sc('p1', 'harbor-h1', 4), sc('p2', 'harbor-h1', 5)]) r = applyCommand(r, 'me', c);
    expect(liveStatus(r, 'me')!.match).toMatch(/\S/);
  });

  it('nothing to show for someone who is not one of its golfers, or once the round is over', () => {
    const r = startRound(draft());
    expect(liveStatus(r, 'someone-else')).toBeNull();
    expect(liveStatus({ ...r, status: 'finished' }, 'me')).toBeNull();
    expect(liveStatus({ ...r, status: 'abandoned' }, 'me')).toBeNull();
  });
});
