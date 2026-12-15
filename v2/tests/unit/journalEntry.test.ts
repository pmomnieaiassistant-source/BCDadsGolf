import {describe,it,expect} from 'vitest';
import {harbor} from '../../src/domain/fixtures/courses';
import {startRound,setScore,type RoundDraft} from '../../src/domain/round/round';
import {planJournal,unchanged} from '../../src/domain/journal/entry';
const at='2026-12-04T15:00:00Z';
const draft:RoundDraft={id:'r',createdBy:'me',createdAt:at,playDate:'2026-12-04',timeZone:'America/New_York',layout:harbor,scope:'all',players:[{id:'p1',kind:'member',name:'Ann',memberId:'me',index:18},{id:'p2',kind:'member',name:'Gus',memberId:'gus',index:12}]};
const r=startRound(draft),h=r.holes[0]!;
describe('unified round journal',()=>{
 it('reads explicit scores, putts and fairway direction without treating an approach bunker as tee trouble',()=>{
  const p=planJournal(r,'me',h,'I made a five with two putts. Gus made par. I missed the fairway left and I hit my approach into the bunker.');
  expect(p.changes).toHaveLength(2);
  expect(p.changes[0]).toMatchObject({pid:'p1',patch:{gross:5,putts:2,teeDirection:'left'},auto:true});
  expect(p.changes[0]!.patch.teeOutcome).toBeUndefined();
  expect(p.changes[1]).toMatchObject({pid:'p2',patch:{gross:4},auto:false});
 });
 it('understands natural push-to-talk scoring and leaves unspecified stats blank',()=>{
  expect(planJournal(r,'me',h,'I got a four with two putts.').changes).toEqual([expect.objectContaining({pid:'p1',patch:{gross:4,putts:2},auto:true})]);
  expect(planJournal(r,'me',h,'I got a four.').changes).toEqual([expect.objectContaining({pid:'p1',patch:{gross:4},auto:true})]);
  expect(planJournal(r,'me',h,'I need to work on my putting.').changes).toEqual([]);
 });
 it('does not guess from a question, club, distance, future plan or contradictory scores',()=>{
  for(const t of ['I made a five?','I hit a five iron','I wanted to make par','I almost made a birdie','I made a five. I made a six.','I made a five with six putts.'])expect(planJournal(r,'me',h,t).changes).toEqual([]);
 });
 it('does not change a golfer outside the actor’s writable cards or a closed round',()=>{
  expect(planJournal(r,'gus',h,'Ann made par.').changes).toEqual([]);
  expect(planJournal({...r,status:'finished'},'me',h,'I made par.').changes).toEqual([]);
 });
 it('requires review for overwrites, tracks prior values and detects newer changes',()=>{
  const old=setScore(r,'me',{requestId:'1',participantId:'p1',holeId:h.id,patch:{gross:4},at});
  const c=planJournal(old,'me',h,'I made five.').changes[0]!;
  expect(c).toMatchObject({before:{gross:4},patch:{gross:5},auto:false});
  expect(unchanged(old,c)).toBe(true);expect(unchanged(r,c)).toBe(false);
 });
 it('only offers model suggestions for confirmation and ignores invalid or forbidden suggestions',()=>{
  const p=planJournal(r,'me',h,'Something ambiguous.',[{pid:'p1',holeId:h.id,hole:h.number,gross:5,sure:true},{pid:'p2',holeId:h.id,hole:h.number,gross:0,sure:true}]);
  expect(p.changes).toHaveLength(1);expect(p.changes[0]!.auto).toBe(false);
 });
});
