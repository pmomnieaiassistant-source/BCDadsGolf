// What the scorecard shows for a game: a row under the scores with who leads a match after each hole, and the
// points so far. Display only: it reads a game's result and never changes how a game is scored.
import type { MatchState } from '../golf/match';
import type { GameResult } from './types';

export interface CardRow {
  /** Hole id -> what the cell shows: "AS" when all square, else the leader's short name and how many up ("Ann 2"). */
  marks: Record<string, string>;
  /** Who each short name is, for the line under the card: "A = Ann, B = Bob". */
  key: string;
}

/** Short names for two sides: first letters when they differ, else the first three letters, else A and B. */
export function sideTags(a: string, b: string): [string, string] {
  const clean = (s: string) => s.replace(/[^\p{L}\p{N}]/gu, '');
  const ca = clean(a), cb = clean(b);
  for (const n of [1, 3]) {
    const x = ca.slice(0, n).toUpperCase(), y = cb.slice(0, n).toUpperCase();
    if (x && y && x !== y) return [x, y];
  }
  return ['A', 'B'];
}

/**
 * The match row for a head-to-head match (match play, four-ball): the lead after each hole played, from the result's
 * own steps. Other formats are handled in gameCardRows below. Null when there is no head-to-head row.
 */
export function cardRow(formatId: string, res: GameResult, playerIds: readonly string[], name: (pid: string) => string): CardRow | null {
  const d = res.detail as { state?: MatchState; teams?: [string[], string[]] } | undefined;
  if (!d?.state?.steps) return null;
  let sides: [string, string];
  if (formatId === 'match' && playerIds.length === 2) sides = [name(playerIds[0]!), name(playerIds[1]!)];
  else if (formatId === 'fourball' && d.teams) sides = [d.teams[0].map(name).join(' & '), d.teams[1].map(name).join(' & ')];
  else return null;
  const initials = (t: string[]) => t.map((p) => name(p).replace(/[^\p{L}\p{N}]/gu, '').slice(0, 1).toUpperCase()).join('');
  const pair = formatId === 'fourball' ? [initials(d.teams![0]), initials(d.teams![1])] : null;
  const [ta, tb] = pair ? (pair[0] && pair[1] && pair[0] !== pair[1] ? pair as [string, string] : ['A', 'B']) : sideTags(sides[0], sides[1]);
  const marks: Record<string, string> = {};
  for (const s of d.state.steps) marks[s.key] = s.lead === 0 ? 'AS' : `${formatId==='match'?(s.lead>0?'↑':'↓'):(s.lead>0?ta:tb)}${Math.abs(s.lead)}`;
  return { marks, key: formatId==='match'?`↑ ${sides[0]}, ↓ ${sides[1]}; AS = all square`:`${ta} = ${sides[0]}, ${tb} = ${sides[1]}` };
}

/** The points line under the card ("Ann 3 · Bob 1"), or null when every player still has none. */
export function pointsLine(res: GameResult, playerIds: readonly string[], name: (pid: string) => string): string | null {
  if (!playerIds.some((p) => (res.points[p] ?? 0) !== 0)) return null;
  return playerIds.map((p) => `${name(p)} ${res.points[p] ?? 0}`).join(' · ');
}

