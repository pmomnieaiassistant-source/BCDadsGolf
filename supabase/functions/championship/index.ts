// Honor-system Cup. The owner accepts the existing email-only sign-in; membership checks are not proof of identity.
// Disabled until storage and deployment have been reviewed.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import { createSeason, project, transition } from "./service.mjs";
const env=(k:string)=>Deno.env.get(k)||"";
const db=createClient(env("SUPABASE_URL"),env("SUPABASE_SERVICE_ROLE_KEY"),{auth:{persistSession:false,autoRefreshToken:false}});
const headers={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json","Cache-Control":"no-store"};
const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers});
const uuid=(x:unknown)=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
async function declaration(member:any,action:any){
 if(!uuid(action.courseId)||!uuid(action.teeId))throw Error("Choose a course and tees from the club library.");
 if(member.handicap_index===null||member.handicap_index===undefined)throw Error("Update your handicap index before declaring a round.");
 const {data:c,error}=await db.from("courses").select("id,name,holes(*),tees(*)").eq("id",action.courseId).maybeSingle();
 if(error||!c)throw Error("Course is unavailable.");
 const tee=c.tees.find((t:any)=>t.id===action.teeId);
 if(!tee)throw Error("Tees do not belong to this course.");
 if(c.holes.some((h:any)=>h.alt_par!=null||h.par_alt!=null||h.long_par!=null||!Number.isInteger(h.par)))throw Error("Variable-par layouts require manual review before championship use.");
 const {data:yards,error:ye}=await db.from("hole_yards").select("number,yards").eq("tee_id",tee.id);
 if(ye)throw Error("Could not load tee yardages.");
 const map=new Map((yards||[]).map((y:any)=>[y.number,y.yards]));
 return {courseId:c.id,teeId:tee.id,index:Number(member.handicap_index),course:{name:c.name,tee:tee.name,rating:Number(tee.course_rating),slope:Number(tee.slope),holes:c.holes.map((h:any)=>({number:h.number,par:h.par,si:h.stroke_index,yards:map.get(h.number)??null}))}};
}
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response(null,{headers});
 if(req.method!=="POST")return reply({error:"POST required."},405);
 if(env("PRESS_CHAMPIONSHIP_ENABLED")!=="true"||env("PRESS_CHAMPIONSHIP_HONOR_SYSTEM_ACCEPTED")!=="true")return reply({error:"Championship service is not enabled."},503);
 try{
 const token=req.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
 if(!token)return reply({error:"Sign in first."},401);
 const {data:auth,error:ae}=await db.auth.getUser(token);
 if(ae||!auth.user)return reply({error:"Sign in again."},401);
 const {data:m,error:me}=await db.from("members").select("id,name,is_admin,merged_into,handicap_index").eq("id",auth.user.id).maybeSingle();
 if(me||!m||m.merged_into)return reply({error:"Active club membership required."},403);
 const actor={id:m.id,admin:!!m.is_admin};
 const raw=await req.text();if(raw.length>128000)return reply({error:"Request too large."},413);
 const a=JSON.parse(raw),now=new Date().toISOString();
 if(!a||typeof a!=="object")return reply({error:"Invalid request."},400);
 if(a.type==="list"){
   // Only project the minimal metadata for seasons the caller may access.
   const {data:rows,error}=await db.from("press_championships").select("id,revision,state").order("created_at",{ascending:false}).limit(100);
   if(error)return reply({error:"Could not load championships."},500);
   const seasons=[];
   for(const row of rows||[]){try{const p=project(row.state,actor);seasons.push({id:row.id,revision:row.revision,title:p.title,start:p.start,end:p.deadlines.at(-1),players:p.players.length,champion:p.rounds.at(-1)?.[0]?.winner??null})}catch{/* not a participant */}}
   return reply({seasons});
 }
 if(a.type==="create"){
   if(!actor.admin)return reply({error:"Admin required."},403);
   if(!Array.isArray(a.playerIds)||a.playerIds.length<2||a.playerIds.length>32||new Set(a.playerIds).size!==a.playerIds.length||!a.playerIds.every(uuid))return reply({error:"Select unique active club members."},400);
   const {data:rows,error}=await db.from("members").select("id,name,merged_into").in("id",a.playerIds);
   if(error||!rows||rows.length!==a.playerIds.length||rows.some((p:any)=>p.merged_into))return reply({error:"Invalid participants."},400);
   const players=a.playerIds.map((id:string)=>rows.find((p:any)=>p.id===id));
   const state=createSeason(a,actor,players,now);
   const {data:inserted,error:ie}=await db.from("press_championships").insert({state}).select("id,revision").single();
   if(ie||!inserted)return reply({error:"Could not create championship."},500);
   return reply({id:inserted.id,revision:inserted.revision,season:project(state,actor)},201);
 }
 if(!uuid(a.seasonId))return reply({error:"Invalid championship."},400);
 const {data:row,error:re}=await db.from("press_championships").select("id,revision,state").eq("id",a.seasonId).maybeSingle();
 if(re||!row)return reply({error:"Championship not found."},404);
 // Check access before resolving declarations or returning any state.
 try{project(row.state,actor)}catch{return reply({error:"Not a championship participant."},403)}
 if(a.type==="read")return reply({id:row.id,revision:row.revision,season:project(row.state,actor)});
 if(a.revision!==row.revision)return reply({error:"The championship changed. Refresh and retry."},409);
 const snap=a.type==="declare"?await declaration(m,a):null;
 const next=transition(row.state,a,actor,now,snap);
 // Compare-and-swap prevents concurrent requests from overwriting or advancing twice.
 const {data:updated,error:ue}=await db.from("press_championships").update({state:next,revision:row.revision+1,updated_at:now}).eq("id",row.id).eq("revision",row.revision).select("id,revision").maybeSingle();
 if(ue)return reply({error:"Could not save championship."},500);
 if(!updated)return reply({error:"The championship changed. Refresh and retry."},409);
 return reply({id:row.id,revision:updated.revision,season:project(next,actor)});
 }catch(e){return reply({error:e instanceof Error?e.message.slice(0,180):"Invalid request."},400)}
});
