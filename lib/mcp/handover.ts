import {createHash,createHmac,randomBytes,timingSafeEqual} from "node:crypto";
import type {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {createSupabaseAdminClient} from "@/lib/supabase/admin";
import {ensurePrivateStorageBucket,JOB_DOCUMENTS_BUCKET} from "@/lib/storage";
import {getJobBundle} from "@/lib/data";
import {persistQuoteArtifacts} from "@/lib/quote-engine";
import {QUICK_QUOTE_MODEL,quickQuoteIssue} from "@/lib/quotes/quickQuote";
import {createQuotePublicToken} from "@/lib/public-quote";
import {createJobEmailDraft,sendCommunicationDraft} from "@/lib/comms/communicationDrafts";
import {getEmailSenderConfig} from "@/lib/email/sendEmail";
import type {QuoteRecord} from "@/lib/types";
import {handoverSchema,quoteTotals,isPilotVideo,reportPath,videoPath,type HandoverRequest} from "./handover-contract";
import {buildHandoverPdf} from "./handover-pdf";
type Context={businessId:string;userId:string};
type Db=ReturnType<typeof createSupabaseAdminClient>;
const ORIGIN="https://we-are-roofing-roofiq.vercel.app";
const early=["New Lead","Survey Needed","Survey Complete","Ready For AI Quote","Quote Drafted","Ready To Send"];
const MAX_VIDEO=25*1024*1024;
const MAX_PDF=8*1024*1024;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function fail(message:string):never{throw new Error(message);}
function signer(payload:unknown){const secret=process.env.SUPABASE_SERVICE_ROLE_KEY;if(!secret)fail("Review signing is not configured.");const key=createHmac("sha256",secret).update("tradeforge-handover/v1").digest();return createHmac("sha256",key).update(JSON.stringify(payload)).digest("hex");}
function equal(a:string,b:string){return a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));}
async function scopedJob(db:Db,ctx:Context,ref:string){
 const {data,error}=await db.from("jobs").select("id,job_ref,job_title,property_address,status,business_id,customer_id,customers(full_name,email,contact_person_email)").eq("business_id",ctx.businessId).eq("job_ref",ref).maybeSingle();
 if(error||!data)fail("Job not found in this workspace.");
 const customer=Array.isArray(data.customers)?data.customers[0]:data.customers;
 const {data:business,error:bizError}=await db.from("businesses").select("business_name,vat_registered,vat_rate,default_terms,default_exclusions,guarantee_text").eq("id",ctx.businessId).maybeSingle();
 if(bizError||!business)fail("Business not found.");
 return {job:data,customerName:String(customer?.full_name||""),email:String(customer?.email||customer?.contact_person_email||""),business:String(business.business_name||""),vatRegistered:!!business.vat_registered,vatRate:Number(business.vat_rate),defaults:{terms:String(business.default_terms||""),exclusions:String(business.default_exclusions||""),guarantee:String(business.guarantee_text||"")}};
}
type Job=Awaited<ReturnType<typeof scopedJob>>;
async function quoteById(db:Db,ctx:Context,job:Job,id:string){const {data,error}=await db.from("quotes").select("*").eq("business_id",ctx.businessId).eq("job_id",job.job.id).eq("id",id).maybeSingle();if(error||!data)fail("Quote not found on this job.");return data as QuoteRecord;}
async function scopedDoc(db:Db,job:Job,id:string){const {data,error}=await db.from("job_documents").select("id,job_id,quote_id,document_type,display_name,storage_bucket,storage_path,mime_type,file_size").eq("job_id",job.job.id).eq("id",id).maybeSingle();if(error||!data||data.storage_bucket!==JOB_DOCUMENTS_BUCKET||!data.storage_path)fail("Stored document not found on this job.");return data;}
function quoteSummary(q:QuoteRecord){return {id:q.id,quote_ref:q.quote_ref,status:q.status,subtotal:q.subtotal,vat_amount:q.vat_amount,total:q.total,updated_at:q.updated_at,scope:q.scope_of_works??null,lines:(q.cost_breakdown??[]).map(l=>({item:l.item,quantity:l.quantity??null,unit:l.unit??null,unit_rate:l.unit_rate??null,cost:l.cost,vat:l.vat_applicable}))};}
async function privateBucket(db:Db){const result=await ensurePrivateStorageBucket(db,JOB_DOCUMENTS_BUCKET);if(!result.ok)fail("Private job-document storage is unavailable.");}
async function quotePdf(db:Db,job:Job,q:QuoteRecord){
 const {data,error}=await db.from("job_documents").select("id").eq("job_id",job.job.id).eq("quote_id",q.id).eq("document_type","quote_pdf").eq("storage_bucket",JOB_DOCUMENTS_BUCKET).not("storage_path","is",null).limit(1).maybeSingle();
 if(error||!data)fail("Quote PDF is not stored. Approve the quote and generate its PDF first.");return scopedDoc(db,job,data.id);
}
function reportDoc(doc:Awaited<ReturnType<typeof scopedDoc>>,job:Job){if(doc.document_type!=="site_document"||doc.mime_type!=="application/pdf"||doc.storage_path!==reportPath(job.job.id,doc.id))fail("Select a reviewed report saved by this handover.");}
function videoDoc(doc:Awaited<ReturnType<typeof scopedDoc>>,job:Job){if(!["video/mp4","video/webm"].includes(doc.mime_type)||!isPilotVideo(doc.storage_path,job.job.id,doc.id))fail("Select a verified video from this job.");}
async function loadReview(db:Db,ctx:Context,job:Job,q:QuoteRecord,draftId:string){
 const {data:d,error}=await db.from("communication_drafts").select("*").eq("id",draftId).eq("business_id",ctx.businessId).eq("job_id",job.job.id).eq("created_by","tradeforge-handover").eq("channel","email").eq("status","draft").maybeSingle();if(error||!d||!job.email||d.customer_id!==job.job.customer_id)fail("The reviewed email draft is unavailable or changed.");
 if(Date.now()-Date.parse(d.created_at)>24*3600_000)fail("The email review expired; prepare a new draft.");
 const ids=(d.job_document_ids??[]) as string[];if(ids.length!==2||d.literature_ids?.length)fail("Unexpected draft attachments.");
 const docs=await Promise.all(ids.map(id=>scopedDoc(db,job,id)));const quote=docs.find(doc=>doc.quote_id===q.id&&doc.document_type==="quote_pdf"&&doc.mime_type==="application/pdf");const report=docs.find(doc=>doc.id!==quote?.id);if(!quote||!report)fail("The reviewed quote and report must both be attached.");reportDoc(report,job);
 if(q.status!=="Approved"||!q.public_token||!d.body.includes(ORIGIN+"/quote/"+q.id+"?token="+encodeURIComponent(q.public_token)))fail("The approved quote has changed.");
 const tokens=[...d.body.matchAll(/https:\/\/we-are-roofing-roofiq\.vercel\.app\/api\/tradeforge\/video\/([a-f0-9]{64})/g)].map(m=>m[1]);if(!tokens.length||tokens.length>8)fail("Video references are missing.");
 const shares=await db.from("job_document_shares").select("share_token,document_id,expires_at").eq("job_id",job.job.id).eq("is_active",true).in("share_token",tokens);
 const shareRows=shares.data??[];
 if(shares.error||shareRows.length!==tokens.length||shareRows.some(s=>!s.expires_at||!Number.isFinite(Date.parse(s.expires_at))||Date.parse(s.expires_at)<=Date.now()))fail("A reviewed video link is no longer available.");
 for(const share of shareRows){const video=await scopedDoc(db,job,share.document_id);videoDoc(video,job);}
 const sender=getEmailSenderConfig(job.email);
 const review={draft_id:d.id,to:job.email,from:sender.from,reply_to:sender.replyTo,bcc:sender.bcc??null,subject:d.subject??"",body:d.body,attachments:docs.map(doc=>doc.display_name).sort()};
 const reviewHash=signer({business:ctx.businessId,job:job.job.id,quote:q.id,quote_updated:q.updated_at,review,docs:docs.map(doc=>({id:doc.id,path:doc.storage_path,size:doc.file_size})).sort((a,b)=>a.id.localeCompare(b.id)),created:d.created_at});
 return {...review,review_hash:reviewHash};
}
export async function runHandover(request:HandoverRequest,ctx:Context,db:Db=createSupabaseAdminClient()){
 // This workflow requires an authenticated named owner, not a legacy static bearer.
 if(!uuid.test(ctx.userId))fail("Connect using your roofing owner account.");
 const job=await scopedJob(db,ctx,request.job_ref);
 if(request.action==="load"){
  const [quotes,docs]=await Promise.all([db.from("quotes").select("*").eq("business_id",ctx.businessId).eq("job_id",job.job.id).order("version_number",{ascending:false}).limit(5),db.from("job_documents").select("id,display_name,document_type,mime_type,storage_bucket,storage_path,file_size").eq("job_id",job.job.id).order("created_at",{ascending:false}).limit(50)]);
  if(quotes.error||docs.error)fail("Could not load the job pack.");
  return {job_ref:job.job.job_ref,title:String(job.job.job_title??""),property:String(job.job.property_address??""),customer:job.customerName,email:job.email,business:job.business,vat_registered:job.vatRegistered,vat_rate:job.vatRate,defaults:job.defaults,status:String(job.job.status??""),quote_editor:ORIGIN+"/jobs/"+job.job.id+"/quote",quotes:(quotes.data??[]).map(q=>quoteSummary(q as QuoteRecord)),reports:(docs.data??[]).filter(d=>d.storage_bucket===JOB_DOCUMENTS_BUCKET&&d.storage_path===reportPath(job.job.id,d.id)).map(d=>({id:d.id,name:d.display_name})),videos:(docs.data??[]).filter(d=>d.storage_bucket===JOB_DOCUMENTS_BUCKET&&isPilotVideo(d.storage_path??"",job.job.id,d.id)).map(d=>({id:d.id,name:d.display_name}))};
 }
 if(request.action==="save_report"){
  const path=reportPath(job.job.id,request.id);const existing=await db.from("job_documents").select("id,job_id,storage_path,display_name").eq("id",request.id).maybeSingle();
  if(existing.error)fail("Could not verify prior report save.");if(existing.data){if(existing.data.job_id!==job.job.id||existing.data.storage_path!==path)fail("Report reference unavailable.");return {id:existing.data.id,name:existing.data.display_name};}
  await privateBucket(db);const pdf=await buildHandoverPdf(request.report,{business:job.business,customer:job.customerName,property:job.job.property_address,reference:job.job.job_ref});
  if(pdf.length>MAX_PDF)fail("Reduce report evidence size before saving.");
  const uploaded=await db.storage.from(JOB_DOCUMENTS_BUCKET).upload(path,pdf,{contentType:"application/pdf",upsert:false});if(uploaded.error)fail("Report PDF could not be stored. Check native job documents before retrying.");
  const name="Roof inspection report - "+job.job.job_ref+".pdf";
  const {error}=await db.from("job_documents").insert({id:request.id,job_id:job.job.id,document_type:"site_document",display_name:name,storage_bucket:JOB_DOCUMENTS_BUCKET,storage_path:path,public_url:null,source_type:"generated",mime_type:"application/pdf",file_size:pdf.length,content_html:null});
  if(error)fail("Report storage succeeded but document registration failed. Check native job documents before retrying.");return {id:request.id,name};
 }
 if(request.action==="prepare_video"||request.action==="finish_video"){
  const path=videoPath(job.job.id,request.id,request.mime);await privateBucket(db);
  const prior=await db.from("job_documents").select("id,job_id,storage_path,display_name,file_size").eq("id",request.id).maybeSingle();
  if(prior.error)fail("Could not check prior video upload.");
  if(prior.data){if(prior.data.job_id!==job.job.id||prior.data.storage_path!==path||Number(prior.data.file_size)!==request.size)fail("Video reference unavailable.");return {id:request.id,name:prior.data.display_name,complete:true};}
  if(request.action==="prepare_video"){
   const signed=await db.storage.from(JOB_DOCUMENTS_BUCKET).createSignedUploadUrl(path,{upsert:false});if(signed.error||!signed.data)fail("Unable to prepare private video upload.");
   return {id:request.id,upload_url:signed.data.signedUrl,complete:false};
  }
  const info=await db.storage.from(JOB_DOCUMENTS_BUCKET).info(path);
  if(info.error||!info.data||Number(info.data.size)!==request.size||Number(info.data.size)>MAX_VIDEO||info.data.contentType!==request.mime)fail("Uploaded video could not be verified; check the supported format and file size.");
  const name="Survey video "+request.id.slice(0,8)+(request.mime==="video/mp4"?".mp4":".webm");
  const {error}=await db.from("job_documents").insert({id:request.id,job_id:job.job.id,document_type:"site_document",display_name:name,storage_bucket:JOB_DOCUMENTS_BUCKET,storage_path:path,public_url:null,source_type:"uploaded",mime_type:request.mime,file_size:request.size,content_html:null});
  if(error)fail("Video uploaded but registration failed. Check job documents before retrying.");return {id:request.id,name,complete:true};
 }
 if(request.action==="create_quote"){
  if(request.lines.some(l=>l.vat)&&(!job.vatRegistered||![0.2,20].includes(job.vatRate)))fail("The stored VAT configuration is not supported by this editor. Use the native quote workflow.");
  const totals=quoteTotals(request.lines);if(totals.total!==request.expected_total_pence)fail("Quote calculation differs from the reviewed total.");
  const hash=createHash("sha256").update("tradeforge-first-quote:"+job.job.id).digest("hex");const quoteId=hash.slice(0,8)+"-"+hash.slice(8,12)+"-4"+hash.slice(13,16)+"-a"+hash.slice(17,20)+"-"+hash.slice(20,32);
  const prior=await db.from("quotes").select("*").eq("business_id",ctx.businessId).eq("job_id",job.job.id).limit(1).maybeSingle();
  if(prior.error)fail("Could not check existing quotes.");if(prior.data){if(prior.data.id===quoteId)fail("A handover quote already exists. Reload the job to review its saved details.");fail("This job already has a quote. Review it in the native quote editor rather than creating a duplicate.");}
  const lines=request.lines.map((l,i)=>({item:l.item,quantity:l.quantity,unit:l.unit,unit_rate:l.rate_pence/100,cost:totals.net[i]/100,vat_applicable:l.vat,notes:"",pricing_source:"Surveyor confirmed"}));
  const {data,error}=await db.from("quotes").insert({id:quoteId,business_id:ctx.businessId,job_id:job.job.id,quote_ref:"WR-Q-"+randomBytes(8).toString("hex").toUpperCase(),version_number:1,roof_report:request.summary,scope_of_works:request.scope,cost_breakdown:lines,subtotal:totals.subtotal/100,vat_amount:totals.vat/100,total:totals.total/100,guarantee_text:request.guarantee,exclusions:request.exclusions,terms:request.terms,status:"Draft",missing_info:[],pricing_notes:["Surveyor-reviewed prices entered through handover."],model_name:QUICK_QUOTE_MODEL,customer_pricing_mode:"single"}).select("*").single();
  if(error||!data)fail("Quote could not be saved. Check the existing job quote before retrying.");return quoteSummary(data as QuoteRecord);
 }
 if(request.action==="approve_quote"){
  let q=await quoteById(db,ctx,job,request.quote_id);
  if(!["Draft","Needs Review","Approved"].includes(q.status)||q.updated_at!==request.expected_updated_at||Math.round(Number(q.total)*100)!==request.expected_total_pence)fail("Quote changed since the review; reload it.");
  if(q.customer_pricing_mode==="options"||q.customer_pricing_mode==="selectable_items")fail("Approve option-based quotes in the native quote editor.");
  if(q.model_name!==QUICK_QUOTE_MODEL&&q.status!=="Approved")fail("Approve existing non-Quick Quotes in the native quote editor.");
  const issue=quickQuoteIssue(q);if(issue)fail(issue);
  if(q.status!=="Approved"){
   const {data,error}=await db.from("quotes").update({status:"Approved",updated_at:new Date().toISOString()}).eq("id",q.id).eq("business_id",ctx.businessId).eq("job_id",job.job.id).eq("updated_at",q.updated_at).eq("status",q.status).select("*").maybeSingle();
   if(error||!data)fail("Quote changed before approval.");q=data as QuoteRecord;
  }
  const bundle=await getJobBundle(job.job.id);if(!bundle||bundle.job.business_id!==ctx.businessId)fail("Quote approved but job bundle could not be loaded. Do not send yet.");
  await privateBucket(db);const artifacts=await persistQuoteArtifacts(db,{...bundle,quote:q},q);if(artifacts.pdfError||!artifacts.pdfUrl)fail("Quote approved but PDF storage failed. Resolve it in the native quote editor before sending.");
  await quotePdf(db,job,q);
  await db.from("jobs").update({status:"Ready To Send",estimated_value:q.total,updated_at:new Date().toISOString()}).eq("business_id",ctx.businessId).eq("id",job.job.id).in("status",early);
  return quoteSummary(await quoteById(db,ctx,job,q.id));
 }
 if(request.action==="draft_pack"){
  let q=await quoteById(db,ctx,job,request.quote_id);if(q.status!=="Approved"||!job.email)fail("An approved quote and saved customer email are required.");
  const pdf=await quotePdf(db,job,q),report=await scopedDoc(db,job,request.report_id);reportDoc(report,job);
  if(Number(pdf.file_size)+Number(report.file_size)>10*1024*1024)fail("The combined PDFs exceed the email attachment limit.");
  const videos=await Promise.all([...new Set(request.video_ids)].map(id=>scopedDoc(db,job,id)));for(const video of videos)videoDoc(video,job);
  if(!q.public_token){const {data,error}=await db.from("quotes").update({public_token:createQuotePublicToken(),public_token_created_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq("id",q.id).eq("job_id",job.job.id).eq("business_id",ctx.businessId).eq("updated_at",q.updated_at).eq("status","Approved").select("*").maybeSingle();if(error||!data)fail("Quote changed; reload before creating an email draft.");q=data as QuoteRecord;}
  const videoLinks:string[]=[];
  for(const video of videos){const token=randomBytes(32).toString("hex");const {error}=await db.from("job_document_shares").insert({job_id:job.job.id,document_id:video.id,share_token:token,created_by:ctx.userId,expires_at:new Date(Date.now()+30*86400_000).toISOString(),is_active:true});if(error)fail("Could not create a private video reference; no email was sent.");videoLinks.push(ORIGIN+"/api/tradeforge/video/"+token);}
  const quoteUrl=ORIGIN+"/quote/"+q.id+"?token="+encodeURIComponent(q.public_token!);
  const body=request.message+"\n\nView your quotation: "+quoteUrl+"\n\nSurvey video"+(videoLinks.length>1?"s":"")+" (links expire in 30 days):\n"+videoLinks.map((url,i)=>"Video "+(i+1)+": "+url).join("\n")+"\n\nThe roof report and quotation PDFs are attached.";
  const draft=await createJobEmailDraft({jobRef:job.job.job_ref,subject:request.subject,body,jobDocumentIds:[report.id,pdf.id],businessId:ctx.businessId,createdBy:"tradeforge-handover"});
  return loadReview(db,ctx,job,q,draft.draft.id);
 }
 if(request.action==="send_pack"){
  const q=await quoteById(db,ctx,job,request.quote_id);const review=await loadReview(db,ctx,job,q,request.draft_id);
  if(!equal(review.review_hash,request.review_hash))fail("The reviewed email, recipient, quote or attachment has changed. Prepare a new preview.");
  // Native communication service atomically claims the draft and prevents duplicate sends.
  const result=await sendCommunicationDraft(request.draft_id,true,ctx.businessId);
  if(result.status!=="sent"||!result.providerId)return {sent:false,uncertain:true,message:"Provider delivery could not be verified. Check the native communications history before any retry."};
  const update=await db.from("quotes").update({status:"Sent",sent_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq("id",q.id).eq("business_id",ctx.businessId).eq("job_id",job.job.id).eq("status","Approved").eq("updated_at",q.updated_at).select("id").maybeSingle();
  if(update.error||!update.data)return {sent:true,tracking_pending:true,provider_message_id:result.providerId,message:"The provider accepted the email, but quote status requires reconciliation. Do not resend."};
  const jobUpdate=await db.from("jobs").update({status:"Quote Sent",quote_sent_at:new Date().toISOString(),estimated_value:q.total,updated_at:new Date().toISOString()}).eq("business_id",ctx.businessId).eq("id",job.job.id).in("status",early);
  return {sent:true,tracking_pending:!!jobUpdate.error,provider_message_id:result.providerId,message:jobUpdate.error?"Email accepted; job pipeline status requires reconciliation. Do not resend.":"Email accepted by the configured provider; quotation marked sent."};
 }
 fail("Unsupported handover action.");
}
export function registerTradeForgeHandover(server:McpServer,ctx:Context){
 server.registerTool("tradeforge_handover",{
  title:"Trade Forge customer handover",description:"Load one job or execute a specifically reviewed survey report, private video, quotation, or customer email step. Saving or sending requires explicit owner confirmation per step. Send only the exact reviewed draft.",inputSchema:{request:handoverSchema},annotations:{readOnlyHint:false,destructiveHint:true,idempotentHint:false,openWorldHint:true},_meta:{securitySchemes:[{type:"oauth2",scopes:["openid","email","profile"]}]}
 },async({request})=>{try{return {content:[{type:"text" as const,text:JSON.stringify({ok:true,data:await runHandover(request,ctx)})}]};}catch(error){return {isError:true,content:[{type:"text" as const,text:JSON.stringify({ok:false,message:error instanceof Error?error.message:"Handover failed."})}]};}});
}
