import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ session: vi.fn(), bundle: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireAdminSession: mocks.session }));
vi.mock("@/lib/data", () => ({ getJobBundle: mocks.bundle }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("not found"); } }));

import EditRoofReportPage from "@/app/jobs/[jobId]/survey/report/edit/page";

describe("structured report route gate", () => {
  const originalFlag = process.env.STRUCTURED_ROOF_REPORT_PREVIEW_ENABLED;
  beforeEach(() => { mocks.session.mockReset(); mocks.bundle.mockReset(); });
  afterEach(() => {
    if (originalFlag === undefined) delete process.env.STRUCTURED_ROOF_REPORT_PREVIEW_ENABLED;
    else process.env.STRUCTURED_ROOF_REPORT_PREVIEW_ENABLED = originalFlag;
  });

  it("returns not found before accessing data when the feature is disabled", async () => {
    delete process.env.STRUCTURED_ROOF_REPORT_PREVIEW_ENABLED;
    await expect(EditRoofReportPage({ params: Promise.resolve({ jobId: "job-1" }) })).rejects.toThrow("not found");
    expect(mocks.session).not.toHaveBeenCalled();
    expect(mocks.bundle).not.toHaveBeenCalled();
  });

  it("requires a session before reading the job when enabled", async () => {
    process.env.STRUCTURED_ROOF_REPORT_PREVIEW_ENABLED = "true";
    mocks.session.mockRejectedValue(new Error("sign in required"));
    await expect(EditRoofReportPage({ params: Promise.resolve({ jobId: "job-1" }) })).rejects.toThrow("sign in required");
    expect(mocks.bundle).not.toHaveBeenCalled();
  });
});
