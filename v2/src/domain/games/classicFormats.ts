// Established recreational formats. These read the same round card as the original formats.
// Nines: https://www.fairgamegolf.com/games/nine-points
// Quota: https://www.golfdigest.com/story/how-to-play-chicago-golf-game-explained
// Low-high: https://www.golfdigest.com/story/the-best-golf-gambling-games-explained/how-to-play-low-ball-high-ball-golf-games-explained
// Low-total: https://www.golfcompendium.com/2024/08/low-ball-low-total.html
// Team Nassau: https://www.golfdigest.com/story/how-to-play-a-nassau-golf-gambling-game
import { bool, grossOf, nassau, obj, pct, strokesFor, zeroPoints, type MatchSettings, type NassauSettings } from './formats';
import { checkPairs, pairNet, type Pairs } from './teamFormats';
import type { GameFormat, GameInput, GameResult, HoleLine, FieldSpec } from './types';

const sameDay = { simultaneous:true, asynchronous:false, crossCourse:false, ghost:true, requiresLiveDecisions:false };
const handicapFields: FieldSpec[] = [{key:'net',label:'Use handicaps',kind:'boolean'},{key:'allowancePct',label:'Handicap allowance',kind:'percent',min:0,max:100}];
const sign = (n:number)=>n>0?'+'+n:String(n);
function pointResult<S>(inp:GameInput<S>,points:Record<string,number>,lines:HoleLine[],detail?:unknown):GameResult {
  const done=lines.length===inp.ctx.holes.length;
  const best=Math.max(...Object.values(points));
  const leaders=inp.ctx.players.filter(p=>points[p.id]===best).map(p=>p.name);
  return {status:done?'complete':lines.length?'in_progress':'not_started',headline:!lines.length?'Not started':leaders.length>1?'Tied: '+leaders.join(', ')+' · '+best+' pts':leaders[0]+(done?' wins':' leads')+' · '+best+' pts',points,lines,needs:null,detail};
}

/** Divide the positions shared by equal scores. All holes always distribute exactly nine points. */
export function ninesPoints(scores:readonly number[]):number[]{
  if(scores.length!==3||scores.some(x=>!Number.isFinite(x)))throw new Error('Nines needs three scores.');
  const ordered=[...scores].sort((a,b)=>a-b);
  const weights=[5,3,1];
  return scores.map(score=>{
    const lo=ordered.indexOf(score),hi=ordered.lastIndexOf(score);
    return weights.slice(lo,hi+1).reduce((a,b)=>a+b,0)/(hi-lo+1);
  });
}
export const nines:GameFormat<MatchSettings>={
  id:'nines',rulesetVersion:'nines-1',name:'Nines (5-3-1)',
  summary:'Three golfers split nine points per hole: 5, 3, 1. Tied positions split their points.',
  compatibility:{...sameDay,minPlayers:3,maxPlayers:3},
  defaults:{net:true,allowancePct:100},fields:handicapFields,
  validateSettings(raw){const r=obj(raw);return {net:bool(r.net,true),allowancePct:pct(r.allowancePct)};},
  compute(inp){
    const {ctx,settings}=inp, points=zeroPoints(ctx.players),lines:HoleLine[]=[];
    const st=strokesFor(ctx.players,ctx.holes,settings.allowancePct,settings.net,true);
    for(const h of ctx.holes){
      const gross=ctx.players.map(p=>grossOf(inp,p.id,h.id));
      if(gross.some(x=>x===null))break;
      const awards=ninesPoints(gross.map((v,i)=>v!-st.perHole[ctx.players[i]!.id]![h.id]!));
      const per=Object.fromEntries(ctx.players.map((p,i)=>[p.id,awards[i]!]));
      ctx.players.forEach(p=>{points[p.id]!+=per[p.id]!;});
      lines.push({holeId:h.id,number:h.number,points:per,text:ctx.players.map(p=>p.name+' '+per[p.id]).join(' · ')});
    }
    return pointResult(inp,points,lines);
  }
};

export interface QuotaSettings { target:'36'|'39' }
export const quota:GameFormat<QuotaSettings>={
  id:'quota',rulesetVersion:'quota-1',name:'Quota / Chicago',
  summary:'Gross bogey 1, par 2, birdie 4, eagle or better 8. Beat your personal 36 or 39 minus course handicap target.',
  compatibility:{...sameDay,minPlayers:2,maxPlayers:8,holes:18,needsHandicap:true},
  defaults:{target:'36'},
  fields:[{key:'target',label:'Starting quota',kind:'choice',options:[{value:'36',label:'Quota (36 minus handicap)'},{value:'39',label:'Chicago (39 minus handicap)'}]}],
  validateSettings(raw,ctx){
    const target=obj(raw).target??'36';
    if(target!=='36'&&target!=='39')throw new Error('Choose Quota or Chicago.');
    if(ctx.players.some(p=>p.courseHandicap==null))throw new Error('Quota needs a course handicap for every player.');
    return {target};
  },
  compute(inp){
    const {ctx,settings}=inp;
    if(ctx.players.some(p=>p.courseHandicap==null))throw new Error('Quota needs a course handicap for every player.');
    // This first version is full 18 only: do not accidentally apply a full handicap to a short game.
    const targets=Object.fromEntries(ctx.players.map(p=>[p.id,Math.max(0,Number(settings.target)-(p.courseHandicap!))]));
    const earned=zeroPoints(ctx.players),lines:HoleLine[]=[];
    for(const h of ctx.holes){
      const scores=ctx.players.map(p=>grossOf(inp,p.id,h.id));
      if(scores.some(x=>x===null))break;
      const per=Object.fromEntries(ctx.players.map((p,i)=>{const d=scores[i]!-h.par;return [p.id,d<=-2?8:d===-1?4:d===0?2:d===1?1:0];}));
      ctx.players.forEach(p=>{earned[p.id]!+=per[p.id]!;});
      lines.push({holeId:h.id,number:h.number,points:per,text:ctx.players.map(p=>p.name+' '+per[p.id]).join(' · ')});
    }
    const points=Object.fromEntries(ctx.players.map(p=>[p.id,earned[p.id]!-targets[p.id]!]));
    const result=pointResult(inp,points,lines,{targets,earned});
    if(lines.length){const top=Math.max(...Object.values(points));const leaders=ctx.players.filter(p=>points[p.id]===top).map(p=>p.name);result.headline=leaders.join(', ')+(leaders.length>1?' tied':result.status==='complete'?' wins':' leads')+' · '+sign(top)+' vs quota';}
    else result.headline=ctx.players.map(p=>p.name+' target '+targets[p.id]).join(' · ');
    return result;
  }
};

