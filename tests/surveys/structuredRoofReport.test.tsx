import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { StructuredRoofReportEditor } from "@/components/documents/StructuredRoofReportEditor";
import { createRoofReportDraft, parseRoofReportDraft } from "@/lib/documents/structuredRoofReport";
import type { SurveyRecord } from "@/lib/types";

const survey: SurveyRecord = {
  id: "survey-1", job_id: "job-1", problem_observed: "Damp patch reported", roof_condition: null,
  measurements: null, recommended_works: "Inspect flashing", access_notes: "Use rear gate",
  safety_notes: "Check ladder footing", scaffold_required: null, no_photo_confirmation: null,
  updated_at: "2026-11-08T10:00:00Z"
};
const expected = { jobId: "job-1", surveyId: "survey-1", evidenceIds: ["photo-1"] };

describe("structured roof report draft", () => {
  it("starts only with recorded facts and leaves unknown measurements and limitations blank", () => {
    const draft = createRoofReportDraft("job-1", survey);
    expect(draft.sections.find((item) => item.key === "observations")?.text).toBe("Damp patch reported");
    expect(draft.sections.find((item) => item.key === "measurements")?.text).toBe("");
    expect(draft.sections.find((item) => item.key === "limitations")?.text).toBe("");
    expect(draft.sections.find((item) => item.key === "access")?.text).toContain("Check ladder footing");
    expect(draft.sourceUpdatedAt).toBe(survey.updated_at);
    expect(draft.evidenceIds).toEqual([]);
  });

  it("round-trips edits and evidence while retaining the original survey reference", () => {
    const draft = createRoofReportDraft("job-1", survey);
    draft.sections[0].text = "Reviewed on site";
    draft.sections[1].included = false;
    draft.evidenceIds = ["photo-1"];
    expect(parseRoofReportDraft(JSON.parse(JSON.stringify(draft)), expected)).toEqual(draft);
    expect(survey.problem_observed).toBe("Damp patch reported");
  });

  it("rejects different jobs, unavailable evidence, duplicate sections and forged approval fields", () => {
    const draft = createRoofReportDraft("job-1", survey);
    expect(() => parseRoofReportDraft({ ...draft, jobId: "other-job" }, expected)).toThrow();
    expect(() => parseRoofReportDraft({ ...draft, evidenceIds: ["other-photo"] }, expected)).toThrow();
    expect(() => parseRoofReportDraft({ ...draft, sections: draft.sections.map(() => draft.sections[0]) }, expected)).toThrow();
    expect(() => parseRoofReportDraft({ ...draft, approved: true }, expected)).toThrow();
  });

  it("makes the internal-only status and local-file limitation clear in the editor", () => {
    const html = renderToStaticMarkup(<StructuredRoofReportEditor jobId="job-1" jobTitle="Roof inspection" propertyAddress="Test address" survey={survey} evidence={[{ id: "photo-1", label: "Rear roof" }]} />);
    expect(html).toContain("Internal draft");
    expect(html).toContain("not saved to the job");
    expect(html).toContain("Download draft file");
    expect(html).toContain("Rear roof");
    expect(html).not.toContain("Approve report");
  });
});
