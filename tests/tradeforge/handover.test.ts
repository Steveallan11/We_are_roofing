import {describe,expect,it} from "vitest";
import {handoverSchema,quoteTotals,reportSchema,videoPath,isPilotVideo} from "../../lib/mcp/handover-contract";
const id="a2175ce8-858d-4120-a934-f45ac3c179a8";
describe("Trade Forge handover guardrails",()=>{
 it("requires owner confirmation for every write and send",()=>{
  expect(handoverSchema.safeParse({action:"load",job_ref:"WR-J-TEST"}).success).toBe(true);
  expect(handoverSchema.safeParse({action:"send_pack",job_ref:"WR-J-TEST",quote_id:id,draft_id:id,review_hash:"a".repeat(64),confirmed:false}).success).toBe(false);
  expect(handoverSchema.safeParse({action:"prepare_video",job_ref:"WR-J-TEST",id,mime:"video/mp4",size:100,confirmed:true}).success).toBe(true);
  expect(handoverSchema.safeParse({action:"prepare_video",job_ref:"WR-J-TEST",id,mime:"text/html",size:100,confirmed:true}).success).toBe(false);
 });
 it("uses deterministic line net and aggregate VAT amounts",()=>{
  expect(quoteTotals([{item:"Example",quantity:2.5,unit:"m2",rate_pence:1234,vat:true},{item:"Example 2",quantity:1,unit:"item",rate_pence:500,vat:false}])).toEqual({net:[3085,500],subtotal:3585,vat:617,total:4202});
 });
 it("binds video paths to the exact job and document",()=>{
  const path=videoPath("job-a",id,"video/mp4");expect(isPilotVideo(path,"job-a",id)).toBe(true);expect(isPilotVideo(path,"job-b",id)).toBe(false);
 });
 it("rejects unsupported or missing visual evidence",()=>{
  const report={summary:"Test",limitations:"Limited",measurements:"",roof_type:"Not confirmed",surveyor:"",inspection_date:"",coverage:[],findings:[{title:"Test",area:"Covering",observation:"Test",basis:"Visible in sampled stills",priority:"Further inspection",action:"Review",frame_ids:["F1"]}],frames:[]};
  expect(reportSchema.safeParse(report).success).toBe(false);
 });
});

import {PDFDocument} from "pdf-lib";
import {buildHandoverPdf} from "../../lib/mcp/handover-pdf";
it("renders a multi-page customer PDF without raw narration or a live customer record",async()=>{
 const report=reportSchema.parse({summary:"Synthetic inspection only",limitations:"Limited visual inspection. ".repeat(120),measurements:"",roof_type:"Pitched",surveyor:"Tester",inspection_date:"2026-12-30",coverage:[],findings:Array.from({length:8},(_,i)=>({title:"Example finding "+i,area:"Roof covering",observation:"Fictional observation. ".repeat(30),basis:"Reported by surveyor",priority:"Further inspection",action:"Review",frame_ids:[]})),frames:[]});
 const bytes=await buildHandoverPdf(report,{business:"Example Roofers",customer:"Example Customer",property:"Fictional property",reference:"WR-J-TEST"});
 const pdf=await PDFDocument.load(bytes);expect(pdf.getPageCount()).toBeGreaterThan(1);expect(bytes.length).toBeGreaterThan(1000);
});
