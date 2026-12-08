import {describe,expect,it} from 'vitest';
import {harbor} from '../../src/domain/fixtures/courses';
import {startRound,setScore,type Round} from '../../src/domain/round/round';
import {cardCanEdit,firstCardEntry,nextCardEntry} from '../../src/domain/round/cardEntry';
const T='2026-12-08T20:00:00Z';
const round=()=>startRound({id:'r',createdBy:'a',createdAt:T,playDate:'2026-12-08',timeZone:'America/New_York',layout:harbor,scope:'all',players:[{id:'p1',name:'A',kind:'member',memberId:'a',index:0},{id:'p2',name:'B',kind:'member',memberId:'b',index:8},{id:'p3',name:'C',kind:'guest',index:null}],games:[{id:'s',formatId:'snake',playerIds:['p1','p2'],holeIds:['harbor-h1']}]});
const h1='harbor-h1',h2='harbor-h2';
let n=0;
const score=(r:Round,pid:string,holeId:string,gross:number,putts?:number)=>setScore(r,'a',{requestId:'x'+n++,participantId:pid,holeId,patch:{gross,...(putts===undefined?{}:{putts})},at:T});
describe('card entry cursor',()=>{
  it('moves across golfers before holes and skips already recorded scores',()=>{
    let r=round();expect(firstCardEntry(r,'a',null)).toEqual({pid:'p1',holeId:h1});
    r=score(r,'p2',h1,4,2);r=score(r,'p1',h1,4,3);
    expect(nextCardEntry(r,'a',null,{pid:'p1',holeId:h1})).toEqual({pid:'p3',holeId:h1});
    expect(nextCardEntry(r,'a',null,{pid:'p3',holeId:h1})).toEqual({pid:'p1',holeId:h2});
  });
  it('requires putts only where Snake is scoped; zero counts',()=>{
    let r=round();r=score(r,'p1',h1,4);expect(firstCardEntry(r,'a',null)).toEqual({pid:'p1',holeId:h1});
    r=score(r,'p1',h1,4,0);expect(firstCardEntry(r,'a',null)).toEqual({pid:'p2',holeId:h1});
    expect(nextCardEntry(r,'a',null,{pid:'p3',holeId:h1})).toEqual({pid:'p2',holeId:h1});
  });
  it('members and guests can only enter permitted cards, not completed rounds',()=>{
    const r=round();expect(cardCanEdit(r,'b',null,'p1')).toBe(false);expect(firstCardEntry(r,'b',null)).toEqual({pid:'p2',holeId:h1});
    expect(firstCardEntry(r,'guest:p3','p3')).toEqual({pid:'p3',holeId:h1});
    expect(nextCardEntry(r,'guest:p3','p3',{pid:'p3',holeId:h1})).toEqual({pid:'p3',holeId:h2});
    expect(cardCanEdit(r,'a','p3','p1')).toBe(false);
    expect(firstCardEntry({...r,status:'finished'},'a',null)).toBeNull();
  });
});
