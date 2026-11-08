import { z } from "zod";
import type { SurveyRecord } from "@/lib/types";

export const REPORT_SECTIONS = [
  { key: "observations", label: "Observations", source: "Problem observed" },
  { key: "condition", label: "Roof condition", source: "Overall condition" },
  { key: "measurements", label: "Measurements", source: "Survey measurements" },
  { key: "access", label: "Access and safety", source: "Survey access and safety notes" },
  { key: "recommendations", label: "Recommended work", source: "Recommended works" },
  { key: "limitations", label: "Limitations and further inspection", source: "Entered by reviewer" }
] as const;

const sectionSchema = z.object({
  key: z.enum(["observations", "condition", "measurements", "access", "recommendations", "limitations"]),
  included: z.boolean(),
  text: z.string().max(250000)
}).strict();

const draftSchema = z.object({
  format: z.literal("we-are-roofing-roof-report-draft"),
  version: z.literal(1),
  jobId: z.string().min(1).max(128),
  surveyId: z.string().min(1).max(128),
  sourceUpdatedAt: z.string().max(128).nullable(),
  sections: z.array(sectionSchema).length(REPORT_SECTIONS.length),
  evidenceIds: z.array(z.string().min(1).max(128)).max(100)
}).strict().superRefine((draft, context) => {
  const keys = new Set(draft.sections.map((section) => section.key));
  if (keys.size !== REPORT_SECTIONS.length) context.addIssue({ code: "custom", message: "Report sections must be unique." });
  if (new Set(draft.evidenceIds).size !== draft.evidenceIds.length) context.addIssue({ code: "custom", message: "Evidence must be unique." });
});

export type RoofReportDraft = z.infer<typeof draftSchema>;

export function createRoofReportDraft(jobId: string, survey: SurveyRecord): RoofReportDraft {
  const access = [survey.access_notes, survey.safety_notes].map((value) => value?.trim()).filter(Boolean).join("\n\n");
  const values: Record<RoofReportDraft["sections"][number]["key"], string> = {
    observations: survey.problem_observed ?? "",
    condition: survey.roof_condition ?? "",
    measurements: survey.measurements ?? "",
    access,
    recommendations: survey.recommended_works ?? "",
    limitations: ""
  };
  return {
    format: "we-are-roofing-roof-report-draft", version: 1, jobId, surveyId: survey.id,
    sourceUpdatedAt: survey.updated_at ?? null,
    sections: REPORT_SECTIONS.map(({ key }) => ({ key, included: true, text: values[key] })),
    evidenceIds: []
  };
}

export function parseRoofReportDraft(value: unknown, expected: { jobId: string; surveyId: string; evidenceIds: string[] }): RoofReportDraft {
  const draft = draftSchema.parse(value);
  if (draft.jobId !== expected.jobId || draft.surveyId !== expected.surveyId) throw new Error("This draft belongs to a different job or survey.");
  const permitted = new Set(expected.evidenceIds);
  if (draft.evidenceIds.some((id) => !permitted.has(id))) throw new Error("This draft refers to evidence that is not available on this job.");
  return { ...draft, sections: REPORT_SECTIONS.map(({ key }) => draft.sections.find((section) => section.key === key)!) };
}
