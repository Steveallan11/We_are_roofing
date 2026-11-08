import { NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { requireAdminApi } from "@/lib/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { QUICK_QUOTE_MODEL } from "@/lib/quotes/quickQuote";
import { canPersistToSupabase } from "@/lib/workflows";

export async function POST(request: Request) {
  if (process.env.QUICK_QUOTE_ENABLED !== "true") return NextResponse.json({ ok: false, error: "Quick Quote is not enabled." }, { status: 404 });
  if (!canPersistToSupabase()) return NextResponse.json({ ok: false, error: "A configured test database is required to save a Quick Quote." }, { status: 503 });
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;
  const body = await request.json().catch(() => null) as { job_id?: unknown } | null;
  if (typeof body?.job_id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.job_id)) {
    return NextResponse.json({ ok: false, error: "A valid job is required." }, { status: 400 });
  }
  const supabase = createSupabaseAdminClient();
  const { data: job, error: jobError } = await supabase.from("jobs").select("id").eq("id", body.job_id).maybeSingle();
  if (jobError) return NextResponse.json({ ok: false, error: "Unable to check the job." }, { status: 500 });
  if (!job) return NextResponse.json({ ok: false, error: "Job not found." }, { status: 404 });
  const { data: existing, error: checkError } = await supabase.from("quotes").select("id").eq("job_id", body.job_id).limit(1).maybeSingle();
  if (checkError) return NextResponse.json({ ok: false, error: "Unable to check existing quotes." }, { status: 500 });
  if (existing) return NextResponse.json({ ok: false, error: "This job already has a quote. Open the existing quote to continue." }, { status: 409 });
  // Random reference avoids depending on the existing count-based allocator.
  const quoteRef = `WR-Q-${randomBytes(8).toString("hex").toUpperCase()}`;
  const { data: quote, error } = await supabase.from("quotes").insert({
    job_id: body.job_id, quote_ref: quoteRef, version_number: 1,
    roof_report: "", scope_of_works: "", cost_breakdown: [], subtotal: 0, vat_amount: 0, total: 0,
    guarantee_text: null, exclusions: null, terms: null, customer_email_subject: null, customer_email_body: null,
    status: "Draft", missing_info: [], pricing_notes: [], confidence: null, model_name: QUICK_QUOTE_MODEL
  }).select("id").single();
  if (error || !quote) return NextResponse.json({ ok: false, error: "Unable to create the Quick Quote draft." }, { status: 500 });
  return NextResponse.json({ ok: true, quote_id: quote.id });
}
