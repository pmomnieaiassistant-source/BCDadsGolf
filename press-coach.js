/* Private, evidence-based coaching summaries. No network calls, no inferred shots. */
(function(root){
"use strict";
const finite=x=>typeof x==="number"&&Number.isFinite(x);
function analyze(rows,courseId=null){
 const filtered=(Array.isArray(rows)?rows:[]).filter(r=>r&&r.round_id&&(!courseId||r.round?.course_id===courseId));
 // Multiple partial notes can overlap. Use newest explicit fact for each stat; never sum notes.
 const groups=new Map();
 for(const r of [...filtered].sort((a,b)=>String(a.created_at).localeCompare(String(b.created_at)))){
  for(const f of Array.isArray(r.result?.facts)?r.result.facts:[]){
   if(!Number.isInteger(f.hole)||f.hole<1||f.hole>18)continue;
   const key=r.round_id+":"+f.hole;
   const h=groups.get(key)||{roundId:r.round_id,hole:f.hole,course:r.round?.course?.name||"Course",courseId:r.round?.course_id,date:r.round?.played_on,stats:{},shots:[],sources:[]};
   for(const k of ["score","putts","penalties","sand","gir","tee_result"])if(f[k]!=null)h.stats[k]=f[k];
   // Choose the most detailed single description, not concatenation of possibly overlapping notes.
   const shots=(Array.isArray(f.shots)?f.shots:[]).filter(s=>s&&typeof s==="object");
   if(shots.length>=h.shots.length&&shots.length){h.shots=shots;h.shotSource=r.id;}
   h.sources.push(r.id);groups.set(key,h);
  }
 }
 const holes=[...groups.values()],count=(k,p)=>{const a=holes.filter(h=>h.stats[k]!=null);return {n:a.length,value:a.filter(h=>p(h.stats[k])).length}};
 const mean=k=>{const a=holes.map(h=>h.stats[k]).filter(finite);return {n:a.length,value:a.length?a.reduce((s,v)=>s+v,0)/a.length:null}};
 const tee=holes.filter(h=>["fairway","hit","left","right","miss"].includes(h.stats.tee_result));
 const clubs={};
 for(const h of holes)for(const s of h.shots){if(typeof s.club!=="string"||!s.club.trim())continue;const key=s.club.trim().toLowerCase();const c=clubs[key]||{club:key,n:0,distanceN:0,distanceSum:0,finish:{}};c.n++;if(finite(s.actual_yards)&&s.actual_yards>=0){c.distanceN++;c.distanceSum+=s.actual_yards}if(["fairway","rough","bunker","fringe","green","water","out_of_bounds","holed"].includes(s.finish))c.finish[s.finish]=(c.finish[s.finish]||0)+1;clubs[key]=c}
 return {notes:filtered.length,rounds:new Set(filtered.map(r=>r.round_id)).size,holes:holes.length,tee:{n:tee.length,hit:tee.filter(h=>["fairway","hit"].includes(h.stats.tee_result)).length,left:tee.filter(h=>h.stats.tee_result==="left").length,right:tee.filter(h=>h.stats.tee_result==="right").length},gir:count("gir",v=>v===true),putts:mean("putts"),penalties:mean("penalties"),sand:mean("sand"),clubs:Object.values(clubs).sort((a,b)=>b.n-a.n),history:holes.sort((a,b)=>String(b.date).localeCompare(String(a.date)))};
}
function observations(a){const out=[];
 if(a.tee.n>=5){const {left,right,n}=a.tee;if(right>=3&&right>left*2)out.push({title:"Right-side tee misses",body:right+" of "+n+" recorded tee outcomes went right. Check setup and alignment at your next practice session."});else if(left>=3&&left>right*2)out.push({title:"Left-side tee misses",body:left+" of "+n+" recorded tee outcomes went left. Check setup and alignment at your next practice session."})}
 if(a.putts.n>=5&&a.putts.value>=2.1)out.push({title:"Putting practice",body:"Your journal records "+a.putts.value.toFixed(2)+" putts per noted hole. Consider a short putting and distance-control session; this is not a diagnosis of the cause."});
 if(a.penalties.n>=5&&a.penalties.value>=.3)out.push({title:"Keep the ball in play",body:"Penalty strokes average "+a.penalties.value.toFixed(2)+" per noted hole. Review the specific holes and decision-making before changing your strategy."});
 return out;
}
const api={analyze,observations};if(typeof module!=="undefined"&&module.exports)module.exports=api;if(root)root.PressCoach=api;
})(typeof window!=="undefined"?window:null);
