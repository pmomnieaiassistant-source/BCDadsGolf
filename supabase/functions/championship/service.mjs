import E from "./engine.mjs";

const bad=(message)=>{throw new Error(message)};
const clone=x=>JSON.parse(JSON.stringify(x));
const has=(o,k)=>Object.hasOwn(o,k);
const date=v=>typeof v==="string"&&Number.isFinite(Date.parse(v))&&/^\d{4}-\d{2}-\d{2}T/.test(v);
const active=(s,id)=>s.rounds.flat().find(m=>m.id===id);
const involved=(m,id)=>m.a===id||m.b===id;
const member=(s,id)=>s.players.some(p=>p.id===id);
const role=(g,id)=>g.ids[0]===id?"A":g.ids[1]===id?"B":null;
function canRead(s,actor){if(!actor?.id||(!member(s,actor.id)&&!actor.admin))bad("Not a championship participant.")}
function checkWindow(s,m,now){if(!date(now)||Date.parse(now)<Date.parse(s.start)||Date.parse(now)>Date.parse(s.deadlines[m.round-1]))bad("This stage is outside its playing window.");if(m.round>1&&Date.parse(now)<Date.parse(s.deadlines[m.round-2]))bad("This stage has not opened yet.")}
function idsFor(m){return m.games.length%2===0?[m.a,m.b]:[m.b,m.a]}
function currentGame(s,m){return s.sessions[m.id]||{ids:idsFor(m),number:m.games.length+1,declarations:{},match:null,first:null,second:{},reveals:{}}}
function cleanScore(raw,hole){
 if(!raw||!Number.isInteger(raw.score)||raw.score<1||raw.score>99)bad("Gross score must be 1–99.");
 const stats=E.normalizeStats(raw);
 if(hole.par===3)stats.fairway="na";
 if((stats.putts||0)+(stats.penalties||0)+(stats.sand||0)>raw.score)bad("Statistics exceed gross score.");
 return {score:raw.score,...stats};
}
function nextHole(g){return Object.keys(g.second).length+1}
function scoreMap(o){return Object.fromEntries(Object.entries(o||{}).map(([k,v])=>[k,v.score]))}
function result(g){return E.matchResult(g.match,scoreMap(g.first),scoreMap(g.second),"B")}
function firstAt(g,n){let p=g.match.pairs.find(x=>x.b.number===n);return {p,score:g.first[p.a.number]}}
function createSeason(payload,actor,players,now){
 if(!actor?.admin)bad("Only a club admin can create a championship.");
 if(!Array.isArray(players)||players.length<2||players.length>32||players.some(p=>!p.id||typeof p.name!=="string"||!p.name.trim()||p.name.length>80))bad("Select 2–32 active club members.");
 const title=typeof payload.title==="string"?payload.title.trim():"";
 if(!title||title.length>120||![1,3,5].includes(payload.bestOf)||typeof payload.allowance!=="number"||!Number.isFinite(payload.allowance)||payload.allowance<0||payload.allowance>100)bad("Invalid tournament settings.");
 const rounds=E.bracket(players);
 if(!date(payload.start)||!Array.isArray(payload.deadlines)||payload.deadlines.length!==rounds.length||payload.deadlines.some((d,i)=>!date(d)||Date.parse(d)<=Date.parse(i?payload.deadlines[i-1]:payload.start)))bad("Set an opening time and increasing stage deadlines.");
 return {schema:1,method:E.VERSION,title,players:players.map((p,i)=>({id:p.id,name:p.name,seed:i+1})),bestOf:payload.bestOf,allowance:payload.allowance,start:payload.start,deadlines:payload.deadlines,rounds,sessions:{},archive:[],events:[],createdAt:now,createdBy:actor.id};
}
// The only serialization path exposed to browsers. Raw state never leaves the server.
function project(s,actor){
 canRead(s,actor);
 const sessions={};
 for(const [id,g] of Object.entries(s.sessions)){
   const m=active(s,id),r=role(g,actor.id);
   const summary={ids:g.ids,number:g.number,phase:!g.first?"post":!g.match?"declare":"chase",declared:g.ids.map(k=>has(g.declarations,k)),firstPosted:!!g.first,holesSubmitted:Object.keys(g.second).length};
   if(r){
     summary.myRole=r;summary.myDeclaration=g.declarations[actor.id]||null;
     if(g.match)summary.match=g.match; // layout, index and strokes; no actual scores
     if(r==="A"&&g.first)summary.myScores=g.first;
     if(r==="B"&&g.first&&g.match){
       summary.myScores=g.second;
       summary.opponentReveals={};
       for(const [n,st] of Object.entries(g.reveals)){
         const {p,score}=firstAt(g,Number(n));
         const facts=E.reveal(score,st===3?"finish":st===2?"approach":"tee");
         summary.opponentReveals[n]={hole:p.a.number,stage:st,...facts,...(st===3?{score:score.score}: {})};
       }
       summary.result=result(g);
     }
   }
   sessions[id]=summary;
 }
 const archive=s.archive.map(g=>({matchId:g.matchId,number:g.number,ids:g.ids,finishedAt:g.finishedAt,outcome:g.outcome,match:g.match,...(role(g,actor.id)?{first:g.first,second:g.second}:{})}));
 return {schema:s.schema,method:s.method,title:s.title,players:s.players,bestOf:s.bestOf,allowance:s.allowance,start:s.start,deadlines:s.deadlines,rounds:s.rounds,sessions,archive,events:s.events,viewer:actor.id,admin:!!actor.admin};
}
// Actor, course snapshot and handicap come from the authenticated server adapter, not the request.
function transition(old,action,actor,now,verifiedDeclaration=null){
 canRead(old,actor);const s=clone(old);
 if(!action||typeof action.type!=="string")bad("Action required.");
 if(action.type==="extend_stage"){
   if(!actor.admin)bad("Only a club admin can extend a stage.");
   const i=action.stage,deadline=action.deadline;
   if(!Number.isInteger(i)||i<0||i>=s.rounds.length||!date(deadline)||!date(now))bad("Invalid stage or deadline.");
   if(Date.parse(deadline)<=Date.parse(s.deadlines[i])||Date.parse(deadline)<=Date.parse(now))bad("Extension must move the deadline forward.");
   if(i<s.deadlines.length-1&&Date.parse(deadline)>=Date.parse(s.deadlines[i+1]))bad("The extension must end before the next stage deadline.");
   if(!s.rounds[i].some(m=>m.status==="ready"))bad("No open series in this stage.");
   const previous=s.deadlines[i];s.deadlines[i]=deadline;
   s.events.unshift({kind:"stage_extended",stage:i,previous,deadline,date:now,by:actor.id});return s;
 }
 if(typeof action.matchId!=="string")bad("Match required.");
 if(action.type==="forfeit"){
   if(!actor.admin)bad("Only a club admin can adjudicate a missed deadline.");
   const m=active(s,action.matchId);
   if(!m||m.status!=="ready"||!involved(m,action.winner)||!date(now)||Date.parse(now)<=Date.parse(s.deadlines[m.round-1]))bad("Only an open series past its deadline can be forfeited.");
   // A forfeit resolves the series without inventing a played match or scorecard.
   m.winner=action.winner;m.status="complete";m.resolution="forfeit";m.resolvedAt=now;
   for(let r=1;r<s.rounds.length;r++)for(let j=0;j<s.rounds[r].length;j++){const next=s.rounds[r][j],a=s.rounds[r-1][j*2],b=s.rounds[r-1][j*2+1];if(next.status==="waiting"&&a.winner&&b.winner){next.a=a.winner;next.b=b.winner;next.status="ready"}}
   if(s.sessions[m.id]){s.voidedSessions??=[];s.voidedSessions.push({matchId:m.id,voidedAt:now,session:s.sessions[m.id]});delete s.sessions[m.id];}
   s.events.unshift({kind:"series_forfeit",matchId:m.id,winner:m.winner,date:now,by:actor.id});return s;
 }
 const m=active(s,action.matchId);
 if(!m||m.status!=="ready"||!involved(m,actor.id))bad("This matchup is not open to you.");
 checkWindow(s,m,now);
 const g=currentGame(s,m),r=role(g,actor.id);
 if(action.type==="declare"){
   if(g.match||has(g.declarations,actor.id))bad("Declaration already locked.");
   if(!verifiedDeclaration)bad("Verified course and handicap snapshot required.");
   const c=E.course(verifiedDeclaration.course),index=verifiedDeclaration.index;
   E.handicap(index,c,s.allowance);
   g.declarations[actor.id]={course:c,index,courseId:verifiedDeclaration.courseId,teeId:verifiedDeclaration.teeId,declaredAt:now};
   if(g.ids.every(id=>has(g.declarations,id))){
     const a=g.declarations[g.ids[0]],b=g.declarations[g.ids[1]];
     g.match=E.makeMatch(a.course,b.course,a.index,b.index,s.allowance);
   }
 }else if(action.type==="post"){
   if(r!=="A"||!g.declarations[actor.id]||g.first)bad("Only the first golfer may post once their course is locked.");
   if(!Array.isArray(action.scores)||action.scores.length!==18)bad("Provide exactly 18 actual hole scores.");
   g.first=Object.fromEntries(g.declarations[actor.id].course.holes.map((h,i)=>[h.number,cleanScore(action.scores[i],h)]));
   g.firstAt=now;
 }else if(action.type==="reveal"||action.type==="score"){
   if(r!=="B"||!g.first||!g.match)bad("The chase requires both locked courses and a posted first round.");
   const n=nextHole(g);if(n>18||action.hole!==n)bad("Only the current hole can be submitted or revealed.");
   const {p}=firstAt(g,n);
   if(action.type==="reveal"){
     if(!["tee","approach"].includes(action.stage))bad("Invalid reveal stage.");
     const st=action.stage==="tee"?1:2;
     if((g.reveals[n]||0)>=st)bad("Stage already revealed.");
     g.reveals[n]=st;
   }else{
     g.second[n]=cleanScore(action.score,p.b);g.reveals[n]=3;
     if(n===18){
       const rr=result(g);if(!rr.closed)bad("Match did not finish.");
       const winner=rr.closed.winner==="A"?g.ids[0]:rr.closed.winner==="B"?g.ids[1]:null;
       g.outcome={...rr.closed,winner,results:rr.results};
       g.finishedAt=now;g.matchId=m.id;
       s.rounds=E.recordGame(s.rounds,m.id,winner,s.bestOf);
       s.archive.push(g);s.events.unshift({kind:"match_finished",matchId:m.id,number:g.number,winner,margin:rr.closed.margin,remaining:rr.closed.remaining,date:now});
       delete s.sessions[m.id];return s;
     }
   }
 }else bad("Unknown action.");
 s.sessions[m.id]=g;
 return s;
}
export {createSeason,project,transition};
