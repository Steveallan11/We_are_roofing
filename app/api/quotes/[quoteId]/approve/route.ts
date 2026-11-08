import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth";
import { getJobBundle } from "@/lib/data";
import { persistQuoteArtifacts } from "@/lib/quote-engine";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { canPersistToSupabase } from "@/lib/workflows";
import { QUICK_QUOTE_MODEL, quickQuoteIssue } from "@/lib/quotes/quickQuote";
import type { QuoteRecord } from "@/lib/types";

type Props = {
  params: Promise<{ quoteId: string }>;
};

export async function POST(_request: Request, { params }: Props) {
  const { quoteId } = await params;

  if (!canPersistToSupabase()) {
    return NextResponse.json({
      ok: true,
      quoteId,
      message: "Quote approved.",
      next_job_status: "Ready To Send",
      next_quote_status: "Approved"
    });
  }

  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const supabase = createSupabaseAdminClient();
  const { data: current, error: loadError } = await supabase.from("quotes").select("*").eq("id", quoteId).single();
  if (loadError || !current) return NextResponse.json({ ok: false, error: "Quote not found." }, { status: 404 });
  const issue = quickQuoteIssue(current as QuoteRecord);
  if (issue) return NextResponse.json({ ok: false, error: issue }, { status: 400 });
  if (current.model_name === QUICK_QUOTE_MODEL && current.status !== "Draft" && current.status !== "Needs Review") {
    return NextResponse.json({ ok: false, error: "This Quick Quote is no longer a draft." }, { status: 409 });
  }
  let update = supabase.from("quotes").update({ status: "Approved", updated_at: new Date().toISOString() }).eq("id", quoteId);
  if (current.model_name === QUICK_QUOTE_MODEL) update = update.eq("updated_at", current.updated_at);
  const { data: quote, error } = await update.select("*").single();

  if (error || !quote) {
    return NextResponse.json({ ok: false, error: error?.message ?? "Unable to approve quote." }, { status: 500 });
  }

  const bundle = await getJobBundle(quote.job_id);
  if (bundle) {
    await persistQuoteArtifacts(supabase, { ...bundle, quote }, quote);
  }

  await supabase
    .from("jobs")
    .update({
      status: "Ready To Send",
      updated_at: new Date().toISOString()
    })
    .eq("id", quote.job_id);

  return NextResponse.json({
    ok: true,
    quoteId,
    message: "Quote approved in Supabase.",
    next_job_status: "Ready To Send",
    next_quote_status: "Approved",
    quote
  });
}
