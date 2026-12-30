import {PDFDocument,StandardFonts,rgb,type PDFPage,type PDFFont} from "pdf-lib";
import type {HandoverReport} from "./handover-contract";
type Header={business:string;customer:string;property:string;reference:string};
const safe=(s:string)=>s.replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/[–—]/g,"-").replace(/[^\x20-\x7e£\n]/g," ");
export async function buildHandoverPdf(report:HandoverReport,header:Header){
 const pdf=await PDFDocument.create(),regular=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
 const green=rgb(.10,.25,.18),grey=rgb(.29,.34,.31);let page!:PDFPage,y=0;
 function start(){page=pdf.addPage([595.28,841.89]);page.drawRectangle({x:0,y:785,width:595.28,height:57,color:green});page.drawText(safe(header.business).slice(0,75),{x:44,y:807,font:bold,size:17,color:rgb(1,1,1)});y=760;}
 function ensure(h:number){if(y-h<60)start();}
 function wrap(value:string,font:PDFFont,size:number){const output:string[]=[];for(const para of safe(value).split("\n")){let line="";for(const w of para.split(/\s+/).filter(Boolean)){const words=w.length>80?w.match(/.{1,40}/g)??[w]:[w];for(const word of words){const next=line?line+" "+word:word;if(font.widthOfTextAtSize(next,size)>505&&line){output.push(line);line=word;}else line=next;}}output.push(line||" ");}return output;}
 function text(value:string,font=regular,size=11,color=grey){for(const line of wrap(value,font,size)){ensure(size+5);page.drawText(line,{x:44,y,font,size,color});y-=size+5;}y-=4;}
 function heading(value:string){ensure(45);y-=8;text(value,bold,14,green);}
 start();text("Roof inspection report",bold,23,green);text("Surveyor-reviewed AI-assisted report",regular,10);text("Job: "+header.reference+" | Inspection date: "+(report.inspection_date||"Not supplied"));text("Prepared for: "+header.customer);text("Property: "+header.property);text("Surveyor: "+(report.surveyor||"Not supplied")+" | Roof: "+report.roof_type);
 heading("Executive summary");text(report.summary);heading("Inspection coverage");for(const c of report.coverage)text(c.area+": "+c.state,regular,10);if(report.measurements){heading("Measurements supplied by the surveyor");text(report.measurements);}
 heading("Findings and recommended works");if(!report.findings.length)text("No confirmed findings supplied.");
 for(const [i,f] of report.findings.entries()){ensure(90);text((i+1)+". "+f.title,bold,12,green);text(f.area+" | "+f.basis+" | "+f.priority,regular,9);text(f.observation);text("Recommended next step: "+f.action);if(f.frame_ids.length)text("Evidence: "+f.frame_ids.join(", "),bold,9);}
 heading("Inspection limitations");text(report.limitations);text("Only selected video stills and supplied surveyor information were considered. Concealed or uninspected areas cannot be assessed; this does not certify structural integrity or safety.",regular,10);
 if(report.frames.length){start();heading("Photographic evidence");for(const frame of report.frames){const image=await pdf.embedJpg(Buffer.from(frame.image.split(",")[1],"base64"));if(image.width*image.height>3_000_000)throw new Error("Image dimensions exceed report limit");const scale=Math.min(505/image.width,245/image.height,1.7),w=image.width*scale,h=image.height*scale;ensure(h+48);page.drawImage(image,{x:44,y:y-h,width:w,height:h});y-=h+14;const time=frame.seconds===null?"Photo":String(Math.floor(frame.seconds/60)).padStart(2,"0")+":"+String(Math.floor(frame.seconds)%60).padStart(2,"0");text(frame.id+" | "+frame.source+" | "+time,bold,10);y-=5;}}
 const pages=pdf.getPages();pages.forEach((p,i)=>{p.drawLine({start:{x:44,y:44},end:{x:551,y:44},thickness:.5,color:grey});p.drawText(safe(header.reference)+" | "+(i+1)+" / "+pages.length,{x:44,y:28,size:8,font:regular,color:grey});});
 return Buffer.from(await pdf.save());
}
