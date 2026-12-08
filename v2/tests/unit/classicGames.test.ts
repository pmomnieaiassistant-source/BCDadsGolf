import { describe, expect, it } from 'vitest';
import { harborHoles } from '../../src/domain/fixtures/courses';
import { nines,ninesPoints,quota,lowHigh,lowTotal,teamNassau } from '../../src/domain/games/classicFormats';
import { gameCardRows,gameRowTotal } from '../../src/domain/games/cardRow';
import { eligibility,type GameContext,type GamePlayer } from '../../src/domain/games/types';
import { gameNet } from '../../src/domain/ledger/ledger';
const P=(id:string,ch:number|null=0):GamePlayer=>({id,name:id.toUpperCase(),kind:'member',courseHandicap:ch});
const ctx=(ps:GamePlayer[],holes=harborHoles):GameContext=>({players:ps,holes,mode:{asynchronous:false,crossCourse:false}});
const card=(delta:(i:number)=>number=()=>0)=>Object.fromEntries(harborHoles.map((h,i)=>[h.id,h.par+delta(i)]));
const h=harborHoles.map(h=>h.id), names=(id:string)=>id.toUpperCase();
describe('Nines',()=>{
  it('all rankings and ties split exactly nine points',()=>{
    expect(ninesPoints([4,5,6])).toEqual([5,3,1]);
    expect(ninesPoints([6,4,4])).toEqual([1,4,4]);
    expect(ninesPoints([5,5,4])).toEqual([2,2,5]);
    expect(ninesPoints([4,4,4])).toEqual([3,3,3]);
  });
  it('uses relative handicaps and leaves missing holes blank',()=>{
    const c=ctx([P('a'),P('b',18),P('c')],harborHoles.slice(0,1));
    const result=nines.compute({ctx:c,settings:nines.validateSettings({},c),gross:{a:card(),b:card(),c:card()},events:[]});
    expect(result.points).toEqual({a:2,b:5,c:2});
    expect(gameCardRows('nines',result,['a','b','c'],names)[1]!.marks[h[0]!]).toBe('5');
    const pending=nines.compute({ctx:c,settings:nines.validateSettings({},c),gross:{a:card(),b:card()},events:[]});
    expect(pending.status).toBe('not_started');expect(pending.lines).toEqual([]);
  });
});
describe('Quota / Chicago',()=>{
  it('uses gross points, targets from course handicap and final margin; no double handicap',()=>{
    const c=ctx([P('a'),P('b',18)]);
    const settings=quota.validateSettings({},c);
    const r=quota.compute({ctx:c,settings,gross:{a:card(),b:card(()=>1)},events:[]});
    expect(r.points).toEqual({a:0,b:0});
    expect(gameRowTotal(gameCardRows('quota',r,['a','b'],names)[1]!,h)).toBe('18');
    const chicago=quota.compute({ctx:c,settings:{target:'39'},gross:{a:card(),b:card(()=>1)},events:[]});
    expect(chicago.points).toEqual({a:-3,b:-3});
  });
  it('requires valid handicaps and 18 holes; plus handicaps increase the target',()=>{
    expect(eligibility(quota,ctx([P('a',null),P('b')]))).toContain('Every player needs a course handicap.');
    expect(eligibility(quota,ctx([P('a'),P('b')],harborHoles.slice(0,9))).length).toBeGreaterThan(0);
    const c=ctx([P('a',-2),P('b',40)]);
    const r=quota.compute({ctx:c,settings:quota.validateSettings({},c),gross:{a:card(),b:card()},events:[]});
    expect(r.points).toEqual({a:-2,b:36});
  });
});
describe('Partner classics',()=>{
  const c=ctx(['a','b','c','d'].map(id=>P(id)),harborHoles.slice(0,1));
  const ids=c.players.map(p=>p.id);
  it('low-high and low-total reward different comparisons; ties award neither',()=>{
    const gross={a:{[h[0]!]:3},b:{[h[0]!]:7},c:{[h[0]!]:4},d:{[h[0]!]:5}};
    for(const f of [lowHigh,lowTotal]){
      const r=f.compute({ctx:c,settings:f.validateSettings({net:false},c),gross,events:[]});
      expect(r.points).toEqual({a:1,b:1,c:1,d:1});
      expect(gameCardRows(f.id,r,ids,names)).toHaveLength(2);
      const tie=f.compute({ctx:c,settings:f.validateSettings({net:false},c),gross:{a:card(),b:card(),c:card(),d:card()},events:[]});
      expect(tie.points).toEqual({a:0,b:0,c:0,d:0});
    }
  });
  it('Team Nassau shares Nassau presses and maps results back to real player IDs',()=>{
    const full=ctx(c.players);
    const r=teamNassau.compute({ctx:full,settings:teamNassau.validateSettings({net:false,autoPressAt:2,maxPresses:1},full),gross:{a:card(i=>i<2?-1:0),b:card(),c:card(),d:card()},events:[]});
    expect(r.status).toBe('complete');
    expect(r.points).toEqual({a:2,b:2,c:0,d:0});
    expect(gameCardRows('team_nassau',r,ids,names)).toHaveLength(4);
    expect(gameNet('team_nassau',r.points,100)).toEqual({a:200,b:200,c:-200,d:-200});
  });
  it('settlements balance using existing ledger rules',()=>{
    expect(gameNet('nines',{a:5,b:3,c:1},100)).toEqual({a:600,c:-600});
    expect(gameNet('lowhigh',{a:2,b:2,c:0,d:0},100)).toEqual({a:200,b:200,c:-200,d:-200});
    expect(gameNet('quota',{a:2,b:-2},100)).toEqual({a:400,b:-400});
  });
});
