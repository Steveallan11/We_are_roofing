// Shared, deterministic review rules. Keep identical in Trade Forge and We Are Roofing.
const job=(ref:unknown):string|undefined=>typeof ref==="string"&&/^WR-J-[A-Z0-9-]{1,40}$/.test(ref)?ref:undefined;
const quote=(ref:unknown):string|undefined=>typeof ref==="string"&&/^WR-Q-[A-Z0-9-]{1,40}$/.test(ref)?ref:undefined;
const invoice=(ref:unknown):string|undefined=>typeof ref==="string"&&/^WR-(?:INV|I)-[A-Z0-9-]{1,40}$/.test(ref)?ref:undefined;
const due=(v:unknown)=>typeof v==="string"&&/^(?:\d{4}-\d{2}-\d{2}|\d{1,2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec) \d{4})$/.test(v)?v:null;
export type TaskPayload={kind:"task";title:string;description:string;job_ref?:string};
export type Candidate={key:string;payload:TaskPayload};
export type BriefingRecipe="followups"|"quotes"|"finance"|"jobs";
export type WorkEvidence={tool:string;retrievedAt:string;rows:Record<string,string|number|null>[]};
export function londonDay(now:Date){const parts=new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/London",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(now);return ["year","month","day"].map(t=>parts.find(x=>x.type===t)?.value).join("-");}
export function evidenceCandidates(recipe:BriefingRecipe,evidence:WorkEvidence):Candidate[]{
 const rows=evidence.rows,results:Candidate[]=[];
 const add=(key:string,title:string,description:string,job_ref?:string)=>{
  const payload:TaskPayload={kind:"task",title,description,...(job_ref?{job_ref}:{})};
  if(!results.some(r=>r.key===key))results.push({key,payload});
 };
 if(recipe==="followups"&&evidence.tool==="get_overdue_items")for(const r of rows){
  const j=job(r.reference),q=quote(r.reference),d=due(r.due);
  if(r.type==="job_follow_up"&&j)add("job-followup:"+j,"Review overdue job follow-up "+j,"MCP identified this job follow-up as overdue"+(d?" (recorded date "+d+")":"")+". Check the current job, previous messages and contact history, then prepare a suitable customer response for review.",j);
  if(r.type==="quote_follow_up"&&q)add("quote-followup:"+q,"Review overdue quote "+q,"MCP identified this sent quote for follow-up"+(d?" (recorded date "+d+")":"")+". Check the quote status and prior customer contact, then prepare a follow-up for review.");
 }
 if(recipe==="quotes"&&evidence.tool==="get_quotes")for(const r of rows){
  const q=quote(r.quote);if(q&&r.status==="Sent")add("quote-followup:"+q,"Review sent quote "+q,"The verified quote status is Sent. Review its scope, last contact and whether a follow-up is appropriate. Do not assume this quote is overdue.",job(r.job));
 }
 if(recipe==="finance"&&evidence.tool==="get_invoices")for(const r of [...rows].sort((a,b)=>String(a.due).localeCompare(String(b.due)))){
  const i=invoice(r.invoice),d=due(r.due),p=r.balancePence;
  if(!i||!d||typeof p!=="number"||!Number.isSafeInteger(p)||p<=0||!["Sent","Part Paid","Overdue"].includes(String(r.status)))continue;
  const gbp=new Intl.NumberFormat("en-GB",{style:"currency",currency:"GBP"}).format(p/100);
  add("invoice-followup:"+i,"Reconcile overdue invoice "+i,"Verified issued invoice "+i+" has a recorded outstanding balance of "+gbp+" and due date "+d+". Check recent payments, credits, disputes and CIS treatment before preparing a payment reminder for review. No demand or payment action is authorised.",job(r.job));
 }
 if(recipe==="jobs"&&evidence.tool==="get_jobs")for(const r of rows){
  const j=job(r.job),d=due(r.followUp);
  if(j&&r.status==="In Progress"&&d&&Date.parse(d)<Date.parse(londonDay(new Date(evidence.retrievedAt))))add("job-followup:"+j,"Review active job follow-up "+j,"The active job has a recorded past follow-up date of "+d+". Check progress, site requirements and customer updates; prepare the next action for review. Do not book or promise dates.",j);
 }
 return results;
}