// Display-only rows from the engine's structured results. Never parse golfer names or calculate a second score.
export interface GameCardRow extends CardRow { label: string; sum?: boolean; values?: Record<string,number>; descriptions?: Record<string,string> }
export function gameCardRows(formatId:string,res:GameResult,ids:readonly string[],name:(id:string)=>string):GameCardRow[] {
  const d=res.detail as { bets?:{label:string;steps:{key:string;lead:number}[]}[]; matches?:{teams:[string[],string[]];state:MatchState}[]; teams?:[string[],string[]]; holders?:Record<string,string|null>; cardScores?:Record<string,Record<string,number>>;targets?:Record<string,number> }|undefined;
  const initials=ids.map(id=>name(id).trim().charAt(0).toUpperCase());
  const tags=Object.fromEntries(ids.map((id,i)=>[id,initials[i]&&initials.filter(x=>x===initials[i]).length===1?initials[i]!:'P'+(i+1)]));
  const legend=ids.map(id=>tags[id]+' = '+name(id)).join('; ');
  const descriptions=Object.fromEntries(res.lines.map(l=>[l.holeId,l.text]));
  const single=cardRow(formatId,res,ids,name);
  if(single)return [{...single,label:formatId==='fourball'?'4-ball':'Match',descriptions}];
  if((formatId==='nassau'||formatId==='team_nassau')&&d?.bets){
    const names=d.teams?d.teams.map(t=>t.map(name).join(' & ')):[name(ids[0]!),name(ids[1]!)];
    const [a,b]=sideTags(names[0]!,names[1]!);
    return d.bets.map(bet=>({label:bet.label==='Overall'?'Nassau All':bet.label==='Front nine'?'Nassau F':bet.label==='Back nine'?'Nassau B':bet.label.replace('Front press','F press').replace('Back press','B press').replace(/ \(from \d+\)/,''),key:a+' = '+names[0]+'; '+b+' = '+names[1]+'; AS = all square',marks:Object.fromEntries(bet.steps.map(s=>[s.key,s.lead===0?'AS':(s.lead>0?a:b)+Math.abs(s.lead)]))}));
  }
  if(formatId==='sixes'&&d?.matches)return d.matches.map((m,i)=>{const [a,b]=sideTags(m.teams[0].map(name).join(' & '),m.teams[1].map(name).join(' & '));return {label:'Sixes '+(i+1),key:a+' = '+m.teams[0].map(name).join(' & ')+'; '+b+' = '+m.teams[1].map(name).join(' & '),marks:Object.fromEntries(m.state.steps.map(s=>[s.key,s.lead===0?'AS':(s.lead>0?a:b)+Math.abs(s.lead)])),descriptions};});
  if(formatId==='snake'&&d?.holders)return [{label:'Snake',key:legend+'; – = no holder',marks:Object.fromEntries(Object.entries(d.holders).map(([h,p])=>[h,p?tags[p]??'?':'–'])),descriptions}];
  if(formatId==='skins')return [{label:'Skins',key:legend+'; – = no winner',sum:true,values:Object.fromEntries(res.lines.map(l=>[l.holeId,Object.values(l.points??{}).reduce((a,b)=>a+b,0)])),marks:Object.fromEntries(res.lines.map(l=>[l.holeId,Object.entries(l.points??{}).map(([p,v])=>(tags[p]??'?')+v).join(' ')||'–'])),descriptions}];
  if(formatId==='vegas'&&d?.teams)return d.teams.map((team,i)=>({label:'Vegas '+(i+1),key:team.map(name).join(' & '),sum:true,marks:Object.fromEntries(res.lines.filter(l=>l.points?.[team[0]!]!==undefined).map(l=>[l.holeId,String(l.points![team[0]!]!)])),descriptions}));
  if((formatId==='lowhigh'||formatId==='lowtotal')&&d?.teams)return d.teams.map((team,i)=>({label:(formatId==='lowhigh'?'Low/High ':'Low/Total ')+(i+1),key:team.map(name).join(' & ')+' · points',sum:true,marks:Object.fromEntries(res.lines.filter(l=>l.points?.[team[0]!]!==undefined).map(l=>[l.holeId,String(l.points![team[0]!]!)])),descriptions}));
  if(formatId==='nines'||formatId==='quota')return ids.map(id=>({label:(formatId==='nines'?'Nines ':'Quota ')+tags[id],key:name(id)+(formatId==='quota'?' · earned points · target '+(d?.targets?.[id]??'–'):' · points'),sum:true,marks:Object.fromEntries(res.lines.filter(l=>l.points?.[id]!==undefined).map(l=>[l.holeId,String(l.points![id]!)])),descriptions}));
  if(formatId==='stroke'&&d?.cardScores)return ids.map(id=>({label:'Stroke '+tags[id],key:name(id)+' · game strokes',sum:true,marks:Object.fromEntries(Object.entries(d.cardScores![id]??{}).map(([h,v])=>[h,String(v)]))}));
  if(formatId==='stableford'||formatId==='wolf')return ids.map(id=>({label:(formatId==='wolf'?'Wolf ':'Stable ')+tags[id],key:name(id)+' · points',sum:true,marks:Object.fromEntries(res.lines.filter(l=>formatId==='wolf'||l.points?.[id]!==undefined).map(l=>[l.holeId,String(l.points?.[id]??0)])),descriptions}));
  return [];
}
export function gameRowTotal(row:GameCardRow,holes:readonly string[]):string{
  const marks=holes.flatMap(h=>row.marks[h]===undefined?[]:[row.marks[h]!]);
  if(!marks.length)return '';
  return row.sum?String(row.values?holes.reduce((s,h)=>s+(row.values?.[h]??0),0):marks.reduce((s,v)=>s+Number(v),0)):marks[marks.length-1]!;
}
