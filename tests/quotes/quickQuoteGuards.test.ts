import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ select: vi.fn(), update: vi.fn(), persist: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireAdminApi: async () => ({ ok: true, session: { user: { id: "staff" } } }) }));
vi.mock("@/lib/workflows", () => ({ canPersistToSupabase: () => true }));
vi.mock("@/lib/quote-engine", () => ({ persistQuoteArtifacts: mocks.persist }));
vi.mock("@/lib/data", () => ({ getJobBundle: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: () => ({ from: () => ({ select: () => ({ eq: () => ({ single: mocks.select }) }), update: mocks.update }) }) }));
vi.mock("@/lib/activity/createActivity", () => ({ createActivity: vi.fn() }));
vi.mock("@/lib/pricing/learning", () => ({ learnPricingFromQuote: vi.fn() }));
vi.mock("@/lib/email/sendEmail", () => ({ sendEmail: vi.fn() }));
vi.mock("@/lib/sms/sendSMS", () => ({ sendSMS: vi.fn(), SMS_TEMPLATES: {} }));
import { POST as approve } from "@/app/api/quotes/[quoteId]/approve/route";
import { POST as send } from "@/app/api/quotes/[quoteId]/send/route";
import { POST as pdf } from "@/app/api/quotes/[quoteId]/pdf/route";
import { acceptQuote } from "@/lib/quotes/acceptQuote";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const params = { params: Promise.resolve({ quoteId: "quote" }) };
const draft = { id: "quote", job_id: "job", model_name: "manual-quick-quote", status: "Draft", scope_of_works: "", cost_breakdown: [], options: [] };
describe("Quick Quote lifecycle guards", () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.select.mockResolvedValue({ data: draft, error: null }); });
  it("does not approve an incomplete draft", async () => {
    const response = await approve(new Request("https://example.test", { method: "POST" }), params);
    expect(response.status).toBe(400); expect(mocks.update).not.toHaveBeenCalled(); expect(mocks.persist).not.toHaveBeenCalled();
  });
  it("does not send an incomplete quote even if it was marked approved", async () => {
    mocks.select.mockResolvedValue({ data: { ...draft, status: "Approved" }, error: null });
    const response = await send(new Request("https://example.test", { method: "POST", body: "{}" }), params);
    expect(response.status).toBe(400); expect(mocks.persist).not.toHaveBeenCalled();
  });
  it("does not record acceptance before review", async () => {
    const result = await acceptQuote(createSupabaseAdminClient(), { quoteId: "quote", actorType: "user", actorName: "Staff" });
    expect(result.ok).toBe(false); expect(mocks.update).not.toHaveBeenCalled();
  });
  it("does not generate a customer PDF for a draft", async () => {
    const response = await pdf(new Request("https://example.test", { method: "POST" }), params);
    expect(response.status).toBe(400); expect(mocks.persist).not.toHaveBeenCalled();
  });
});
