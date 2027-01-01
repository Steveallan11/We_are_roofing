import {timingSafeEqual} from "node:crypto";
import {z} from "zod";
import {evidenceCandidates,type BriefingRecipe,type WorkEvidence} from "./proactive-rules";
export const recipeSchema=z.enum(["followups","quotes","finance","jobs"]);
const claimSchema=z.object({claim:z.string().uuid(),recipe:recipeSchema});
export function cronAuthorized(request:Request,secret:string|undefined){
 if(!secret||secret.length<16)return false;
 const expected=Buffer.from("Bearer "+secret),actual=Buffer.from(request.headers.get("authorization")??"");
 return expected.length===actual.length&&timingSafeEqual(expected,actual);
}
export function schedulerConnection(value:string|undefined){
 if(!value)return null;
 try{const u=new URL(value);return u.protocol==="postgresql:"&&u.username==="tf_scheduler_v1"&&u.hostname.endsWith(".neon.tech")&&u.pathname==="/tradeforge"&&u.password&&u.searchParams.get("sslmode")==="require"?{url:value,host:u.hostname}:null;}catch{return null;}
}
type Sql=(sql:string,params:string[])=>Promise<Record<string,unknown>[]>;
export function sqlFor(connection:{url:string;host:string},fetchImpl:typeof fetch=fetch):Sql{
 return async(query,params)=>{
  const r=await fetchImpl("https://"+connection.host+"/sql",{method:"POST",headers:{"Content-Type":"application/json","Neon-Connection-String":connection.url,"Neon-Raw-Text-Output":"true"},body:JSON.stringify({query,params}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(12000)});
  if(!r.ok)throw Error("Scheduler database unavailable");
  const data=await r.json();if(!Array.isArray(data.rows)||data.rows.length>100)throw Error("Invalid scheduler database response");return data.rows;
 };
}
export async function runScheduledBriefing(sql:Sql,read:(recipe:BriefingRecipe)=>Promise<WorkEvidence>){
 const claims=claimSchema.array().max(40).parse(await sql("SELECT claim,recipe FROM tradeforge_scheduler.claim_daily()",[]));
 // Read each role at most once even if more than one opted-in pilot account is present.
 const reads=new Map<BriefingRecipe,Promise<WorkEvidence>>();
 let finished=0,failed=0,queued=0;
 await Promise.all(claims.map(async c=>{
  if(!reads.has(c.recipe))reads.set(c.recipe,read(c.recipe));
  let ok=true,candidates:ReturnType<typeof evidenceCandidates>=[];
  try{candidates=evidenceCandidates(c.recipe,await reads.get(c.recipe)!).slice(0,100);}catch{ok=false;}
  try{
   const result=await sql("SELECT found,queued,finished FROM tradeforge_scheduler.finish_daily($1::uuid,$2,$3::jsonb,$4::boolean)",[c.claim,c.recipe,JSON.stringify(candidates),String(ok)]);
   const r=result[0];if(!r||!(r.finished===true||r.finished==="t"||r.finished==="true")){failed++;return;}
   if(!ok){failed++;return;}finished++;queued+=Number(r.queued)||0;
  }catch{failed++;}
 }));
 return {claimed:claims.length,finished,failed,queued};
}
