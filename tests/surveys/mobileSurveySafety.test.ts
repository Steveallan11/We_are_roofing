import { beforeEach, describe, expect, it, vi } from "vitest";
import { combineSurveyMeasurements, manualMeasurementNotes } from "@/lib/survey/manualMeasurements";

const mocks = vi.hoisted(() => ({ canPersist: vi.fn(), admin: vi.fn(), auth: vi.fn() }));
vi.mock("@/lib/workflows", () => ({ canPersistToSupabase: mocks.canPersist }));
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: mocks.admin }));
vi.mock("@/lib/auth", () => ({ requireAdminApi: mocks.auth }));
vi.mock("@/lib/activity/createActivity", () => ({ createActivity: vi.fn() }));

import { POST as saveSurvey } from "@/app/api/jobs/[jobId]/survey/route";
import { POST as uploadPhoto } from "@/app/api/jobs/[jobId]/photos/route";

const context = { params: Promise.resolve({ jobId: "job-1" }) };
const survey = { surveyor_name: "Surveyor", problem_observed: "Leak", recommended_works: "Repair", survey_type: "Flat Roof", roof_type: "Flat", expected_updated_at: "2026-10-01T00:00:00Z" };
function request(body: unknown) { return new Request("http://localhost", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); }

describe("mobile survey data safety", () => {
  beforeEach(() => { mocks.canPersist.mockReset(); mocks.admin.mockReset(); mocks.auth.mockReset(); });

  it("retains calculated measurements and manual notes without duplicating them on a second save", () => {
    const saved = combineSurveyMeasurements("24m2 roof area", "Check rear outlet");
    expect(saved).toContain("24m2 roof area");
    expect(saved).toContain("Check rear outlet");
    expect(combineSurveyMeasurements("24m2 roof area", manualMeasurementNotes(saved))).toBe(saved);
    expect(manualMeasurementNotes("Legacy notes")).toBe("Legacy notes");
  });

  it("does not claim a survey or photo was saved when storage is unavailable", async () => {
    mocks.canPersist.mockReturnValue(false);
    const surveyResponse = await saveSurvey(request(survey), context);
    const photoResponse = await uploadPhoto(request({ file_name: "roof.jpg" }), context);
    expect(surveyResponse.status).toBe(503);
    expect((await surveyResponse.json()).ok).toBe(false);
    expect(photoResponse.status).toBe(503);
    expect((await photoResponse.json()).ok).toBe(false);
  });

  it("rejects an outdated survey before writing", async () => {
    mocks.canPersist.mockReturnValue(true);
    mocks.auth.mockResolvedValue({ ok: true, session: { user: { id: "admin" } } });
    const update = vi.fn();
    const surveyQuery = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(), maybeSingle: vi.fn().mockResolvedValue({ data: { id: "survey-1", updated_at: "2026-10-02T00:00:00Z" } }), update };
    const photoQuery = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockResolvedValue({ count: 1 }) };
    mocks.admin.mockReturnValue({ from: (table: string) => table === "surveys" ? surveyQuery : photoQuery });
    const response = await saveSurvey(request(survey), context);
    expect(response.status).toBe(409);
    expect(update).not.toHaveBeenCalled();
  });

  it("does not move a completed job backwards after a photo is added", async () => {
    mocks.canPersist.mockReturnValue(true);
    mocks.auth.mockResolvedValue({ ok: true, session: { user: { id: "admin" } } });
    const surveyQuery = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(), maybeSingle: vi.fn().mockResolvedValue({ data: { id: "survey-1" } }) };
    const photoQuery = { insert: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(), single: vi.fn().mockResolvedValue({ data: { id: "photo-1" } }) };
    const updateFilters: string[][] = [];
    const updateQuery = { eq: vi.fn((column: string, value: string) => { updateFilters.push([column, value]); return updateFilters.length === 2 ? Promise.resolve({}) : updateQuery; }) };
    const jobQuery = { update: vi.fn(() => updateQuery), select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), maybeSingle: vi.fn().mockResolvedValue({ data: { status: "Completed" } }) };
    mocks.admin.mockReturnValue({ from: (table: string) => table === "surveys" ? surveyQuery : table === "job_photos" ? photoQuery : jobQuery });
    const response = await uploadPhoto(request({ file_name: "roof.jpg" }), context);
    expect(response.status).toBe(200);
    expect(updateFilters).toContainEqual(["status", "Survey Complete"]);
    expect((await response.json()).next_status).toBe("Completed");
  });
});
