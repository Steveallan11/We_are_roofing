import { beforeEach, describe, expect, it, vi } from "vitest";
import type { QuoteRecord } from "@/lib/types";
import { QUICK_QUOTE_MODEL, quickQuoteIssue } from "@/lib/quotes/quickQuote";
import { STARTER_TEMPLATES, templateFields, templateToFields } from "@/lib/quotes/templates";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), job: vi.fn(), existing: vi.fn(), template: vi.fn(), insert: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireAdminApi: mocks.auth }));
vi.mock("@/lib/workflows", () => ({ canPersistToSupabase: () => true }));
vi.mock("@/lib/data", () => ({ getBusiness: async () => ({ id: "business" }) }));
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: () => ({ from: (table: string) => {
  if (table === "jobs") return { select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: mocks.job }) }) }) };
  if (table === "quote_templates") return { select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: mocks.template }) }) }) };
  return { select: () => ({ eq: () => ({ limit: () => ({ maybeSingle: mocks.existing }) }) }), insert: mocks.insert };
} }) }));
import { POST } from "@/app/api/quotes/from-template/route";

const jobId = "c15d9519-b729-4a0b-a56c-b01b224929b2";
function request(templateId: string) { return new Request("https://example.test/api/quotes/from-template", { method: "POST", body: JSON.stringify({ job_id: jobId, template_id: templateId }) }); }

describe("quote template drafts", () => {
  beforeEach(() => {
    vi.resetAllMocks(); mocks.auth.mockResolvedValue({ ok: true });
    mocks.job.mockResolvedValue({ data: { id: jobId, business_id: "business" }, error: null });
    mocks.existing.mockResolvedValue({ data: null, error: null });
    mocks.insert.mockReturnValue({ select: () => ({ single: async () => ({ data: { id: "draft" }, error: null }) }) });
  });
  it("rejects unauthenticated users and jobs that already have quotes", async () => {
    mocks.auth.mockResolvedValueOnce({ ok: false, response: new Response(null, { status: 401 }) });
    expect((await POST(request("starter-felt"))).status).toBe(401);
    mocks.existing.mockResolvedValueOnce({ data: { id: "existing" }, error: null });
    expect((await POST(request("starter-felt"))).status).toBe(409);
    expect(mocks.insert).not.toHaveBeenCalled();
  });
  it("creates an unpriced draft with the correct business and mandatory review", async () => {
    expect((await POST(request("starter-felt"))).status).toBe(200);
    expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({ business_id: "business", job_id: jobId, status: "Needs Review", model_name: QUICK_QUOTE_MODEL, cost_breakdown: [], total: 0, missing_info: expect.arrayContaining([expect.stringMatching(/Review template/)]) }));
  });
  it("rejects unknown saved templates", async () => {
    mocks.template.mockResolvedValueOnce({ data: null, error: null });
    expect((await POST(request("b15d9519-b729-4a0b-a56c-b01b224929b2"))).status).toBe(404);
    expect(mocks.insert).not.toHaveBeenCalled();
  });
  it("validates starter fields and blocks incomplete placeholders before approval", () => {
    for (const starter of STARTER_TEMPLATES) expect(templateFields.safeParse(templateToFields(starter)).success).toBe(true);
    const quote = { model_name: QUICK_QUOTE_MODEL, scope_of_works: "[Specify repair]", cost_breakdown: [{ item: "Repair", cost: 100, notes: "", vat_applicable: true }], missing_info: [], options: [] } as QuoteRecord;
    expect(quickQuoteIssue(quote)).toMatch(/placeholders/);
    expect(quickQuoteIssue({ ...quote, scope_of_works: "Repair tiles" })).toBeNull();
  });
});
