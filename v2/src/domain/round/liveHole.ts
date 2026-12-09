import { allocateStrokes } from '../golf/handicap';
import { strokesFor } from '../games/formats';
import { formatById } from '../games/registry';
import { canWrite, gameContext, requiresPutts, type Round } from './round';

const RELATIVE = new Set(['match','skins','nassau','vegas','wolf','fourball','sixes','nines','lowhigh','lowtotal','team_nassau']);
const ABSOLUTE = new Set(['stroke','stableford']);
export interface HoleStrokes { label: string; strokes: Record<string,number>; }
export function holeStrokes(r:Round,holeId:string):HoleStrokes[] {
  const games=r.games.filter(g=>g.holeIds.includes(holeId));
  const groups:HoleStrokes[]=[];
  for(const g of games){
    if(!RELATIVE.has(g.formatId)&&!ABSOLUTE.has(g.formatId))continue;
    const settings=g.settings as {net?:boolean;allowancePct?:number};
    const ctx=gameContext(r,g);
    const allocation=strokesFor(ctx.players,ctx.holes,settings.allowancePct??100,settings.net!==false,RELATIVE.has(g.formatId));
    const strokes=Object.fromEntries(ctx.players.map(p=>[p.id,allocation.perHole[p.id]?.[holeId]??0]));
    groups.push({label:formatById(g.formatId)?.name??g.formatId,strokes});
  }
  // No game: the traditional course-handicap marks are still useful. A gross-only game never invents strokes.
  if(!groups.length&&!games.length)groups.push({label:'Course handicap',strokes:Object.fromEntries(r.participants.map(p=>[p.id,allocateStrokes(p.courseHandicap??0,r.holes)[holeId]??0]))});
  return groups;
}
export function writableHolePlayer(r:Round,actor:string,guest:string|null,pid:string):boolean {
  return r.status==='in_progress' && (guest?guest===pid:canWrite(r,actor,pid));
}
export function parDefaults(r:Round,actor:string,guest:string|null,holeId:string):{ids:string[];blocked:string[]} {
  const h=r.holes.find(x=>x.id===holeId);
  const ids:string[]=[],blocked:string[]=[];
  if(!h||r.status!=='in_progress')return {ids,blocked};
  for(const p of r.participants){
    if(!writableHolePlayer(r,actor,guest,p.id))continue;
    const s=r.scores[p.id]?.[holeId];
    if(requiresPutts(r,p.id,holeId)&&s?.putts==null){blocked.push(p.name+': enter putts');continue;}
    if(s?.gross!=null)continue;
    if(r.unresolved.includes(holeId)){blocked.push(p.name+': choose par');continue;}
    if((s?.putts??0)>h.par||(s?.penalties??0)>=h.par){blocked.push(p.name+': enter actual score');continue;}
    ids.push(p.id);
  }
  return {ids,blocked};
}
