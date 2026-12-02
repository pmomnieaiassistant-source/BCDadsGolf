/* The Press cross-course championship engine. Custom recreational format, not an official WHS match-play rule. */
const PressMatch = (function pressEngine(){
  "use strict";
  const VERSION="press-match-v1";
  const fail=m=>{throw new Error(m)};
  const finite=(v)=>typeof v==="number"&&Number.isFinite(v);
  const integer=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max;
  const round=v=>Math.floor(v+.5);
  function course(c){
    if(!c||!Array.isArray(c.holes)||c.holes.length!==18)fail("An 18-hole scorecard is required.");
    if(!finite(c.rating)||c.rating<55||c.rating>80||!finite(c.slope)||c.slope<55||c.slope>155)fail("Valid course rating and slope required.");
    const holes=c.holes.map(h=>({number:h.number,par:h.par,si:h.si,yards:finite(h.yards)&&h.yards>0?h.yards:null})).sort((a,b)=>a.number-b.number);
    if(holes.some((h,i)=>h.number!==i+1||!integer(h.par,3,6)||!integer(h.si,1,18))||new Set(holes.map(h=>h.si)).size!==18)fail("Each hole number and stroke index must occur once; pars must be 3–6.");
    const par=holes.reduce((s,h)=>s+h.par,0);
    if(par<60||par>74)fail("Course par must be between 60 and 74.");
    return {name:String(c.name||"Course"),tee:String(c.tee||""),rating:c.rating,slope:c.slope,par,holes};
  }
  function signature(c){return JSON.stringify([c.name,c.tee,c.rating,c.slope,c.holes.map(h=>[h.number,h.par,h.si,h.yards])])}
  function handicap(index,c,allowance=100){
    if(!finite(index)||index< -10||index>54||!finite(allowance)||allowance<0||allowance>100)fail("Invalid handicap or allowance.");
    return round((index*c.slope/113+c.rating-c.par)*allowance/100);
  }
  function strokes(hcp,si){
    if(!Number.isInteger(hcp)||!integer(si,1,18))fail("Invalid handicap or stroke index.");
    if(hcp>=0)return Math.floor(hcp/18)+(si<=hcp%18?1:0);
    const n=-hcp, deduction=Math.floor(n/18)+(si>18-n%18?1:0);return deduction===0?0:-deduction;
  }
  // Hungarian minimum cost assignment, O(n^3). Ascending indices give deterministic ties.
  function assignment(matrix){
    const n=matrix.length,u=Array(n+1).fill(0),v=Array(n+1).fill(0),p=Array(n+1).fill(0),way=Array(n+1).fill(0);
    for(let i=1;i<=n;i++){p[0]=i;let j0=0,min=Array(n+1).fill(Infinity),used=Array(n+1).fill(false);
      do{used[j0]=true;const i0=p[j0];let delta=Infinity,j1=0;
        for(let j=1;j<=n;j++)if(!used[j]){const cur=matrix[i0-1][j-1]-u[i0]-v[j];if(cur<min[j]){min[j]=cur;way[j]=j0}if(min[j]<delta){delta=min[j];j1=j}}
        for(let j=0;j<=n;j++)if(used[j]){u[p[j]]+=delta;v[j]-=delta}else min[j]-=delta;
        j0=j1;
      }while(p[j0]!==0);
      do{const j1=way[j0];p[j0]=p[j1];j0=j1}while(j0);
    }
    const out=Array(n);for(let j=1;j<=n;j++)out[p[j]-1]=j-1;return out;
  }
  function pairs(aRaw,bRaw){
    const A=course(aRaw),B=course(bRaw),sa=signature(A),sb=signature(B),reverse=sa>sb;
    const a=reverse?B:A,b=reverse?A:B;
    const mean=(c,p)=>{const ys=c.holes.filter(h=>h.par===p&&h.yards!==null);return ys.length?ys.reduce((s,h)=>s+h.yards,0)/ys.length:null};
    const cost=(x,y)=>{
      const mx=mean(a,x.par),my=mean(b,y.par);
      let yard=0;
      if(x.yards!==null&&y.yards!==null)yard=x.par===y.par&&mx&&my?Math.min(1000,round(Math.abs(x.yards/mx-y.yards/my)*1000)):Math.min(1000,Math.abs(x.yards-y.yards));
      // Lexicographic: first maximize equal par, then minimize par gap, SI difference, and length.
      return (x.par!==y.par?1000000000:0)+Math.abs(x.par-y.par)*10000000+Math.abs(x.si-y.si)*20000+yard;
    };
    const map=sa===sb?a.holes.map((_,i)=>i):assignment(a.holes.map(x=>b.holes.map(y=>cost(x,y))));
    return map.map((j,i)=>reverse?{a:b.holes[j],b:a.holes[i]}:{a:a.holes[i],b:b.holes[j]}).sort((x,y)=>x.a.number-y.a.number);
  }
  function makeMatch(a,b,ia,ib,allowance=100){
    a=course(a);b=course(b);
    const ha=handicap(ia,a,allowance),hb=handicap(ib,b,allowance);
    return {version:VERSION,method:"independent",allowance,courseA:a,courseB:b,indexA:ia,indexB:ib,hcpA:ha,hcpB:hb,pairs:pairs(a,b).map(p=>({...p,strokesA:strokes(ha,p.a.si),strokesB:strokes(hb,p.b.si)}))};
  }
  function score(v){if(!integer(v,1,99))fail("Gross score must be 1–99.");return v}
  function holeResult(pair,a,b){const na=score(a)-pair.a.par-pair.strokesA,nb=score(b)-pair.b.par-pair.strokesB;return {netA:na,netB:nb,winner:na<nb?"A":na>nb?"B":null}}
  function matchResult(match,scoresA,scoresB,order="B"){
    if(!["A","B"].includes(order))fail("Invalid playing order.");
    let lead=0,played=0,closed=null;const results=[];
    const ordered=[...match.pairs].sort((x,y)=>x[order.toLowerCase()].number-y[order.toLowerCase()].number);
    for(const p of ordered){const a=scoresA[p.a.number],b=scoresB[p.b.number];if(a==null||b==null)break;const r=holeResult(p,a,b);played++;lead+=r.winner==="A"?1:r.winner==="B"?-1:0;results.push({...r,holeA:p.a.number,holeB:p.b.number,lead});if(!closed&&(Math.abs(lead)>18-played||played===18)){closed={winner:lead>0?"A":lead<0?"B":null,margin:Math.abs(lead),remaining:18-played,played};break}}
    return {lead,played,closed,results};
  }
  // Replay accepts reviewed, structured golf facts only. No transcript or free-text result.
  function normalizeShots(raw){
    if(raw==null)return [];
    if(!Array.isArray(raw)||raw.length>20)fail("Expected at most 20 reviewed shot facts.");
    return raw.map(x=>{
      if(!x||typeof x!=="object"||!["tee","approach","recovery","putting"].includes(x.stage))fail("Shot stage required.");
      const out={stage:x.stage};
      if(["tee","fairway","rough","bunker","fringe","green","other"].includes(x.lie))out.lie=x.lie;
      if(["fairway","rough","bunker","fringe","green","water","out_of_bounds","holed","other"].includes(x.finish))out.finish=x.finish;
      if(typeof x.club==="string"&&/^(driver|putter|[2-9] iron|[2-9] wood|[2-9] hybrid|pitching wedge|gap wedge|sand wedge|lob wedge|[4-6][0-9] degree wedge)$/i.test(x.club.trim()))out.club=x.club.trim().toLowerCase();
      if(integer(x.target_yards,1,700))out.target_yards=x.target_yards;
      if(integer(x.actual_yards,0,700))out.actual_yards=x.actual_yards;
      return out;
    });
  }
  function shotReveal(shots,stage){
    if(stage==="finish")return shots;
    const stages=stage==="tee"?["tee"]:["tee","approach"];
    return shots.filter(x=>stages.includes(x.stage)&&x.finish!=="holed");
  }
  function normalizeStats(raw={}){
    const get=(k,max)=>raw[k]==null||raw[k]===""?null:integer(raw[k],0,max)?raw[k]:fail("Invalid "+k);
    const fw=raw.fairway==null||raw.fairway===""?null:raw.fairway;
    if(fw!==null&&!["left","hit","right","miss","na"].includes(fw))fail("Invalid fairway.");
    if(raw.gir!=null&&typeof raw.gir!=="boolean")fail("Invalid GIR.");
    if(raw.sandStage!=null&&!["tee","approach","recovery"].includes(raw.sandStage))fail("Invalid bunker stage.");
    const shots=normalizeShots(raw.shots);return {fairway:fw,gir:raw.gir??null,putts:get("putts",99),penalties:get("penalties",99),sand:get("sand",99),sandStage:raw.sandStage??null,...(shots.length?{shots}:{})};
  }
  function reveal(raw,stage){
    const s=normalizeStats(raw),shots=shotReveal(s.shots||[],stage),extra=shots.length?{shots}:{};
    if(stage==="tee")return {fairway:s.fairway,...extra};
    if(stage==="approach")return {fairway:s.fairway,gir:s.gir,...(s.sandStage==="tee"||s.sandStage==="approach"?{sand:s.sand,sandStage:s.sandStage}:{}),...extra};
    if(stage==="finish")return s;
    fail("Invalid reveal stage");
  }
  function seedOrder(size){if(size===1)return [1];let old=seedOrder(size/2);return old.flatMap(s=>[s,size+1-s])}
  function bracket(players){
    if(!Array.isArray(players)||players.length<2||players.length>32||new Set(players.map(p=>p.id)).size!==players.length||players.some(p=>typeof p.id!=="string"||!p.id))fail("Choose 2–32 unique golfers.");
    const size=2**Math.ceil(Math.log2(players.length)),seeds=seedOrder(size),rounds=[];
    for(let r=0;r<Math.log2(size);r++){const n=size/2**(r+1);rounds.push(Array.from({length:n},(_,i)=>({id:`R${r+1}M${i+1}`,round:r+1,a:r===0?players[seeds[i*2]-1]?.id??null:null,b:r===0?players[seeds[i*2+1]-1]?.id??null:null,winner:null,status:r===0?"ready":"waiting",games:[]})))}
    for(const m of rounds[0])if(!m.a||!m.b){m.status="bye";m.winner=m.a||m.b}
    return advance(rounds);
  }
  function advance(rounds){
    const b=JSON.parse(JSON.stringify(rounds));
    for(let r=1;r<b.length;r++)for(let i=0;i<b[r].length;i++){const m=b[r][i],a=b[r-1][i*2],c=b[r-1][i*2+1];if(m.status==="waiting"&&a.winner&&c.winner){m.a=a.winner;m.b=c.winner;m.status="ready"}}
    return b;
  }
  function recordGame(rounds,id,winner,bestOf=1){
    if(![1,3,5].includes(bestOf))fail("Best of must be 1, 3 or 5.");
    const b=JSON.parse(JSON.stringify(rounds)),m=b.flat().find(x=>x.id===id);
    if(!m||m.status!=="ready"||!(winner===null||winner===m.a||winner===m.b))fail("Match is not ready or invalid winner.");
    m.games.push(winner);const need=(bestOf+1)/2;
    if(winner!==null&&m.games.filter(x=>x===winner).length>=need){m.winner=winner;m.status="complete"}
    return advance(b);
  }
  return {VERSION,course,handicap,strokes,assignment,pairs,makeMatch,holeResult,matchResult,normalizeStats,normalizeShots,reveal,bracket,recordGame};
})();
if(typeof module!=="undefined"&&module.exports)module.exports=PressMatch;
if(typeof window!=="undefined")window.PressMatch=PressMatch;
