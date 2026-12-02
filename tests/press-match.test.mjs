import test from "node:test";
import assert from "node:assert/strict";
import E from "../press-match.js";
const sample=(name,pars)=>({name,tee:"Blue",rating:72,slope:125,holes:pars.map((par,i)=>({number:i+1,par,si:i+1,yards:par===3?160+i:par===4?380+i:510+i}))});
const A=sample("A",[3,3,3,3,4,4,4,4,4,4,4,4,4,4,5,5,5,5]),B=sample("B",[5,4,4,3,4,4,4,3,4,4,4,3,4,4,4,3,4,5]);
test("optimizer matches maximum number of same pars; bijective and symmetric",()=>{
 const p=E.pairs(A,B),q=E.pairs(B,A);
 assert.equal(p.length,18);assert.equal(new Set(p.map(x=>x.b.number)).size,18);assert.equal(p.filter(x=>x.a.par===x.b.par).length,16);
 assert.ok(p.every(x=>q.some(y=>y.a.number===x.b.number&&y.b.number===x.a.number)));
 assert.deepEqual(E.pairs(A,A).map(x=>x.b.number),Array.from({length:18},(_,i)=>i+1));
});
test("Hungarian optimizer finds global optimum",()=>assert.deepEqual(E.assignment([[4,1,3],[2,0,5],[3,2,2]]),[1,0,2]));
test("stroke allocation conserves all strokes including plus handicaps",()=>{
 for(let h=-40;h<=80;h++)assert.equal(Array.from({length:18},(_,i)=>E.strokes(h,i+1)).reduce((s,v)=>s+v,0),h);
 assert.equal(E.strokes(-1,18),-1);assert.equal(E.strokes(-1,1),0);assert.equal(E.strokes(20,1),2);assert.equal(E.strokes(20,3),1);
});
test("net-to-par compares mixed pars and locks handicaps",()=>{
 const m=E.makeMatch(A,B,10.2,14.5),p=m.pairs.find(x=>x.a.par!==x.b.par);
 assert.equal(E.holeResult(p,p.a.par+p.strokesA,p.b.par+p.strokesB).winner,null);
 assert.equal(E.holeResult(p,p.a.par+p.strokesA,p.b.par+p.strokesB+1).winner,"A");
});
test("match closes at earliest clinch, preserves ties and handles incomplete holes",()=>{
 const m=E.makeMatch(A,B,0,0),as={},bs={};for(const p of m.pairs){as[p.a.number]=p.a.par+p.strokesA;bs[p.b.number]=p.b.par+p.strokesB+1}
 assert.equal(E.matchResult(m,as,bs).closed.played,10);assert.equal(E.matchResult(m,as,{}).closed,null);
 for(const p of m.pairs)bs[p.b.number]=p.b.par+p.strokesB;
 assert.equal(E.matchResult(m,as,bs).closed.winner,null);
});
test("seeding, byes, replay ties, series and advancement",()=>{
 let br=E.bracket(Array.from({length:6},(_,i)=>({id:"P"+(i+1)})));
 assert.equal(br[0].filter(x=>x.status==="bye").length,2);
 let m=br[0].find(x=>x.status==="ready");
 br=E.recordGame(br,m.id,null,3);
 br=E.recordGame(br,m.id,m.a,3);assert.equal(br.flat().find(x=>x.id===m.id).status,"ready");
 br=E.recordGame(br,m.id,m.a,3);assert.equal(br.flat().find(x=>x.id===m.id).winner,m.a);
 assert.throws(()=>E.recordGame(br,m.id,m.a,3));
});
test("partial stats are unknown, stage reveal omits future stats",()=>{
 assert.equal(E.normalizeStats({}).putts,null);assert.equal(E.normalizeStats({putts:0}).putts,0);
 assert.deepEqual(E.reveal({fairway:"hit",sand:1,putts:2},"tee"),{fairway:"hit"});
 assert.ok(!("sand" in E.reveal({sand:1},"approach")));
 assert.equal(E.reveal({sand:1,sandStage:"approach"},"approach").sand,1);
 assert.throws(()=>E.normalizeStats({putts:-1}));
});
test("invalid courses cannot be paired",()=>{
 assert.throws(()=>E.course({...A,holes:A.holes.slice(0,17)}));
 assert.throws(()=>E.course({...A,holes:A.holes.map(h=>({...h,si:1}))}));
});
