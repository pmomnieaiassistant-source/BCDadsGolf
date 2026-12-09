import { emptyScore, validateScorePatch } from '../golf/scores';
import type { HoleScore, HoleSpec } from '../golf/types';
import { canWrite, type Round } from '../round/round';
import type { ScanRead } from '../scan/scan';

export type JournalPatch=Pick<Partial<HoleScore>,'gross'|'putts'|'penalties'|'bunkerShots'|'teeDirection'|'teeOutcome'|'gir'>;
export interface JournalChange {pid:string;holeId:string;name:string;hole:number;patch:JournalPatch;before:JournalPatch;revision:number;auto:boolean;quote:string}
export interface JournalPlan {changes:JournalChange[];warnings:string[]}
const words=['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve','thirteen','fourteen','fifteen','sixteen','seventeen','eighteen','nineteen','twenty'];
const num='(?:'+words.join('|')+'|[0-9]{1,2})';
const scoreWord='(?:'+num+'|par|birdie|eagle|albatross|bogey|double bogey|triple bogey)';
const integer=(s:string)=>words.includes(s)?words.indexOf(s):Number(s);
const scoreValue=(s:string,par:number)=>(({par,birdie:par-1,eagle:par-2,albatross:par-3,bogey:par+1,'double bogey':par+2,'triple bogey':par+3} as Record<string,number>)[s]??integer(s));
const escape=(s:string)=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const keys=(p:JournalPatch)=>Object.keys(p) as (keyof JournalPatch)[];
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
export function currentFields(r:Round,pid:string,holeId:string,patch:JournalPatch):JournalPatch{
 const s=r.scores[pid]?.[holeId]??emptyScore(holeId);
 return Object.fromEntries(keys(patch).map(k=>[k,s[k]])) as JournalPatch;
}
export function unchanged(r:Round,c:JournalChange):boolean{
 return same(currentFields(r,c.pid,c.holeId,c.patch),c.before);
}
export function planJournal(r:Round,actor:string,hole:HoleSpec,text:string,reads:ScanRead[]=[]):JournalPlan{
 const warnings:string[]=[], changes:JournalChange[]=[];
 if(r.status!=='in_progress')return {changes,warnings};
 const players=r.participants.filter(p=>p.kind!=='ghost');
 const me=players.find(p=>p.memberId===actor);
 const candidates=new Map<string,{pid:string;hole:HoleSpec;patch:JournalPatch;quote:string;review:boolean;conflicts:Set<keyof JournalPatch>}>();
 const add=(pid:string,h:HoleSpec,p:JournalPatch,quote:string,review=false)=>{
  if(!canWrite(r,actor,pid)){warnings.push('A mentioned card is not editable by you.');return;}
  const k=pid+'|'+h.id;
  const item=candidates.get(k)??{pid,hole:h,patch:{},quote:'',review:false,conflicts:new Set<keyof JournalPatch>()};
  for(const key of keys(p)){
   if(key in item.patch&&!same(item.patch[key],p[key]))item.conflicts.add(key);
   if(!item.conflicts.has(key))Object.assign(item.patch,{[key]:p[key]});
  }
  item.quote=[item.quote,quote].filter(Boolean).join(' · ');item.review ||=review;
  candidates.set(k,item);
 };
 // Only tightly anchored, past-tense statements or explicit numeric shorthand are parsed locally.
 // No inference from club numbers, approach distances, intentions or negative statements.
 const names=players.flatMap(p=>[p.name,p.name.split(' ')[0]!].filter(Boolean).map(n=>({n:n.toLowerCase(),pid:p.id})));
 const unique=names.filter(x=>!names.some(y=>y.n===x.n&&y.pid!==x.pid));
 const namesRx=[...new Set(unique.map(x=>x.n))].sort((a,b)=>b.length-a.length).map(escape).join('|');
 const subjectRx=new RegExp('^(i|me|my'+(namesRx?'|'+namesRx:'')+')\\b\\s*','i');
 const clauses=text.toLowerCase().replace(/[’']/g,"'").split(/[.!?;\n,]+|\s+and\s+(?=i\b|(?:my|me)\b)/i);
 for(const raw of clauses){
  let body=raw.trim();
  if(!body||text.includes('?')||/\b(?:maybe|probably|think|guess|might|could|would|should|wanted|hope|if|not|never|didn't|don't|will|next|practice|almost|instead)\b/.test(body)||/\b(?:hole|on the)\s+\d+\b/.test(body))continue;
  const subject=subjectRx.exec(body);
  if(!subject)continue;
  const who=subject[1]!.toLowerCase();
  const pid=['i','me','my'].includes(who)?me?.id:unique.find(x=>x.n===who)?.pid;
  if(!pid)continue;
  body=body.slice(subject[0].length).trim();
  const patch:JournalPatch={};
  const score=new RegExp('^(?:(?:made|had|shot|scored|got|took|score(?: was)?)\\s+)?(?:a\\s+)?('+scoreWord+')(?:\\s+strokes?)?(?=$|\\s+(?:with|and)\\s+|\\s+\\d+\\s+putts?\\b)','i').exec(body);
  if(score){
   const tail=body.slice(score[0].length).trim();
   if(tail&&!new RegExp('^(?:(?:with|and)\\\\s+)?'+num+'\\\\s+putts?\\\\b','i').test(tail))continue;
   const v=scoreValue(score[1]!,hole.par);
   if(!r.unresolved.includes(hole.id)||Number.isFinite(integer(score[1]!)))patch.gross=v;
   else warnings.push('Choose the par before using relative score words.');
   const rest=body.slice(score[0].length).trim();
   const putts=new RegExp('^(?:(?:with|and)\\s+)?('+num+')\\s+putts?\\b','i').exec(rest);
   if(putts)patch.putts=integer(putts[1]!);
  }else{
   const putts=new RegExp('^(?:(?:had|took|made|recorded)\\s+)?('+num+')\\s+putts?$','i').exec(body);
   const putted=new RegExp('^('+num+')[- ]putted$','i').exec(body);
   const penalty=new RegExp('^(?:(?:had|took)\\s+)?('+num+')\\s+penalty strokes?$','i').exec(body);
   const bunker=new RegExp('^(?:(?:had|took)\\s+)?('+num+')\\s+bunker shots?$','i').exec(body);
   if(putts||putted)patch.putts=integer((putts??putted)![1]!);
   if(penalty)patch.penalties=integer(penalty[1]!);
   if(bunker)patch.bunkerShots=integer(bunker[1]!);
   const fairway=/^(?:missed (?:the )?fairway|hit (?:my |the )?(?:drive|tee shot))\s+(left|right)(?:$| and hit (?:my |the )?approach\b)/.exec(body);
   if(hole.par>=4&&fairway){patch.teeDirection=fairway[1] as 'left'|'right';}
   if(hole.par>=4&&/^hit (?:the )?fairway$/.test(body)){patch.teeDirection='center';patch.teeOutcome='fairway';}
   if(/^hit (?:the )?green in regulation$/.test(body))patch.gir={value:true,source:'explicit'};
   if(/^missed (?:the )?green in regulation$/.test(body))patch.gir={value:false,source:'explicit'};
  }
  if(keys(patch).length)add(pid,hole,patch,raw.trim());
 }
 // AI suggestions are opt-in and always reviewed; never replace an explicit local read.
 for(const read of reads){
  const h=r.holes.find(x=>x.id===read.holeId&&x.number===read.hole);
  if(!h||!Number.isInteger(read.gross)||read.gross<1||read.gross>99)continue;
  const known=candidates.get(read.pid+'|'+h.id);
  if(known&&('gross'in known.patch||known.conflicts.has('gross')))continue;
  add(read.pid,h,{gross:read.gross},'AI score suggestion',true);
 }
 for(const item of candidates.values()){
  const p=players.find(x=>x.id===item.pid);if(!p)continue;
  for(const key of item.conflicts){delete item.patch[key];warnings.push(p.name+': conflicting '+key+'; enter it manually.');}
  if(!keys(item.patch).length)continue;
  const old=r.scores[item.pid]?.[item.hole.id]??emptyScore(item.hole.id);
  let patch:JournalPatch;
  try{
   patch=validateScorePatch(item.patch,item.hole);
   const merged={...old,...patch};
   if(merged.gross!=null&&(merged.putts!=null&&merged.putts>merged.gross||merged.penalties!=null&&merged.penalties>=merged.gross))throw Error('Stats do not match the score.');
  }catch{warnings.push(p.name+': score or stats need checking.');continue;}
  for(const k of keys(patch))if(same(old[k],patch[k]))delete patch[k];
  if(!keys(patch).length)continue;
  const before=currentFields(r,item.pid,item.hole.id,patch);
  const blank=(k:keyof JournalPatch)=>old[k]==null||old[k]==='unknown'||(k==='gir'&&old.gir.source!=='explicit');
  changes.push({pid:item.pid,holeId:item.hole.id,name:p.name,hole:item.hole.number,patch,before,revision:old.revision,auto:!item.review&&p.memberId===actor&&keys(patch).every(blank),quote:item.quote});
 }
 return {changes,warnings:[...new Set(warnings)]};
}
export function describeJournalPatch(p:JournalPatch):string{
 return keys(p).map(k=>k==='gir'?'green in regulation: '+(p.gir?.value==null?'unknown':p.gir.value?'yes':'no'):k==='teeDirection'?'tee direction: '+p[k]:k==='teeOutcome'?'tee result: '+p[k]:k==='gross'?'score '+(p[k]??'blank'):k==='bunkerShots'?'bunker shots: '+p[k]:k+': '+(p[k]??'blank')).join(' · ');
}
