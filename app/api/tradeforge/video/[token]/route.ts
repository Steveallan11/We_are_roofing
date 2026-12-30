import {createSupabaseAdminClient} from "@/lib/supabase/admin";
import {JOB_DOCUMENTS_BUCKET} from "@/lib/storage";
import {isPilotVideo} from "@/lib/mcp/handover-contract";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Robots-Tag":"noindex, nofollow","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"};
export async function GET(_request:Request,{params}:{params:Promise<{token:string}>}){
 const {token}=await params;if(!/^[a-f0-9]{64}$/.test(token))return new Response("Video link unavailable.",{status:404,headers});
 try{
  const supabase=createSupabaseAdminClient();
  const {data:share,error}=await supabase.from("job_document_shares").select("job_id,document_id,expires_at,is_active").eq("share_token",token).eq("is_active",true).maybeSingle();
  if(error||!share||!share.expires_at||!Number.isFinite(Date.parse(share.expires_at))||Date.parse(share.expires_at)<=Date.now())return new Response("Video link expired or unavailable.",{status:404,headers});
  const {data:doc,error:docError}=await supabase.from("job_documents").select("id,job_id,storage_bucket,storage_path,mime_type").eq("id",share.document_id).eq("job_id",share.job_id).maybeSingle();
  if(docError||!doc||doc.storage_bucket!==JOB_DOCUMENTS_BUCKET||!["video/mp4","video/webm"].includes(doc.mime_type)||!isPilotVideo(doc.storage_path,doc.job_id,doc.id))return new Response("Video link unavailable.",{status:404,headers});
  const privateBucket=await supabase.storage.getBucket(JOB_DOCUMENTS_BUCKET);if(privateBucket.error||privateBucket.data.public)return new Response("Video link unavailable.",{status:404,headers});
  const expires=Math.min(300,Math.floor((Date.parse(share.expires_at)-Date.now())/1000));if(expires<=0)return new Response("Video link expired.",{status:404,headers});
  const signed=await supabase.storage.from(JOB_DOCUMENTS_BUCKET).createSignedUrl(doc.storage_path,expires);if(signed.error||!signed.data)return new Response("Video unavailable.",{status:503,headers});
  return new Response(null,{status:302,headers:{...headers,Location:signed.data.signedUrl}});
 }catch{return new Response("Video unavailable.",{status:503,headers});}
}
