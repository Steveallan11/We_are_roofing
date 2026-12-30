import {z} from "zod";
const uuid=z.string().uuid();
const job=z.string().regex(/^WR-J-[A-Z0-9-]{1,40}$/);
const field=z.string().trim().max(4000);
const price=z.object({item:z.string().trim().min(1).max(250),quantity:z.number().positive().max(100000),unit:z.string().trim().min(1).max(30),rate_pence:z.number().int().positive().max(100000000),vat:z.boolean()}).strict().refine(x=>Math.round(x.quantity*1000)/1000===x.quantity,{message:"Quantity may have up to three decimal places"});
const quoteFields={scope:field.min(1),summary:field,terms:field,exclusions:field,guarantee:field,lines:z.array(price).min(1).max(30)};
export const reportSchema=z.object({summary:field.min(1),limitations:field.min(1),measurements:field,roof_type:z.string().max(80),surveyor:z.string().max(200),inspection_date:z.string().max(30),coverage:z.array(z.object({area:z.string().max(80),state:z.string().max(80)})).max(6),findings:z.array(z.object({title:z.string().trim().min(1).max(120),area:z.string().max(80),observation:z.string().trim().min(1).max(1000),basis:z.string().max(100),priority:z.string().max(100),action:z.string().trim().min(1).max(700),frame_ids:z.array(z.string().regex(/^F(?:[1-9]|1[0-9]|2[0-4])$/)).max(4)})).max(12),frames:z.array(z.object({id:z.string().regex(/^F(?:[1-9]|1[0-9]|2[0-4])$/),source:z.string().regex(/^S[1-8]$/),seconds:z.number().min(0).max(90).nullable(),image:z.string().max(135000).regex(/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/=]+$/)})).max(24)}).strict().superRefine((r,ctx)=>{const ids=new Set(r.frames.map(f=>f.id));if(ids.size!==r.frames.length||r.findings.some(f=>f.frame_ids.some(id=>!ids.has(id))||(/visible in sampled|sampled stills and narration/i.test(f.basis)&&!f.frame_ids.length)))ctx.addIssue({code:"custom",message:"Every visible finding must have valid evidence."});});
export const handoverSchema=z.discriminatedUnion("action",[
 z.object({action:z.literal("load"),job_ref:job}).strict(),
 z.object({action:z.literal("save_report"),job_ref:job,id:uuid,report:reportSchema,confirmed:z.literal(true)}).strict(),
 z.object({action:z.literal("prepare_video"),job_ref:job,id:uuid,mime:z.enum(["video/mp4","video/webm"]),size:z.number().int().positive().max(25*1024*1024),confirmed:z.literal(true)}).strict(),
 z.object({action:z.literal("finish_video"),job_ref:job,id:uuid,mime:z.enum(["video/mp4","video/webm"]),size:z.number().int().positive().max(25*1024*1024),confirmed:z.literal(true)}).strict(),
 z.object({action:z.literal("create_quote"),job_ref:job,id:uuid,...quoteFields,expected_total_pence:z.number().int().positive(),confirmed:z.literal(true)}).strict(),
 z.object({action:z.literal("approve_quote"),job_ref:job,quote_id:uuid,expected_updated_at:z.string().min(1).max(80),expected_total_pence:z.number().int().positive(),confirmed:z.literal(true)}).strict(),
 z.object({action:z.literal("draft_pack"),job_ref:job,quote_id:uuid,report_id:uuid,video_ids:z.array(uuid).min(1).max(8),subject:z.string().trim().min(1).max(200),message:z.string().trim().min(1).max(2500),confirmed:z.literal(true)}).strict(),
 z.object({action:z.literal("send_pack"),job_ref:job,quote_id:uuid,draft_id:uuid,review_hash:z.string().regex(/^[a-f0-9]{64}$/),confirmed:z.literal(true)}).strict()
]);
export type HandoverRequest=z.infer<typeof handoverSchema>;
export type HandoverReport=z.infer<typeof reportSchema>;
export function quoteTotals(lines:z.infer<typeof price>[]){
 const net=lines.map(l=>Math.round(Math.round(l.quantity*1000)*l.rate_pence/1000));
 const subtotal=net.reduce((a,b)=>a+b,0);const vat=Math.round(net.reduce((sum,n,i)=>sum+(lines[i].vat?n:0),0)/5);
 if(!Number.isSafeInteger(subtotal+vat)||subtotal<=0||subtotal+vat>100_000_000_00||net.some(n=>n<=0))throw new Error("Invalid or oversized prices");
 return {net,subtotal,vat,total:subtotal+vat};
}
export const videoPath=(jobId:string,id:string,mime:string)=>jobId+"/tradeforge-video/"+id+(mime==="video/mp4"?".mp4":".webm");
export const reportPath=(jobId:string,id:string)=>jobId+"/tradeforge-reports/"+id+".pdf";
export const isPilotVideo=(path:string,jobId:string,id:string)=>path===videoPath(jobId,id,"video/mp4")||path===videoPath(jobId,id,"video/webm");