interface PartnerPointsSettings extends MatchSettings {teams:Pairs|null}
function partnerPoints(id:'lowhigh'|'lowtotal',name:string,summary:string,compare:'high'|'total'):GameFormat<PartnerPointsSettings>{
  return {id,rulesetVersion:id+'-1',name,summary,
    compatibility:{...sameDay,minPlayers:4,maxPlayers:4},
    defaults:{net:true,allowancePct:90,teams:null},
    fields:[{key:'teams',label:'Teams',kind:'teams',size:2},...handicapFields],
    validateSettings(raw,ctx){const r=obj(raw);return {net:bool(r.net,true),allowancePct:pct(r.allowancePct,90),teams:checkPairs(r.teams,ctx,name)};},
    compute(inp){
      const {ctx,settings}=inp, teams=settings.teams!, points=zeroPoints(ctx.players),lines:HoleLine[]=[];
      const st=strokesFor(ctx.players,ctx.holes,settings.allowancePct,settings.net,true);
      const teamName=(i:number)=>teams[i]!.map(id=>ctx.players.find(p=>p.id===id)!.name).join(' & ');
      for(const h of ctx.holes){
        if(ctx.players.some(p=>grossOf(inp,p.id,h.id)===null))break;
        const scores=teams.map(team=>team.map(id=>grossOf(inp,id,h.id)!-st.perHole[id]![h.id]!));
        const lows=scores.map(a=>Math.min(...a)),other=scores.map(a=>compare==='high'?Math.max(...a):a.reduce((a,b)=>a+b,0));
        const award=(v:number[])=>v[0]!<v[1]!?0:v[0]!>v[1]!?1:-1;
        const winners=[award(lows),award(other)], per=zeroPoints(ctx.players);
        winners.forEach(w=>{if(w>=0)teams[w]!.forEach(id=>{per[id]!++;points[id]!++;});});
        const label=(w:number)=>w<0?'tied':teamName(w);
        lines.push({holeId:h.id,number:h.number,points:per,text:'Low ball: '+label(winners[0]!)+' · '+(compare==='high'?'High ball':'Low total')+': '+label(winners[1]!)});
      }
      return pointResult(inp,points,lines,{teams});
    }
  };
}
export const lowHigh=partnerPoints('lowhigh','Low Ball–High Ball','Two teams of two. One point for the lower low score, one for the lower high score. Ties earn neither side a point.','high');
export const lowTotal=partnerPoints('lowtotal','Low Ball–Low Total','Two teams of two. One point for the lowest individual score, one for the lowest combined team score. Ties earn neither side a point.','total');

interface TeamNassauSettings extends NassauSettings {teams:Pairs|null}
export const teamNassau:GameFormat<TeamNassauSettings>={
  id:'team_nassau',rulesetVersion:'team_nassau-1',name:'Team Nassau',
  summary:'Better-ball match play, two against two. Front, back and overall, with the same optional presses as Nassau.',
  compatibility:{...sameDay,minPlayers:4,maxPlayers:4,holes:18},
  defaults:{...nassau.defaults,allowancePct:90,teams:null},
  fields:[{key:'teams',label:'Teams',kind:'teams',size:2},...nassau.fields],
  validateSettings(raw,ctx){const r=obj(raw);return {...nassau.validateSettings({...r,allowancePct:r.allowancePct??90},ctx),teams:checkPairs(r.teams,ctx,'Team Nassau')};},
  compute(inp){
    const {ctx,settings}=inp,teams=settings.teams!;
    const st=strokesFor(ctx.players,ctx.holes,settings.allowancePct,settings.net,true);
    // Feed the existing Nassau engine two transient better-ball comparison streams. No team score is saved to a golfer.
    const sides=teams.map((t,i)=>({id:'side'+i,name:t.map(id=>ctx.players.find(p=>p.id===id)!.name).join(' & '),kind:'member' as const,courseHandicap:0}));
    const gross=Object.fromEntries(teams.map((t,i)=>[sides[i]!.id,Object.fromEntries(ctx.holes.map(h=>[h.id,pairNet(inp,t,h,st.perHole)]))]));
    const res=nassau.compute({ctx:{...ctx,players:sides},settings:{...settings,net:false},gross,events:inp.events});
    const points=Object.fromEntries(teams.flatMap((t,i)=>t.map(id=>[id,res.points[sides[i]!.id]??0])));
    return {...res,points,detail:{...(res.detail as object),teams,strokes:st.total}};
  }
};
