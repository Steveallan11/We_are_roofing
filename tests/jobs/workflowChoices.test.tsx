import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { JobWorkflowChoices } from "@/components/jobs/JobWorkflowChoices";

describe("job workflow choices", () => {
  it("offers Quick Quote without a survey when enabled", () => {
    const html = renderToStaticMarkup(React.createElement(JobWorkflowChoices, { jobId: "job-123", hasSurvey: false, hasQuote: false, quickQuoteEnabled: true }));
    expect(html).toContain("Quick Quote");
    expect(html).toContain("with or without a survey");
    expect(html).not.toContain("not available yet");
  });
  it("links to the current job and explains the no-survey limitation", () => {
    const html = renderToStaticMarkup(React.createElement(JobWorkflowChoices, { jobId: "job-123", hasSurvey: false, hasQuote: false }));
    expect(html).toContain('href="/jobs/job-123/survey"');
    expect(html).toContain('href="/jobs/job-123/survey/video"');
    expect(html).toContain('href="/jobs/job-123/quote"');
    expect(html).toContain("A saved survey is currently needed");
    expect(html).toContain("Quick Quote without a survey is not available yet");
  });

  it("offers a survey-based draft when a survey exists", () => {
    const html = renderToStaticMarkup(React.createElement(JobWorkflowChoices, { jobId: "job-456", hasSurvey: true, hasQuote: false }));
    expect(html).toContain("Create a quote draft from the saved survey");
    expect(html).not.toContain("Quick Quote without a survey is not available yet");
  });

  it("directs existing quotes to review even when there is no survey", () => {
    const html = renderToStaticMarkup(React.createElement(JobWorkflowChoices, { jobId: "job-789", hasSurvey: false, hasQuote: true }));
    expect(html).toContain("Review quote");
    expect(html).toContain("Open the saved quote");
    expect(html).not.toContain("A saved survey is currently needed");
  });
});
