import { z } from "zod";
import type { QuoteTemplate } from "@/lib/types";

export const templateFields = z.object({
  template_name: z.string().trim().min(1).max(150),
  roof_type: z.string().trim().min(1).max(100),
  job_type: z.string().trim().max(100),
  roof_report_template: z.string().max(12000),
  scope_of_works_template: z.string().trim().min(1).max(20000),
  guarantee_override: z.string().max(12000),
  exclusions_override: z.string().max(12000),
  terms_override: z.string().max(12000)
}).strict();
export type TemplateFields = z.infer<typeof templateFields>;

const starter = (id: string, template_name: string, roof_type: string, job_type: string, scope_of_works_template: string): QuoteTemplate => ({
  id, business_id: "", template_name, roof_type, job_type, scope_of_works_template,
  roof_report_template: "[Describe the survey findings for this property.]",
  guarantee_override: "[Confirm the guarantee for the agreed works.]",
  exclusions_override: "[Confirm exclusions and concealed-defect limitations.]",
  terms_override: "[Confirm payment terms and quote validity.]", created_at: "", updated_at: ""
});

export const STARTER_TEMPLATES: QuoteTemplate[] = [
  starter("starter-felt", "Flat roof replacement — felt", "Flat / felt", "Replacement", "Provide agreed access and protection. Strip the affected area and inspect the deck. Prepare the substrate and install the agreed felt system and associated flashings and edge details. Clear waste and leave the site tidy. [Specify extent, build-up, insulation and access.]"),
  starter("starter-epdm", "Flat roof replacement — EPDM", "Flat / EPDM", "Replacement", "Provide agreed access and protection. Remove the existing covering as agreed and inspect the deck. Prepare the substrate and install the agreed EPDM system, trims and relevant details. Clear waste and leave the site tidy. [Specify extent, build-up and access.]"),
  starter("starter-flat-repair", "Flat roof local repair", "Flat roof", "Repair", "Provide agreed access. Prepare and repair the identified area using a compatible system, including relevant junctions. Clear waste and leave the site tidy. [Specify defect, repair area and limitations.]"),
  starter("starter-pitched", "Pitched roof repair", "Pitched / tile or slate", "Repair", "Provide agreed access. Repair or replace the identified defective roofing components and make good the affected area. Clear waste and leave the site tidy. [Specify materials, locations, extent and access.]"),
  starter("starter-ridge", "Ridge and hip works", "Pitched roof", "Ridge / hip works", "Provide agreed access. Carry out the specified ridge or hip works using the agreed system, and make good adjoining areas. Clear waste and leave the site tidy. [Specify lengths, system and condition.]"),
  starter("starter-chimney", "Chimney and lead flashing repair", "Chimney / lead", "Repair", "Provide agreed access. Carry out the agreed repair to the identified chimney or flashing details and make good adjoining areas. Clear waste and leave the site tidy. [Specify locations, materials and extent.]"),
  starter("starter-roofline", "Fascias, soffits and gutters", "Roofline", "Replacement / repair", "Provide agreed access. Remove or repair the specified roofline components and fit the agreed replacements and rainwater goods. Clear waste and leave the site tidy. [Specify lengths, materials, colour and access.]")
];

export function templateToFields(template: QuoteTemplate): TemplateFields {
  return { template_name: template.template_name, roof_type: template.roof_type, job_type: template.job_type ?? "", roof_report_template: template.roof_report_template ?? "", scope_of_works_template: template.scope_of_works_template ?? "", guarantee_override: template.guarantee_override ?? "", exclusions_override: template.exclusions_override ?? "", terms_override: template.terms_override ?? "" };
}
