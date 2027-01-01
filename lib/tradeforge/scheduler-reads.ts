import {createSupabaseAdminClient} from "@/lib/supabase/admin";
import {executeFinanceTool} from "@/lib/finance/service";
import {formatDate} from "@/lib/utils";
import {londonDay,type BriefingRecipe,type WorkEvidence} from "./proactive-rules";
const BUSINESS_ID="6f9a6dca-a747-4a20-ab87-111808577cc7";
const job=(value:unknown)=>typeof value==="string"&&/^WR-J-[A-Z0-9-]{1,40}$/.test(value)?value:null;
const quote=(value:unknown)=>typeof value==="string"&&/^WR-Q-[A-Z0-9-]{1,40}$/.test(value)?value:null;
const issueDate=(value:unknown)=>typeof value==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(value)?value:null;
export async function readScheduledRecipe(recipe:BriefingRecipe,now=new Date()):Promise<WorkEvidence>{
 const supabase=createSupabaseAdminClient(),retrievedAt=now.toISOString(),asOf=londonDay(now);
 if(recipe==="finance"){
  // Fixed, read-only native finance tool. Strip all PII and exclude unissued/void invoices.
  const result=await executeFinanceTool("get_invoices",{overdue_only:true,unpaid_only:true,limit:30},{pathname:"/api/tradeforge/daily-briefing",businessId:BUSINESS_ID});
  const data=result.data as {invoices?:unknown[]}|undefined;
  if(!result.ok||!Array.isArray(data?.invoices)||data.invoices.length>30)throw Error("Invalid finance read");
  const rows=data.invoices.flatMap(x=>{
   const r=x as Record<string,unknown>;if(!r||!["Sent","Part Paid","Overdue"].includes(String(r.status)))return [];
   const ref=typeof r.invoice_number==="string"&&/^WR-(?:INV|I)-[A-Z0-9-]{1,40}$/.test(r.invoice_number)?r.invoice_number:null,due=issueDate(r.due_date),balance=typeof r.amount_outstanding==="number"&&Number.isFinite(r.amount_outstanding)?Math.round(r.amount_outstanding*100):null;
   if(!ref||!due||due>=asOf||balance===null||balance<=0||!Number.isSafeInteger(balance)||r.currency!=="GBP")return [];
   return [{invoice:ref,job:job(r.job_ref),status:String(r.status),due,balancePence:balance}];
  });return {tool:"get_invoices",retrievedAt,rows};
 }
 if(recipe==="followups"){
  const cutoff=new Date(now);cutoff.setDate(now.getDate()-7);
  const [jobs,quotes]=await Promise.all([
   supabase.from("jobs").select("job_ref,follow_up_date").eq("business_id",BUSINESS_ID).lt("follow_up_date",retrievedAt).limit(100),
   supabase.from("quotes").select("quote_ref,sent_at").eq("business_id",BUSINESS_ID).eq("status","Sent").lt("sent_at",cutoff.toISOString()).limit(100)
  ]);
  if(jobs.error||quotes.error)throw Error("Follow-up read failed");
  const rows=[...(jobs.data??[]).flatMap(r=>job(r.job_ref)?[{type:"job_follow_up",reference:job(r.job_ref),due:formatDate(r.follow_up_date)}]:[]),...(quotes.data??[]).flatMap(r=>quote(r.quote_ref)?[{type:"quote_follow_up",reference:quote(r.quote_ref),due:formatDate(r.sent_at)}]:[])].slice(0,100);
  return {tool:"get_overdue_items",retrievedAt,rows};
 }
 if(recipe==="quotes"){
  const q=await supabase.from("quotes").select("quote_ref,job_id,status").eq("business_id",BUSINESS_ID).eq("status","Sent").order("created_at",{ascending:false}).limit(30);
  if(q.error)throw Error("Quote read failed");const ids=(q.data??[]).map(r=>r.job_id).filter(Boolean);
  const jobs=ids.length?await supabase.from("jobs").select("id,job_ref").eq("business_id",BUSINESS_ID).in("id",ids):{data:[],error:null};if(jobs.error)throw Error("Job read failed");
  const refs=new Map((jobs.data??[]).map(r=>[r.id,job(r.job_ref)]));
  const rows=(q.data??[]).flatMap(r=>quote(r.quote_ref)?[{quote:quote(r.quote_ref),status:String(r.status),job:refs.get(r.job_id)??null}]:[]);return {tool:"get_quotes",retrievedAt,rows};
 }
 const jobs=await supabase.from("jobs").select("job_ref,status,follow_up_date").eq("business_id",BUSINESS_ID).eq("status","In Progress").order("updated_at",{ascending:false}).limit(30);
 if(jobs.error)throw Error("Active job read failed");
 return {tool:"get_jobs",retrievedAt,rows:(jobs.data??[]).flatMap(r=>job(r.job_ref)?[{job:job(r.job_ref),status:String(r.status),followUp:formatDate(r.follow_up_date)}]:[])};
}
