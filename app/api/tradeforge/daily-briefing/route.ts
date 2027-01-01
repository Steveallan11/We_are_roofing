import {cronAuthorized,schedulerConnection,sqlFor,runScheduledBriefing} from "@/lib/tradeforge/scheduler";
import {readScheduledRecipe} from "@/lib/tradeforge/scheduler-reads";
export const dynamic="force-dynamic";
export const maxDuration=120;
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store","X-Robots-Tag":"noindex","X-Content-Type-Options":"nosniff"}});
export async function GET(request:Request){
 if(!cronAuthorized(request,process.env.CRON_SECRET))return json({ok:false,error:"Unauthorized"},401);
 if(process.env.VERCEL_ENV!=="production")return json({ok:false,error:"Scheduler disabled outside production"},503);
 const connection=schedulerConnection(process.env.TRADEFORGE_SCHEDULER_DATABASE_URL);if(!connection)return json({ok:false,error:"Scheduler storage not configured"},503);
 try{const result=await runScheduledBriefing(sqlFor(connection),readScheduledRecipe);return json({ok:result.failed===0,...result},result.failed?502:200);}
 catch{console.error("Trade Forge daily briefing could not complete");return json({ok:false,error:"Daily briefing unavailable"},502);}
}
