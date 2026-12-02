import test from "node:test";
import assert from "node:assert/strict";
import C from "../press-coach.js";
const r=(id,hole,extra={})=>({id,round_id:"R",created_at:"2027-05-01T00:00:00Z",round:{course_id:"C",played_on:"2027-05-01",course:{name:"Links"}},result:{facts:[{hole,tee_result:"right",putts:3,gir:false,shots:[{club:"driver",actual_yards:220,finish:"rough"}],...extra}]}});
test("overlapping notes do not duplicate shots or stats",()=>{
 const rows=Array.from({length:6},(_,i)=>r("N"+i,i+1));rows.push({...rows[0],id:"later",created_at:"2027-05-02T00:00:00Z"});
 const a=C.analyze(rows);
 assert.equal(a.notes,7);assert.equal(a.holes,6);assert.equal(a.clubs[0].n,6);assert.equal(a.tee.right,6);
 assert.equal(a.putts.value,3);assert.equal(C.observations(a).length,2);
});
test("course filtering and missing stats",()=>{
 const a=C.analyze([r("N",1,{putts:0})]);
 assert.equal(a.putts.value,0);assert.equal(a.penalties.value,null);
 assert.equal(C.analyze([r("N",1)],"OTHER").holes,0);
});
test("avoid practice conclusions on small samples",()=>{
 assert.deepEqual(C.observations(C.analyze([r("N",1)])),[]);
});
