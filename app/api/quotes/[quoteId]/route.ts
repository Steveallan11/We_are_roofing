import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth";
import { learnPricingFromQuote } from "@/lib/pricing/learning";
import { calculateOptionNet, calculateOptionVat, getQuotePipelineValue, normaliseQuoteCostLine, normaliseQuoteOption } from "@/lib/quotes/value";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { canPersistToSupabase } from "@/lib/workflows";
import type { CostLineItem, QuoteOption, QuotePricingMode, QuoteRecord } from "@/lib/types";
import { QUICK_QUOTE_MODEL } from "@/lib/quotes/quickQuote";

type Props = {
  params: Promise<{ quoteId: string }>;
};

type QuoteUpdateBody = {
  customer_pricing_mode?: QuotePricingMode;
  roof_report?: string;
  scope_of_works?: string;
  cost_breakdown?: CostLineItem[];
  guarantee_text?: string | null;
  exclusions?: string | null;
  terms?: string | null;
  customer_email_subject?: string | null;
  customer_email_body?: string | null;
  missing_info?: string[];
  pricing_notes?: string[];
  confidence?: "Low" | "Medium" | "High";
  options?: QuoteOption[];
  accepted_option_id?: string | null;
  template_applied?: boolean;
};

export async function PATCH(request: Request, { params }: Props) {
  const { quoteId } = await params;
  const body = (await request.json()) as QuoteUpdateBody;
  const { template_applied: templateApplied, ...quoteChanges } = body;
  if (templateApplied !== undefined && typeof templateApplied !== "boolean") return NextResponse.json({ ok: false, error: "Invalid template selection." }, { status: 400 });

  if (body.customer_pricing_mode && !isQuotePricingMode(body.customer_pricing_mode)) {
    return NextResponse.json({ ok: false, error: "Choose a valid customer pricing layout." }, { status: 400 });
  }

  const lineItems = (body.cost_breakdown ?? []).map(normaliseCostLine);
  const normalisedOptions = normaliseQuoteOptions(body.options ?? []);
  const previewTotals = calculateTotals(lineItems);

  if (!canPersistToSupabase()) {
    return NextResponse.json({
      ok: true,
      quote: {
        id: quoteId,
        ...body,
        cost_breakdown: lineItems,
        options: normalisedOptions,
        subtotal: previewTotals.subtotal,
        vat_amount: previewTotals.vat_amount,
        total: previewTotals.total
      }
    });
  }

  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const supabase = createSupabaseAdminClient();
  const { data: existingQuote, error: existingError } = await supabase.from("quotes").select("job_id, model_name, status, updated_at").eq("id", quoteId).single();
  if (existingError || !existingQuote) {
    return NextResponse.json({ ok: false, error: existingError?.message ?? "Quote not found." }, { status: 404 });
  }
  if (existingQuote.model_name === QUICK_QUOTE_MODEL) {
    const allowed = new Set(["customer_pricing_mode", "roof_report", "scope_of_works", "cost_breakdown", "guarantee_text", "exclusions", "terms", "customer_email_subject", "customer_email_body", "missing_info", "pricing_notes", "confidence", "options", "accepted_option_id", "template_applied"]);
    if (Object.keys(body).some((key) => !allowed.has(key))) return NextResponse.json({ ok: false, error: "This Quick Quote field cannot be changed." }, { status: 400 });
    if (existingQuote.status !== "Draft" && existingQuote.status !== "Needs Review") return NextResponse.json({ ok: false, error: "This Quick Quote has been approved. Create a revision to make changes." }, { status: 409 });
  }
  if (templateApplied && existingQuote.status !== "Draft" && existingQuote.status !== "Needs Review") return NextResponse.json({ ok: false, error: "Templates can only be applied to draft quotes." }, { status: 409 });

  const { data: job } = await supabase.from("jobs").select("business_id").eq("id", existingQuote.job_id).single();
  const { data: business } = await supabase.from("businesses").select("vat_rate").eq("id", job?.business_id).maybeSingle();
  const vatRate = Number(business?.vat_rate ?? 20) / 100;
  const subtotal = calculateOptionNet({ cost_breakdown: lineItems });
  const recomputedVat = calculateOptionVat({ cost_breakdown: lineItems }, vatRate);

  let update = supabase
    .from("quotes")
    .update({
      ...quoteChanges,
      ...(templateApplied ? { model_name: QUICK_QUOTE_MODEL, status: "Needs Review", missing_info: Array.from(new Set([...(body.missing_info ?? []), "Review template wording, scope, guarantee and pricing for this job."])) } : {}),
      cost_breakdown: lineItems,
      options: normalisedOptions,
      subtotal,
      vat_amount: recomputedVat,
      total: subtotal + recomputedVat,
      updated_at: new Date().toISOString()
    })
    .eq("id", quoteId);
  if (existingQuote.model_name === QUICK_QUOTE_MODEL || templateApplied) update = update.eq("updated_at", existingQuote.updated_at).eq("status", existingQuote.status);
  const { data: updatedQuote, error } = await update.select("*").single();

  if (error || !updatedQuote) {
    return NextResponse.json({ ok: false, error: error?.message ?? "Unable to update quote." }, { status: 500 });
  }

  const nextJobValue = getQuotePipelineValue(updatedQuote as QuoteRecord) ?? Number(updatedQuote.total ?? 0);

  await supabase
    .from("jobs")
    .update({
      estimated_value: nextJobValue,
      updated_at: new Date().toISOString()
    })
    .eq("id", existingQuote.job_id);

  if (job?.business_id) {
    const learningLines = [
      ...((updatedQuote.cost_breakdown ?? []) as CostLineItem[]),
      ...normalisedOptions.flatMap((option) => option.cost_breakdown ?? [])
    ];
    const learning = await learnPricingFromQuote({
      supabase,
      businessId: String(job.business_id),
      jobId: existingQuote.job_id,
      quoteId,
      lines: learningLines,
      sourceType: "quote_save"
    });

    if (learning.notes.length) {
      const nextNotes = [...new Set([...(Array.isArray(updatedQuote.pricing_notes) ? updatedQuote.pricing_notes : []), ...learning.notes])];
      await supabase.from("quotes").update({ pricing_notes: nextNotes, updated_at: new Date().toISOString() }).eq("id", quoteId);
    }
  }

  return NextResponse.json({ ok: true, quote: updatedQuote });
}

function isQuotePricingMode(value: string): value is QuotePricingMode {
  return value === "single" || value === "options" || value === "selectable_items";
}

function normaliseQuoteOptions(options: QuoteOption[]) {
  return options.map((option, index) => normaliseQuoteOption(option, index));
}

function normaliseCostLine(line: CostLineItem): CostLineItem {
  const quantity = typeof line.quantity === "number" && Number.isFinite(line.quantity) ? line.quantity : undefined;
  const unitRate = typeof line.unit_rate === "number" && Number.isFinite(line.unit_rate) ? line.unit_rate : undefined;
  const cost = quantity != null && unitRate != null ? Math.round(quantity * unitRate * 100) / 100 : Number(line.cost || 0);

  return {
    ...normaliseQuoteCostLine(line),
    item: line.item || "Quote item",
    cost,
    vat_applicable: line.vat_applicable !== false,
    notes: line.notes || "",
    quantity,
    unit_rate: unitRate
  };
}

function calculateTotals(lines: CostLineItem[]) {
  const subtotal = calculateOptionNet({ cost_breakdown: lines });
  const vat_amount = calculateOptionVat({ cost_breakdown: lines });
  return { subtotal, vat_amount, total: subtotal + vat_amount };
}
