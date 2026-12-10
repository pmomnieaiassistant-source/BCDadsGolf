import {describe,it,expect} from 'vitest';
import {harbor} from '../../src/domain/fixtures/courses';
import {startRound,setScore,type RoundDraft} from '../../src/domain/round/round';
import {holeStrokes,parDefaults} from '../../src/domain/round/liveHole';
const at='2026-12-04T15:00:00Z';
const h='harbor-h1';
const draft=(over:Partial<RoundDraft>={}):RoundDraft=>({
 id:'r',createdBy:'me',createdAt:at,playDate:'2026-12-04',timeZone:'America/New_York',layout:harbor,scope:'all',
 players:[{id:'p1',kind:'member',name:'Paul',memberId:'me',index:18},{id:'p2',kind:'member',name:'Kevin',memberId:'kevin',index:12}],...over
});
describe('live hole',()=>{
 it('defaults only blank writable scores and never touches a recorded score',()=>{
  let r=startRound(draft());
  expect(parDefaults(r,'me',null,h).ids).toEqual(['p1','p2']);
  expect(parDefaults(r,'kevin',null,h).ids).toEqual(['p2']);
  expect(parDefaults(r,'me','p2',h).ids).toEqual(['p2']);
  r=setScore(r,'me',{requestId:'s',participantId:'p1',holeId:h,patch:{gross:5},at});
  expect(parDefaults(r,'me',null,h).ids).toEqual(['p2']);
  expect(parDefaults({...r,status:'finished'},'me',null,h).ids).toEqual([]);
 });
 it('does not guess required putts, slash-hole par or a score inconsistent with stats',()=>{
  let r=startRound(draft({games:[{id:'g',formatId:'snake',playerIds:['p1','p2']}]}));
  expect(parDefaults(r,'me',null,h).blocked).toHaveLength(2);
  r=setScore(r,'me',{requestId:'s',participantId:'p1',holeId:h,patch:{putts:0},at});
  expect(parDefaults(r,'me',null,h).ids).toEqual(['p1']);
  expect(parDefaults({...r,unresolved:[h]},'me',null,h).blocked).toHaveLength(2);
  let plain=startRound(draft());
  plain=setScore(plain,'me',{requestId:'p',participantId:'p1',holeId:h,patch:{putts:5},at});
  expect(parDefaults(plain,'me',null,h).blocked).toEqual(['Paul: enter actual score']);
 });
 it('matches relative Nassau/Skins allocations and keeps full strokes for net stroke play',()=>{
  const r=startRound(draft({games:[{id:'n',formatId:'nassau',playerIds:['p1','p2']},{id:'s',formatId:'stroke',playerIds:['p1','p2']}]}));
  let rel1=0,rel2=0,abs1=0,abs2=0;
  for(const h of r.holes){const [n,s]=holeStrokes(r,h.id);rel1+=n!.strokes.p1!;rel2+=n!.strokes.p2!;abs1+=s!.strokes.p1!;abs2+=s!.strokes.p2!;}
  expect(rel2).toBe(0);expect(rel1).toBe(r.participants[0]!.courseHandicap!-r.participants[1]!.courseHandicap!);
  expect(abs1).toBe(r.participants[0]!.courseHandicap);expect(abs2).toBe(r.participants[1]!.courseHandicap);
 });
});
