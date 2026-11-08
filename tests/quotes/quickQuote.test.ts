import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { QuoteRecord } from "@/lib/types";
import { QUICK_QUOTE_MODEL, quickQuoteIssue } from "@/lib/quotes/quickQuote";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), persist: vi.fn(), job: vi.fn(), existing: vi.fn(), insert: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireAdminApi: mocks.auth }));
vi.mock("@/lib/workflows", () => ({ canPersistToSupabase: mocks.persist }));
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: () => ({
  from: (table: string) => table === "jobs"
    ? { select: () => ({ eq: () => ({ maybeSingle: mocks.job }) }) }
    : { select: () => ({ eq: () => ({ limit: () => ({ maybeSingle: mocks.existing }) }) }), insert: mocks.insert }
}) }));
import { POST } from "@/app/api/quotes/quick/route";

const jobId = "c15d9519-b729-4a0b-a56c-b01b224929b2";
function request(id = jobId) { return new Request("https://example.test/api/quotes/quick", { method: "POST", body: JSON.stringify({ job_id: id }) }); }
const valid = { model_name: QUICK_QUOTE_MODEL, scope_of_works: "Repair flashing", cost_breakdown: [{ item: "Flashing", cost: 500, notes: "", vat_applicable: true }], customer_pricing_mode: "single", options: [] } as QuoteRecord;

describe("Quick Quote review", () => {
  it("blocks missing scope, unpriced and provisional items", () => {
    expect(quickQuoteIssue({ ...valid, scope_of_works: " " })).toMatch(/scope/);
    expect(quickQuoteIssue({ ...valid, missing_info: ["Check access"] })).toMatch(/missing information/);
    expect(quickQuoteIssue({ ...valid, cost_breakdown: [] })).toMatch(/price/);
    expect(quickQuoteIssue({ ...valid, cost_breakdown: [{ ...valid.cost_breakdown[0], cost: 0 }] })).toMatch(/price/);
    expect(quickQuoteIssue({ ...valid, cost_breakdown: [{ ...valid.cost_breakdown[0], notes: "Price to be confirmed by company." }] })).toMatch(/price/);
    expect(quickQuoteIssue(valid)).toBeNull();
  });
  it("checks each option and leaves legacy quote validation unchanged", () => {
    const option = { id: "1", label: "Option", description: "", cost_breakdown: valid.cost_breakdown, subtotal: 500, vat_amount: 0, total: 500, recommended: true };
    expect(quickQuoteIssue({ ...valid, customer_pricing_mode: "options", options: [] })).toMatch(/price/);
    expect(quickQuoteIssue({ ...valid, customer_pricing_mode: "options", options: [option] })).toBeNull();
    expect(quickQuoteIssue({ ...valid, model_name: "legacy", scope_of_works: "", cost_breakdown: [] })).toBeNull();
  });
});

describe("Quick Quote draft endpoint", () => {
  beforeEach(() => {
    vi.resetAllMocks(); vi.stubEnv("QUICK_QUOTE_ENABLED", "true");
    mocks.persist.mockReturnValue(true); mocks.auth.mockResolvedValue({ ok: true });
    mocks.job.mockResolvedValue({ data: { id: jobId }, error: null });
    mocks.existing.mockResolvedValue({ data: null, error: null });
    mocks.insert.mockReturnValue({ select: () => ({ single: async () => ({ data: { id: "draft" }, error: null }) }) });
  });
  afterEach(() => vi.unstubAllEnvs());
  it("is disabled by default and requires authentication and a real database", async () => {
    vi.stubEnv("QUICK_QUOTE_ENABLED", "false"); expect((await POST(request())).status).toBe(404);
    vi.stubEnv("QUICK_QUOTE_ENABLED", "true"); mocks.persist.mockReturnValue(false); expect((await POST(request())).status).toBe(503);
    mocks.persist.mockReturnValue(true); mocks.auth.mockResolvedValue({ ok: false, response: new Response(null, { status: 401 }) });
    expect((await POST(request())).status).toBe(401); expect(mocks.insert).not.toHaveBeenCalled();
  });
  it("rejects invalid or missing jobs and existing quotes", async () => {
    expect((await POST(request("bad"))).status).toBe(400);
    mocks.job.mockResolvedValueOnce({ data: null, error: null }); expect((await POST(request())).status).toBe(404);
    mocks.existing.mockResolvedValueOnce({ data: { id: "existing" }, error: null }); expect((await POST(request())).status).toBe(409);
    expect(mocks.insert).not.toHaveBeenCalled();
  });
  it("saves a blank draft without generated claims or prices", async () => {
    const result = await POST(request()); expect(result.status).toBe(200);
    expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({ job_id: jobId, version_number: 1, status: "Draft", model_name: QUICK_QUOTE_MODEL, scope_of_works: "", roof_report: "", cost_breakdown: [], total: 0, terms: null, guarantee_text: null }));
  });
});
