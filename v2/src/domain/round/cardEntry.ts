// Cursor for direct scorecard input. The domain's existing canWrite is the authority for members;
// guest links may edit only their own live card. No score or game calculations live here.
import { canWrite, requiresPutts, type Round } from './round';
export interface CardEntry { pid:string; holeId:string }
export function cardCanEdit(r:Round,meId:string,guestPid:string|null,pid:string):boolean {
  if(r.status!=='in_progress')return false;
  return guestPid!==null?pid===guestPid&&r.participants.some(p=>p.id===pid&&p.canScore&&p.kind==='guest'):canWrite(r,meId,pid);
}
const missing=(r:Round,e:CardEntry)=>r.scores[e.pid]?.[e.holeId]?.gross==null||(requiresPutts(r,e.pid,e.holeId)&&r.scores[e.pid]?.[e.holeId]?.putts==null);
const entries=(r:Round,meId:string,guestPid:string|null)=>r.holes.flatMap(h=>r.participants.filter(p=>cardCanEdit(r,meId,guestPid,p.id)).map(p=>({pid:p.id,holeId:h.id})));
export function firstCardEntry(r:Round,meId:string,guestPid:string|null):CardEntry|null {
  return entries(r,meId,guestPid).find(e=>missing(r,e))??null;
}
/** First incomplete golfer after the saved cell; finish any earlier missing golfer on that same hole before advancing.
 * Never wrap to previous holes or overwrite a previously completed card. */
export function nextCardEntry(r:Round,meId:string,guestPid:string|null,current:CardEntry):CardEntry|null {
  const all=entries(r,meId,guestPid);
  const i=all.findIndex(e=>e.pid===current.pid&&e.holeId===current.holeId);
  if(i<0)return null;
  const same=all.filter(e=>e.holeId===current.holeId&&e.pid!==current.pid);
  const later=all.slice(i+1).filter(e=>e.holeId===current.holeId);
  return later.find(e=>missing(r,e))??same.find(e=>missing(r,e))??all.slice(i+1).find(e=>e.holeId!==current.holeId&&missing(r,e))??null;
}
