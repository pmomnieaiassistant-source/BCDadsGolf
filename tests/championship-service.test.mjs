import test from "node:test";
import assert from "node:assert/strict";
import {createSeason,project,transition} from "../supabase/functions/championship/service.mjs";

const actor=id=>({id,admin:id==="admin"});
const now="2027-04-15T12:00:00Z";
const players=["A","B","C","D"].map(id=>({id,name:id}));
const course={name:"Test links",tee:"Blue",rating:72,slope:113,holes:Array.from({length:18},(_,i)=>({number:i+1,par:4,si:i+1,yards:400}))};
const declaration={course,index:0,courseId:"c",teeId:"t"};
function fixture(){
 let s=createSeason({title:"Test Cup",bestOf:1,allowance:100,start:"2027-04-01T00:00:00Z",deadlines:["2027-07-01T00:00:00Z","2027-10-31T23:59:59Z"]},actor("admin"),players,now);
 const m=s.rounds[0][0],a=actor(m.a),b=actor(m.b),third=actor(players.find(p=>p.id!==m.a&&p.id!==m.b).id);
 const apply=(x,w,d=null)=>{s=transition(s,{matchId:m.id,...x},w,now,d);return s};
 const scores=Array.from({length:18},()=>({score:5,putts:2,fairway:"hit",gir:false,sand:1,sandStage:"approach",shots:[{stage:"tee",club:"driver",finish:"fairway",result:"PRIVATE"},{stage:"approach",club:"7 iron",finish:"bunker"},{stage:"putting",club:"putter",finish:"holed"}]}));
 const ready=()=>{apply({type:"declare"},a,declaration);apply({type:"declare"},b,declaration);apply({type:"post",scores},a)};
 return {a,b,third,id:m.id,apply,scores,ready,get:()=>s};
}
test("membership, role, declaration and timing enforced",()=>{
 const f=fixture();
 assert.throws(()=>project(f.get(),actor("unknown")));
 assert.throws(()=>f.apply({type:"declare"},f.third,declaration));
 assert.throws(()=>transition(f.get(),{type:"declare",matchId:f.id},f.a,"2027-03-01T00:00:00Z",declaration));
 f.apply({type:"declare"},f.a,declaration);
 f.apply({type:"post",scores:f.scores},f.a);
 assert.equal(project(f.get(),f.b).sessions[f.id].opponentReveals,undefined);
 assert.throws(()=>f.apply({type:"reveal",hole:1,stage:"tee"},f.b));
 f.apply({type:"declare"},f.b,declaration);
 assert.deepEqual(project(f.get(),f.b).sessions[f.id].opponentReveals,{});
 assert.throws(()=>f.apply({type:"post",scores:f.scores},f.b));
 assert.throws(()=>f.apply({type:"declare"},f.a,declaration));
});
test("opponent scorecard stays sealed; typed shot facts reveal by stage",()=>{
 const f=fixture();f.ready();
 let v=project(f.get(),f.b).sessions[f.id];
 assert.deepEqual(v.opponentReveals,{});
 assert.equal(v.myScores[1],undefined);
 assert.equal(project(f.get(),f.third).sessions[f.id].myScores,undefined);
 assert.equal(project(f.get(),actor("admin")).sessions[f.id].match,undefined);
 assert.throws(()=>f.apply({type:"reveal",hole:2,stage:"tee"},f.b));
 f.apply({type:"reveal",hole:1,stage:"tee"},f.b);
 v=project(f.get(),f.b).sessions[f.id].opponentReveals[1];
 assert.equal(v.fairway,"hit");assert.equal(v.score,undefined);assert.equal(v.putts,undefined);
 assert.equal(v.shots.length,1);assert.equal(v.shots[0].result,undefined);
 f.apply({type:"reveal",hole:1,stage:"approach"},f.b);
 v=project(f.get(),f.b).sessions[f.id].opponentReveals[1];
 assert.equal(v.shots.length,2);assert.equal(v.score,undefined);
 f.apply({type:"score",hole:1,score:{score:4}},f.b);
 v=project(f.get(),f.b).sessions[f.id].opponentReveals[1];
 assert.equal(v.score,5);assert.equal(v.shots.length,3);
 assert.throws(()=>f.apply({type:"score",hole:1,score:{score:3}},f.b));
});
test("complete game advances bracket and participant archive is unlocked",()=>{
 const f=fixture();f.ready();
 for(let i=1;i<=18;i++)f.apply({type:"score",hole:i,score:{score:4}},f.b);
 const s=f.get();assert.equal(s.archive.length,1);assert.equal(s.rounds[0][0].winner,f.b.id);
 assert.equal(s.archive[0].outcome.played,10);
 assert.equal(project(s,f.third).archive[0].first,undefined);
 assert.equal(project(s,f.a).archive[0].first[1].score,5);
 assert.throws(()=>f.apply({type:"score",hole:18,score:{score:3}},f.b));
});

test("admin extensions and forfeits are explicit, audited, and do not fabricate games",()=>{
 const f=fixture();f.ready();
 const extend={type:"extend_stage",stage:0,deadline:"2027-07-10T00:00:00Z"};
 assert.throws(()=>transition(f.get(),extend,f.a,now));
 const extended=transition(f.get(),extend,actor("admin"),now);
 assert.equal(extended.deadlines[0],extend.deadline);
 assert.equal(extended.events[0].kind,"stage_extended");
 const action={type:"forfeit",matchId:f.id,winner:f.a.id};
 assert.throws(()=>transition(extended,action,actor("admin"),now));
 assert.throws(()=>transition(extended,action,f.a,"2027-07-11T00:00:00Z"));
 const decided=transition(extended,action,actor("admin"),"2027-07-11T00:00:00Z");
 assert.equal(decided.rounds[0][0].resolution,"forfeit");
 assert.equal(decided.rounds[0][0].winner,f.a.id);
 assert.equal(decided.rounds[0][0].games.length,0);
 assert.equal(decided.voidedSessions.length,1);
 assert.equal(project(decided,f.b).voidedSessions,undefined);
 assert.equal(decided.events[0].kind,"series_forfeit");
});
