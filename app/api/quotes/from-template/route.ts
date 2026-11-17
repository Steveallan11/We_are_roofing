import { randomBytes } from "crypto";
import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth";
import { getBusiness } from "@/lib/data";
import { QUICK_QUOTE_MODEL } from "@/lib/quotes/quickQuote";
import { STARTER_TEMPLATES } from "@/lib/quotes/templates";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { canPersistToSupabase } from "@/lib/workflows";
import type { QuoteTemplate } from "@/lib/types";

export async function POST(request: Request) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;
  if (!canPersistToSupabase()) return NextResponse.json({ ok: false, error: "A configured database is required." }, { status: 503 });
  const body = await request.json().catch(() => null);
  if (typeof body?.job_id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.job_id) || typeof body?.template_id !== "string") return NextResponse.json({ ok: false, error: "Choose a valid job and template." }, { status: 400 });
  const business = await getBusiness();
  const db = createSupabaseAdminClient();
  const { data: job, error: jobError } = await db.from("jobs").select("id,business_id").eq("id", body.job_id).eq("business_id", business.id).maybeSingle();
  if (jobError) return NextResponse.json({ ok: false, error: "Unable to check the job." }, { status: 500 });
  if (!job) return NextResponse.json({ ok: false, error: "Job not found." }, { status: 404 });
  const { data: existing, error: checkError } = await db.from("quotes").select("id").eq("job_id", job.id).limit(1).maybeSingle();
  if (checkError) return NextResponse.json({ ok: false, error: "Unable to check existing quotes." }, { status: 500 });
  if (existing) return NextResponse.json({ ok: false, error: "This job already has a quote. Open its editor to load a template." }, { status: 409 });
  let template: QuoteTemplate | null = STARTER_TEMPLATES.find((item) => item.id === body.template_id) ?? null;
  if (!template) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.template_id)) return NextResponse.json({ ok: false, error: "Template not found." }, { status: 404 });
    const result = await db.from("quote_templates").select("*").eq("business_id", business.id).eq("id", body.template_id).maybeSingle();
    if (result.error) return NextResponse.json({ ok: false, error: "Unable to load template." }, { status: 500 });
    template = result.data as QuoteTemplate | null;
  }
  if (!template) return NextResponse.json({ ok: false, error: "Template not found." }, { status: 404 });
  const { data, error } = await db.from("quotes").insert({
    business_id: business.id, job_id: job.id, quote_ref: `WR-Q-${randomBytes(8).toString("hex").toUpperCase()}`, version_number: 1,
    roof_report: template.roof_report_template ?? "", scope_of_works: template.scope_of_works_template ?? "",
    guarantee_text: template.guarantee_override, exclusions: template.exclusions_override, terms: template.terms_override,
    cost_breakdown: [], subtotal: 0, vat_amount: 0, total: 0, status: "Needs Review", confidence: null, model_name: QUICK_QUOTE_MODEL,
    missing_info: ["Review template wording, scope, guarantee and pricing for this job."], pricing_notes: ["Template draft created without prices."]
  }).select("id").single();
  if (error || !data) return NextResponse.json({ ok: false, error: "Unable to create the draft." }, { status: 500 });
  return NextResponse.json({ ok: true, quote_id: data.id });
}
